// Facebook Graph API client for Page automations.
//
// Mirrors lib/instagram-api.ts, but for Facebook Pages (graph.facebook.com)
// instead of Instagram accounts. The two channels share the same automation
// rule model (see lib/types.ts) and the same response_content JSON shape.
//
// ── What Facebook allows (verified against Meta docs, Dec 2026) ───────────
// • Private reply to a comment: Send API, POST /me/messages with
//   recipient: { comment_id }, using the Page access token. Exactly ONE
//   private reply per comment, within 7 days of the comment. A second
//   attempt fails with error #10900 ("Activity already replied to").
//   The legacy POST /{comment-id}/private_replies edge is text-only and
//   deprecated since v5.0 — we do not use it.
// • Public reply to a comment: POST /{comment-id}/comments { message }.
// • Messenger DMs: POST /me/messages with recipient: { id: <PSID> } and the
//   Page access token. After the person replies, the normal 24-hour
//   messaging window applies (HUMAN_AGENT tag extends it to 7 days).
// • Webhooks: object "page", fields "feed" (posts/comments) and "messages"
//   (+ "messaging_postbacks"). Each Page must be subscribed separately:
//   POST /{page-id}/subscribed_apps?subscribed_fields=feed,messages,messaging_postbacks
//
// ── What Facebook does NOT allow (the follow-gate limitation) ─────────────
// There is NO Graph API endpoint that answers "does user X follow Page Y".
//   • GET /{page-id}/likes returns Pages the Page likes, not users.
//   • Checking a specific user requires the user_likes permission granted
//     BY THAT USER — impossible for a random commenter.
//   • Page-scoped user IDs (PSIDs) cannot be resolved to a follow list.
// So a Facebook follow gate CANNOT be verified server-side. The gate in
// this codebase is therefore HONOR-SYSTEM by design: we send the follow
// prompt card (link to the Page + "I Followed!" button) as the single
// private reply, and when the person taps "I Followed!" we deliver the
// content and log the unlock as UNVERIFIED. We never claim a follow was
// confirmed. See lib/facebook-comment-automation.ts and FACEBOOK_SUPPORT.md.

import { getSupabaseAdmin } from "./supabase-admin"

export interface FBButton {
  type: "web_url" | "postback"
  title: string
  url?: string
  payload?: string
}

export interface FBCard {
  title: string
  subtitle?: string
  image_url?: string
  buttons: FBButton[]
}

export interface FBQuickReply {
  title: string
  payload: string
}

export interface FBSendResult {
  ok: boolean
  id?: string
  status?: number
  error?: any
}

const FB_GRAPH_VERSION = "v24.0"
const FB_GRAPH_BASE = `https://graph.facebook.com/${FB_GRAPH_VERSION}`

export function fbGraphBase(): string {
  return FB_GRAPH_BASE
}

async function fbPost(path: string, token: string, body: any): Promise<FBSendResult> {
  try {
    const res = await fetch(`${FB_GRAPH_BASE}/${path}?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok || json?.error) {
      console.error(`[fb-api] ${path} failed:`, JSON.stringify(json?.error || res.status))
      return { ok: false, status: res.status, error: json?.error || `HTTP ${res.status}` }
    }
    return { ok: true, id: json?.id || json?.message_id }
  } catch (e) {
    console.error(`[fb-api] ${path} network error:`, e)
    return { ok: false, error: e }
  }
}

async function fbGet(path: string, token: string, fields?: string): Promise<any | null> {
  try {
    const url = new URL(`${FB_GRAPH_BASE}/${path}`)
    if (fields) url.searchParams.set("fields", fields)
    url.searchParams.set("access_token", token)
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10000) })
    const json = await res.json().catch(() => null)
    if (!res.ok || json?.error) {
      console.error(`[fb-api] GET ${path} failed:`, JSON.stringify(json?.error || res.status))
      return null
    }
    return json
  } catch (e) {
    console.error(`[fb-api] GET ${path} network error:`, e)
    return null
  }
}

export function buildFBCardAttachment(card: FBCard) {
  const buttons = (card.buttons || [])
    .filter((b) => b.title)
    .map((b) => ({
      type: b.type,
      title: b.title,
      url: b.type === "web_url" ? b.url : undefined,
      payload: b.type === "postback" ? b.payload : undefined,
    }))
  const element: any = { title: card.title, buttons }
  if (card.subtitle) element.subtitle = card.subtitle
  if (card.image_url?.startsWith("http")) element.image_url = card.image_url
  return {
    attachment: {
      type: "template",
      payload: { template_type: "generic", elements: [element] },
    },
  }
}

/**
 * Follow prompt card for Facebook. HONOR-SYSTEM: tapping "I Followed!"
 * delivers the content — Facebook offers no API to verify the follow.
 * The payload prefix UNLOCK_CONTENT_FB_ is handled by the FB webhook.
 */
export function buildFacebookFollowGateCard(params: {
  pageName: string
  pageId: string
  ruleId: string
  title?: string
  subtitle?: string
  buttonLabel?: string
  linkLabel?: string
  showLink?: boolean
}): FBCard {
  const buttons: FBButton[] = []
  if (params.showLink !== false) {
    buttons.push({
      type: "web_url",
      url: `https://www.facebook.com/${params.pageId}`,
      title: params.linkLabel?.trim().slice(0, 20) || "Follow Page",
    })
  }
  buttons.push({
    type: "postback",
    title: params.buttonLabel?.trim().slice(0, 20) || "I Followed! ✅",
    payload: `UNLOCK_CONTENT_FB_${params.ruleId}`,
  })
  return {
    title: params.title ?? "Before you lose me",
    subtitle: params.subtitle ?? `Follow ${params.pageName} on Facebook to unlock this!`,
    buttons,
  }
}

