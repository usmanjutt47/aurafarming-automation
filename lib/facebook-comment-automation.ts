// Facebook comment delivery — mirrors lib/comment-automation.ts.
//
// Flow (same rule model as Instagram, different transport):
//   1. Private reply FIRST via the Send API (recipient { comment_id }).
//      Exactly one private reply per comment, within 7 days. Error #10900
//      ("Activity already replied to") means the slot is spent — we record
//      it as rejected and never retry it.
//   2. Public reply under the comment (POST /{comment-id}/comments), only
//      once the private reply was sent — same ordering rule as Instagram.
//   3. Follow gate: HONOR-SYSTEM. There is no Graph API that verifies a
//      Page follow, so when check_follow is on we send the follow prompt
//      card as the single private reply. Tapping "I Followed!" delivers the
//      content over Messenger (24h window opens on the tap) and is logged
//      as an UNVERIFIED unlock. We never claim a follow was confirmed.
//   4. Idempotency: one webhook_events claim per (page, comment, action),
//      same pattern as Instagram — a retry can never post a second reply.
//
// NOTE: recordTriggerLog / recordOutgoingDM gain an optional `channel`
// param (see PATCH_GUIDE.md). Calls below pass channel: "facebook"; the
// param defaults to "instagram" so existing Instagram calls are unchanged.

import { createHash } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { parseContent } from "./automation-matching"
import { recordOutgoingDM, recordTriggerLog } from "./trigger-logger"
import { replyToFacebookComment, type FBSendResult } from "./facebook-api"
import { sendFacebookAutomationResponse, sendFacebookFollowGate } from "./facebook-response"
import type { Automation } from "./types"

export type FacebookPageOwner = {
  page_id: string
  page_name: string
  access_token: string
  user_id: string
}
export type FacebookComment = {
  id: string
  text: string
  post_id?: string
  timestamp?: string
  from?: { id?: string; name?: string }
}
type ReplyAction = "private" | "public"
type DeliveryState = "sending" | "sent" | "rejected" | "uncertain" | "rate_limited"

export function isOwnFacebookComment(owner: FacebookPageOwner, comment: FacebookComment) {
  return !!comment.from?.id && comment.from.id === owner.page_id
}

