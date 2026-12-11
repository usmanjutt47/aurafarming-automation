/* @ts-nocheck */

// Facebook Page webhook — mirrors app/api/instagram/webhook/route.ts.
//
// Object: "page". Subscribed fields: feed, messages, messaging_postbacks.
//   • feed changes: value.item === "comment" (value.comment_id, post_id,
//     sender_id, sender_name, message, parent_id, created_time).
//   • messaging events: Messenger DMs + postbacks (incl. the follow-gate
//     unlock payload UNLOCK_CONTENT_FB_<ruleId>).
//
// Signature: X-Hub-Signature-256 HMAC-SHA256 of the raw body, keyed with
// the parent Meta app secret (META_APP_SECRET; falls back to
// INSTAGRAM_APP_SECRET, same as the Instagram webhook).
//
// Follow gate: HONOR-SYSTEM. Facebook has no API to verify a Page follow,
// so the gate card is sent as the single private reply and the content is
// delivered when the person taps "I Followed!". The unlock is logged as
// UNVERIFIED — we never claim the follow was confirmed.

import crypto from "crypto"
import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { ensureSchema } from "@/lib/supabase-migrate"
import { keywordMatches, matchCommentAutomation, parseContent } from "@/lib/automation-matching"
import { deliverFacebookCommentAutomation, isOwnFacebookComment } from "@/lib/facebook-comment-automation"
import { fetchFacebookProfile, sendFacebookSenderAction, sendFacebookText } from "@/lib/facebook-api"
import { sendFacebookAutomationResponse, sendFacebookFollowGate } from "@/lib/facebook-response"
import { recordTriggerLog } from "@/lib/trigger-logger"
import { bumpUnlockAttempt, clearUnlockAttempts, unlockKey } from "@/lib/unlock-tracking"

const WEBHOOK_VERIFY_TOKEN =
  process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN || process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN
// Facebook signs webhook deliveries with the parent Meta app secret.
const APP_SECRETS = [process.env.META_APP_SECRET, process.env.INSTAGRAM_APP_SECRET].filter(
  (s): s is string => Boolean(s),
)

function isValidSignature(rawBody: string, signatureHeader: string | null): boolean {
  if (APP_SECRETS.length === 0 || !signatureHeader?.startsWith("sha256=")) return false
  const received = signatureHeader.slice("sha256=".length)
  return APP_SECRETS.some((secret) => {
    const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")
    return (
      received.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(received, "utf8"), Buffer.from(expected, "utf8"))
    )
  })
}

// Max times we'll re-send the gate card for one unlock event. After this,
// send a single "couldn't verify" message and stop — same cap as Instagram.
const UNLOCK_GATE_MAX_ATTEMPTS = 3

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const mode = searchParams.get("hub.mode")
  const token = searchParams.get("hub.verify_token")
  const challenge = searchParams.get("hub.challenge")

  if (mode === "subscribe" && WEBHOOK_VERIFY_TOKEN && token === WEBHOOK_VERIFY_TOKEN && challenge) {
    return new NextResponse(challenge, { status: 200 })
  }
  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