export type FBRecipient = { id?: string; comment_id?: string }

/** Messenger Send API with a Page access token. */
export async function sendFacebookMessage(
  pageToken: string,
  recipient: FBRecipient,
  message: any,
): Promise<FBSendResult> {
  return fbPost("me/messages", pageToken, { recipient, message })
}

export async function sendFacebookText(
  pageToken: string,
  recipient: FBRecipient,
  text: string,
  quickReplies?: FBQuickReply[],
): Promise<FBSendResult> {
  const message: any = { text }
  if (quickReplies?.length) {
    message.quick_replies = quickReplies.slice(0, 13).map((q) => ({
      content_type: "text",
      title: q.title.slice(0, 20),
      payload: q.payload,
    }))
  }
  return sendFacebookMessage(pageToken, recipient, message)
}

export async function sendFacebookCard(
  pageToken: string,
  recipient: FBRecipient,
  card: FBCard,
): Promise<FBSendResult> {
  return sendFacebookMessage(pageToken, recipient, buildFBCardAttachment(card))
}

export async function sendFacebookButtonMessage(
  pageToken: string,
  recipient: FBRecipient,
  text: string,
  buttons: FBButton[],
): Promise<FBSendResult> {
  const templateButtons = buttons
    .flatMap<FBButton>((button) => {
      const title = typeof button?.title === "string" ? button.title.trim().slice(0, 20) : ""
      if (!title) return []
      if (button.type === "web_url" && typeof button.url === "string" && URL.canParse(button.url)) {
        const url = new URL(button.url)
        if (url.protocol === "https:" || url.protocol === "http:") {
          return [{ type: button.type, title, url: url.href }]
        }
      }
      if (button.type === "postback" && typeof button.payload === "string" && button.payload.trim()) {
        return [{ type: button.type, title, payload: button.payload.trim().slice(0, 1000) }]
      }
      return []
    })
    .slice(0, 3)

  if (!text.trim() || !templateButtons.length || (!recipient.id && !recipient.comment_id)) {
    return { ok: false, error: "A button message requires a recipient, text, and at least one valid button" }
  }

  return sendFacebookMessage(pageToken, recipient, {
    attachment: {
      type: "template",
      payload: { template_type: "button", text: text.slice(0, 640), buttons: templateButtons },
    },
  })
}

export async function sendFacebookMedia(
  pageToken: string,
  recipient: FBRecipient,
  mediaType: "image" | "video" | "audio",
  url: string,
): Promise<FBSendResult> {
  return sendFacebookMessage(pageToken, recipient, {
    attachment: { type: mediaType, payload: { url } },
  })
}

export async function sendFacebookSenderAction(
  pageToken: string,
  recipientId: string,
  action: "typing_on" | "typing_off" | "mark_seen",
): Promise<FBSendResult> {
  return sendFacebookMessage(pageToken, { id: recipientId }, { sender_action: action })
}

/**
 * Private reply to a Facebook comment via the Send API.
 * ONE private reply per comment, within 7 days of the comment. A second
 * attempt returns error #10900 ("Activity already replied to").
 */
export async function sendFacebookPrivateReply(
  pageToken: string,
  commentId: string,
  message: any,
): Promise<FBSendResult> {
  return sendFacebookMessage(pageToken, { comment_id: commentId }, message)
}

/** Public reply under a Facebook comment, posted as the Page. */
export async function replyToFacebookComment(
  pageToken: string,
  commentId: string,
  message: string,
): Promise<FBSendResult> {
  return fbPost(`${commentId}/comments`, pageToken, { message })
}

/** Best-effort read of a comment (used for can_reply_privately checks). */
export async function fetchFacebookComment(
  pageToken: string,
  commentId: string,
): Promise<{ can_reply_privately?: boolean; message?: string; created_time?: string; from?: { id?: string; name?: string } } | null> {
  return fbGet(commentId, pageToken, "can_reply_privately,message,created_time,from")
}

/** Best-effort profile lookup for a Messenger PSID. */
export async function fetchFacebookProfile(
  pageToken: string,
  psid: string,
): Promise<{ first_name?: string; last_name?: string; profile_pic?: string } | null> {
  return fbGet(psid, pageToken, "first_name,last_name,profile_pic")
}

/** Subscribe a Page to the app's webhook fields (feed + Messenger). */
export async function subscribeFacebookPage(
  pageToken: string,
  pageId: string,
  fields = "feed,messages,messaging_postbacks",
): Promise<FBSendResult> {
  return fbPost(`${encodeURIComponent(pageId)}/subscribed_apps`, pageToken, {
    subscribed_fields: fields,
  })
}

/** Pages the connected user manages (Facebook Login user token). */
export async function fetchManagedFacebookPages(
  userToken: string,
): Promise<{ id: string; name: string; access_token: string; tasks?: string[] }[]> {
  const json = await fbGet("me/accounts", userToken, "id,name,access_token,tasks")
  return Array.isArray(json?.data) ? json.data : []
}

/** Resolve the stored Page row for a user (used by the webhook + dashboard). */
export async function getFacebookPageForUser(userId: string | number, pageId?: string) {
  const query = getSupabaseAdmin().from("facebook_pages").select("*").eq("user_id", userId)
  const { data, error } = pageId
    ? await query.eq("page_id", pageId).maybeSingle()
    : await query.order("created_at", { ascending: true }).limit(1).maybeSingle()
  if (error) {
    console.error("[fb-api] facebook_pages lookup failed:", error.message)
    return null
  }
  return data
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.min(ms, 8000)))
}