function deliveryId(pageId: string, commentId: string, action: ReplyAction) {
  // Same UUID-shaped claim key scheme as Instagram, namespaced by channel.
  const hash = createHash("sha256").update(`facebook-comment:${pageId}:${commentId}:${action}`).digest("hex")
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`
}

export async function getFacebookCommentDeliveries(
  db: SupabaseClient,
  pageId: string,
  commentIds: string[],
) {
  const deliveries = new Map<string, { private?: DeliveryState; public?: DeliveryState }>()
  for (let start = 0; start < commentIds.length; start += 40) {
    const ids = commentIds.slice(start, start + 40).flatMap((id) => [deliveryId(pageId, id, "private"), deliveryId(pageId, id, "public")])
    const { data, error } = await db.from("webhook_events").select("data").eq("user_id", pageId).in("id", ids)
    if (error) throw error
    for (const { data: event } of data || []) {
      const record = deliveries.get(event.comment_id) || {}
      if (event.action === "private" || event.action === "public") record[event.action as ReplyAction] = event.state
      deliveries.set(event.comment_id, record)
    }
  }
  return deliveries
}

async function deliverOnce(
  db: SupabaseClient,
  ownerId: string,
  ruleId: string,
  commentId: string,
  action: ReplyAction,
  send: () => Promise<FBSendResult>,
): Promise<DeliveryState> {
  const id = deliveryId(ownerId, commentId, action)
  const event = { comment_id: commentId, rule_id: ruleId, action, channel: "facebook" }
  const { error: claimError } = await db.from("webhook_events").insert({
    id, event_type: "facebook_comment_delivery", user_id: ownerId, data: { ...event, state: "sending" },
  })
  if (claimError?.code === "23505") {
    const { data, error } = await db.from("webhook_events").select("data").eq("id", id).eq("user_id", ownerId).single()
    if (error) throw error
    return data?.data?.state || "sending"
  }
  if (claimError) throw claimError

  const result = await send()
  const code = result.error?.code
  // #10900 = "Activity already replied to": the one private-reply slot for
  // this comment is spent. Retrying is pointless — record as rejected.
  if (code === 10900) {
    const { error } = await db.from("webhook_events").update({ data: { ...event, state: "rejected", code } }).eq("id", id)
    if (error) throw error
    return "rejected"
  }
  if (!result.ok && (result.status === 429 || [4, 17, 32, 613].includes(code))) {
    const { error } = await db.from("webhook_events").delete().eq("id", id)
    if (error) throw error
    return "rate_limited"
  }

  // Ambiguous delivery is left claimed so a retry cannot post a second reply.
  const state = result.ok ? "sent" : result.status && result.status < 500 ? "rejected" : "uncertain"
  const { error } = await db.from("webhook_events").update({ data: { ...event, state, code } }).eq("id", id)
  if (error) throw error
  return state
}

const DEFAULT_PUBLIC_REPLIES = ["Check your DMs! 📥", "Sent! 🔥", "Check inbox! ✨"]

export async function deliverFacebookCommentAutomation(
  db: SupabaseClient,
  owner: FacebookPageOwner,
  rule: Automation,
  comment: FacebookComment,
  options: { privateOnly?: boolean; alreadyPublic?: () => Promise<boolean>; recovering?: boolean } = {},
) {
  const content = parseContent(rule.response_content)
  const replyMode = content.reply_mode || "both"
  const result: { private?: DeliveryState; public?: DeliveryState } = {}
  let isNonFollower = false
  // Facebook follow status is UNVERIFIABLE (no Graph API for it), so the
  // gate is honor-system: followerChecked stays null and the log records
  // the gate as sent-but-unverified rather than a confirmed non-follower.
  let followerChecked: boolean | null = null
  const actions: string[] = []

  if (replyMode !== "public_only") {
    result.private = await deliverOnce(db, owner.page_id, rule.id, comment.id, "private", async () => {
      const recipient = { comment_id: comment.id }
      if (content.check_follow === true) {
        // Honor-system gate: the prompt card IS the one private reply.
        // Delivery of the actual content happens when the person taps
        // "I Followed!" (see the FB webhook's UNLOCK_CONTENT_FB_ handler).
        isNonFollower = true
        const res = await sendFacebookFollowGate(owner.access_token, recipient, content, {
          pageName: owner.page_name,
          pageId: owner.page_id,
          ruleId: rule.id,
        })
        if (res.ok && comment.from?.id) {
          actions.push("follow_gate_fb_unverified")
          await recordOutgoingDM(db, {
            userId: owner.user_id,
            ownerUsername: owner.page_name,
            recipientId: String(comment.from.id),
            recipientUsername: comment.from.name || null,
            content: content.message || "Follow gate card sent (Facebook, unverified)",
            channel: "facebook",
          })
        }
        return res
      }
      const res = await sendFacebookAutomationResponse(owner.access_token, recipient, content, {
        skipTyping: true,
        skipDelay: options.recovering,
      })
      if (res.ok && comment.from?.id) {
        actions.push("automation_dm")
        await recordOutgoingDM(db, {
          userId: owner.user_id,
          ownerUsername: owner.page_name,
          recipientId: String(comment.from.id),
          recipientUsername: comment.from.name || null,
          content: content.message || "Automation DM sent",
          channel: "facebook",
        })
      }
      return res
    })
  }

  if (!options.privateOnly && replyMode !== "dm_only" && (replyMode === "public_only" || result.private === "sent")) {
    if (replyMode === "public_only" && content.check_follow === true) {
      // Gate is on but unverifiable — treat as non-follower for the public
      // reply text, exactly like the private path above.
      isNonFollower = true
    }
    const alreadyPublic = await options.alreadyPublic?.()
    result.public = await deliverOnce(db, owner.page_id, rule.id, comment.id, "public", async () => {
      if (alreadyPublic) return { ok: true }
      const nonFollowerText = typeof content.non_follower_reply === "string" ? content.non_follower_reply.trim() : ""
      if (isNonFollower && nonFollowerText) {
        actions.push("non_follower_public_reply")
        return replyToFacebookComment(owner.access_token, comment.id, nonFollowerText)
      }
      const customReplies = Array.isArray(content.public_replies)
        ? content.public_replies.filter((reply) => typeof reply === "string" && reply.trim())
        : []
      const replies = customReplies.length ? customReplies : DEFAULT_PUBLIC_REPLIES
      const defaultReply = replyMode === "public_only" && !customReplies.length ? "Thanks for commenting!" : null
      actions.push("public_reply")
      return replyToFacebookComment(owner.access_token, comment.id, defaultReply || replies[Math.floor(Math.random() * replies.length)])
    })
  }

  if (actions.length > 0) {
    await recordTriggerLog(db, {
      userId: owner.user_id,
      username: comment.from?.name || `user_${comment.from?.id || "unknown"}`,
      commentId: comment.id,
      commentText: comment.text,
      automationId: rule.id,
      automationName: rule.name || rule.trigger_value || "Automation",
      triggerType: rule.trigger_type,
      triggerValue: rule.trigger_value,
      matched: true,
      isFollower: followerChecked,
      actionTaken: actions.join(" + "),
      channel: "facebook",
    })
  }

  return result
}