function responsePreviewText(content: any): string {
  if (content.text_buttons?.text) return content.text_buttons.text
  if (content.message) return content.message
  if (content.card) return `[Card] ${content.card.title}`
  if (content.media?.url) return `[${content.media.type || "media"}]`
  return "[automation]"
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text()
    const signature = request.headers.get("x-hub-signature-256")
    if (!isValidSignature(rawBody, signature)) {
      console.error(
        `[fb-webhook] 401: ${!signature ? "no x-hub-signature-256 header" : "signature mismatch"}; ` +
          `secrets configured: ${APP_SECRETS.length}; received=${signature?.slice(7, 19) ?? "-"} bodyLen=${rawBody.length}`,
      )
      if (process.env.DISABLE_WEBHOOK_SIGNATURE_CHECK === "true") {
        console.warn("[fb-webhook] SIGNATURE CHECK BYPASSED — remove DISABLE_WEBHOOK_SIGNATURE_CHECK after debugging")
      } else {
        return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
      }
    }
    const body = JSON.parse(rawBody)
    if (body.object !== "page" || !body.entry) return NextResponse.json({ ok: true })
    // Ensure schema is up-to-date on every cold start (idempotent, no-op if all tables exist)
    ensureSchema().catch((e) => console.warn("[fb-webhook] ensureSchema failed:", e?.message))
    const supabase = await getSupabaseServerClient()

    for (const entry of body.entry) {
      const pageId = String(entry.id)
      const events = Array.isArray(entry.messaging) ? entry.messaging : []
      const messaging = events.filter(
        (event: any) => event?.sender?.id && event.recipient?.id && !event.read && !event.delivery && !event.message?.is_echo,
      )
      if (!messaging.length && !entry.changes?.length) continue

      // ---------- Resolve the connected Page (and its owner) ----------
      // The webhook entry.id IS the Page ID — look the Page up directly.
      const { data: page } = await supabase
        .from("facebook_pages")
        .select("*")
        .eq("page_id", pageId)
        .maybeSingle()

      if (!page) {
        console.log(`[fb-webhook] ❌ No connected Facebook Page for ID ${pageId}`)
        continue
      }

      const owner = {
        page_id: page.page_id,
        page_name: page.page_name || "Facebook Page",
        access_token: page.access_token,
        user_id: String(page.user_id),
      }

      const { data: automations } = await supabase
        .from("automations")
        .select("*")
        .eq("user_id", owner.user_id)
        .eq("is_active", true)
        .order("created_at", { ascending: false })

      // matchCommentAutomation filters by channel (PATCH_GUIDE.md) — only
      // rules with channel = "facebook" are eligible here.
      const fbAutomations = (automations || []).filter((a: any) => (a.channel || "instagram") === "facebook")
      if (!fbAutomations.length) continue

      // ============================================================
      //  PART A: PAGE FEED COMMENTS
      // ============================================================
      for (const change of entry.changes || []) {
        const value = change.value
        if (change.field !== "feed" || value?.item !== "comment" || value?.verb !== "add") continue
        if (!value?.comment_id || !value?.message || !value?.post_id) continue
        const comment = {
          id: String(value.comment_id),
          text: value.message,
          post_id: String(value.post_id),
          from: value.sender_id ? { id: String(value.sender_id), name: value.sender_name } : undefined,
        }
        if (isOwnFacebookComment(owner, comment)) continue

        const match = matchCommentAutomation(fbAutomations, comment.post_id, comment.text, "facebook")
        if (!match) {
          await recordTriggerLog(supabase, {
            userId: owner.user_id,
            username: comment.from?.name || `user_${comment.from?.id || "unknown"}`,
            commentId: comment.id,
            commentText: comment.text,
            matched: false,
            actionTaken: "ignored_no_keyword_match",
            channel: "facebook",
          })
          continue
        }
        if (value.parent_id && parseContent(match.response_content).include_replies !== true) continue

        try {
          await deliverFacebookCommentAutomation(supabase, owner, match, comment)
        } catch (error) {
          console.error("[fb-webhook] Comment delivery failed", error)
        }
      }

      // ============================================================
      //  PART B: MESSENGER DIRECT MESSAGES
      // ============================================================
      if (messaging.length) {
        for (const event of messaging) {
          if (event.reaction) continue
          const senderId = String(event.sender.id)
          if (senderId === pageId) continue

          let triggerType = ""
          let triggerValue = ""
          if (event.message?.quick_reply?.payload) {
            triggerType = "postback"
            triggerValue = event.message.quick_reply.payload
          } else if (event.message?.text) {
            triggerType = "keyword"
            triggerValue = event.message.text.toLowerCase().trim()
          } else if (event.postback?.payload) {
            triggerType = "postback"
            triggerValue = event.postback.payload
          } else {
            continue
          }

          console.log(`[fb-webhook] 📩 Messenger message from ${senderId}: "${triggerValue}"`)

          // Inbox bookkeeping runs alongside delivery, not ahead of it.
          const incomingSaved = (async () => {
            let conv = null
            try {
              const { data: existing } = await supabase
                .from("conversations")
                .select("id")
                .eq("user_id", owner.user_id)
                .eq("recipient_id", senderId)
                .eq("channel", "facebook")
                .single()

              if (!existing) {
                let realUsername = `fb_${senderId.slice(0, 5)}...`
                const profile = await fetchFacebookProfile(owner.access_token, senderId)
                if (profile?.first_name) realUsername = `${profile.first_name} ${profile.last_name || ""}`.trim()

                const { data: newConv } = await supabase
                  .from("conversations")
                  .insert({
                    user_id: owner.user_id,
                    recipient_id: senderId,
                    recipient_username: realUsername,
                    channel: "facebook",
                    last_message_at: new Date().toISOString(),
                  })
                  .select("id")
                  .single()
                conv = newConv
              } else {
                conv = existing
                await supabase
                  .from("conversations")
                  .update({ last_message_at: new Date().toISOString() })
                  .eq("id", existing.id)
              }

              if (conv) {
                await supabase.from("messages").insert({
                  id: event.message?.mid || `fbmid_${Date.now()}_${Math.random()}`,
                  conversation_id: conv.id,
                  user_id: owner.user_id,
                  sender_id: senderId,
                  sender_username: "User",
                  content: triggerValue,
                  is_from_instagram: false,
                  channel: "facebook",
                })
              }
            } catch (err) {
              console.error("[fb-webhook] Failed to save incoming message", err)
            }
            return conv
          })()

          try {
            const dmAutomations = fbAutomations.filter((a: any) => a.trigger_source === "dm" || !a.trigger_source)
            let match = null
            const isUnlockEvent = triggerType === "postback" && triggerValue.startsWith("UNLOCK_CONTENT_FB_")

            if (triggerType === "postback") {
              if (isUnlockEvent) {
                const ruleId = triggerValue.replace("UNLOCK_CONTENT_FB_", "")
                match = fbAutomations.find((a) => a.id === ruleId)
              } else {
                match = fbAutomations.find((a) => a.trigger_type === "postback" && a.trigger_value === triggerValue)
                if (!match) {
                  match = dmAutomations.find(
                    (a) => a.trigger_type === "keyword" && keywordMatches(a.trigger_value, triggerValue.toLowerCase(), false),
                  )
                }
              }
            } else {
              match = dmAutomations.find(
                (a) => a.trigger_type === "keyword" && keywordMatches(a.trigger_value, triggerValue, false),
              )
              if (!match) {
                match = dmAutomations.find(
                  (a) => a.trigger_type === "keyword" && keywordMatches(a.trigger_value, triggerValue),
                )
              }
            }

            if (!match) continue
            console.log(`[fb-webhook] ✅ Messenger match: "${match.name}"`)
            const content = parseContent(match.response_content)
            const recipient = { id: senderId }
            const attemptKey = unlockKey(`fb:${senderId}`, match.id)

            if (content.check_follow === true) {
              if (isUnlockEvent) {
                // HONOR-SYSTEM unlock: Facebook cannot verify a Page follow.
                // The tap itself is the confirmation — deliver and log it
                // as unverified. Cap repeated taps like Instagram does.
                const attempts = await bumpUnlockAttempt(attemptKey)
                if (attempts > UNLOCK_GATE_MAX_ATTEMPTS) {
                  await clearUnlockAttempts(attemptKey)
                  console.warn(`[fb-webhook] ⚠️ Messenger unlock gate capped after ${attempts} attempts for ${senderId} / rule ${match.id}`)
                  await sendFacebookText(
                    owner.access_token,
                    recipient,
                    "⚠️ We couldn't verify your follow yet. Please reach out if this keeps happening.",
                  )
                } else {
                  await clearUnlockAttempts(attemptKey)
                  console.log(`[fb-webhook] ✅ Messenger unlock (UNVERIFIED — Facebook cannot check Page follows) for ${senderId}`)
                  const result = await sendFacebookAutomationResponse(owner.access_token, recipient, content)
                  const conv = await incomingSaved
                  if (result?.ok && conv) {
                    await recordOutgoingMessage(supabase, conv.id, owner, content)
                  }
                  await recordTriggerLog(supabase, {
                    userId: owner.user_id,
                    username: senderId,
                    commentId: `messenger:${senderId}`,
                    commentText: triggerValue,
                    automationId: match.id,
                    automationName: match.name || match.trigger_value || "Automation",
                    triggerType: match.trigger_type,
                    triggerValue: match.trigger_value,
                    matched: true,
                    isFollower: null,
                    actionTaken: "follow_gate_fb_unverified_unlock",
                    channel: "facebook",
                  })
                }
              } else {
                // Initial keyword DM — send the gate card. No verification
                // attempt: none is possible on Facebook.
                await clearUnlockAttempts(attemptKey)
                console.log(`[fb-webhook] 🔒 Messenger follower gate (Facebook: honor-system) for ${senderId}`)
                const result = await sendFacebookFollowGate(owner.access_token, recipient, content, {
                  pageName: owner.page_name,
                  pageId: owner.page_id,
                  ruleId: match.id,
                  subtitle: `Please follow ${owner.page_name} on Facebook to see this!`,
                })
                const conv = await incomingSaved
                if (result?.ok && conv) {
                  await recordOutgoingMessage(supabase, conv.id, owner, { message: "[Locked Content Gate — Facebook, unverified]" })
                }
              }
            } else {
              // No follower check required
              if (content.mark_seen !== false) {
                await sendFacebookSenderAction(owner.access_token, senderId, "mark_seen")
              }
              const result = await sendFacebookAutomationResponse(owner.access_token, recipient, content)
              const conv = await incomingSaved
              if (result?.ok && conv) {
                await recordOutgoingMessage(supabase, conv.id, owner, content)
              }
            }
          } finally {
            await incomingSaved
          }
        }
      }
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[fb-webhook] Error", error)
    return NextResponse.json({ ok: true })
  }
}

async function recordOutgoingMessage(supabase: any, conversationId: string, owner: any, content: any) {
  try {
    await supabase.from("messages").insert({
      id: `fbmid_reply_${Date.now()}_${Math.random()}`,
      conversation_id: conversationId,
      user_id: owner.user_id,
      sender_id: owner.page_id,
      sender_username: owner.page_name,
      content: responsePreviewText(content),
      is_from_instagram: false,
      channel: "facebook",
    })
  } catch (e) {
    console.error("[fb-webhook] Failed to save outgoing message", e)
  }
}
