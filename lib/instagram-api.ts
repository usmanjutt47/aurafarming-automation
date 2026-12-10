import { accountSegment, graphBase, isUnifiedLogin } from "./instagram-graph"
import { getSupabaseAdmin } from "./supabase-admin"

export interface IGButton {
  type: "web_url" | "postback"
  title: string
  url?: string
  payload?: string
}

export interface IGCard {
  title: string
  subtitle?: string
  image_url?: string
  buttons: IGButton[]
}

export interface QuickReply {
  title: string
  payload: string
}

export interface SendResult {
  ok: boolean
  id?: string
  status?: number
  error?: any
}

// Under Unified Login "me/messages" must become "<IG_ID>/messages". Callers
// pass the account ID when they have it; otherwise resolve it from the users
// table by access token (cached per token for the life of the instance).
const accountIdByToken = new Map<string, string | null>()

async function resolveAccountId(token: string, accountId?: string | number | null): Promise<string | null> {
  if (accountId) return String(accountId)
  if (!isUnifiedLogin()) return null
  const cached = accountIdByToken.get(token)
  if (cached !== undefined) return cached
  let resolved: string | null = null
  try {
    const { data } = await getSupabaseAdmin()
      .from("users")
      .select("id,business_account_id,page_id")
      .eq("access_token", token)
      .maybeSingle()
    const candidate = data?.business_account_id ?? data?.page_id ?? data?.id
    resolved = candidate ? String(candidate) : null
  } catch (e) {
    console.error("[ig-api] account ID lookup by token failed:", e)
  }
  accountIdByToken.set(token, resolved)
  return resolved
}

async function post(path: string, token: string, body: any, accountId?: string | number | null): Promise<SendResult> {
  try {
    const resolvedPath = path === "me/messages"
      ? `${accountSegment(await resolveAccountId(token, accountId))}/messages`
      : path
    const res = await fetch(`${graphBase()}/${resolvedPath}?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    if (!res.ok || json.error) {
      console.error(`[ig-api] ${path} failed:`, JSON.stringify(json.error))
      return { ok: false, status: res.status, error: json.error || `HTTP ${res.status}` }
    }
    return { ok: true, id: json.id || json.message_id }
  } catch (e) {
    console.error(`[ig-api] ${path} network error:`, e)
    return { ok: false, error: e }
  }
}

export function buildCardAttachment(card: IGCard) {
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

/** Build the follower gate shared by comment, story, and DM automations. */
export function buildFollowGateCard(params: {
  username: string
  ruleId: string
  title?: string
  subtitle?: string
  buttonLabel?: string
  linkLabel?: string
  showLink?: boolean
}): IGCard {
  const buttons: IGButton[] = []
  if (params.showLink !== false) {
    buttons.push({
      type: "web_url",
      url: `https://instagram.com/${params.username}`,
      title: params.linkLabel?.trim().slice(0, 20) || "Follow",
    })
  }
  buttons.push({
    type: "postback",
    title: params.buttonLabel?.trim().slice(0, 20) || "I Followed! ✅",
    payload: `UNLOCK_CONTENT_${params.ruleId}`,
  })
  return {
    title: params.title ?? "Before you lose me",
    subtitle: params.subtitle ?? `Follow @${params.username} to unlock this content!`,
    buttons,
  }
}

export async function sendTextDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  quickReplies?: QuickReply[],
  accountId?: string | number | null,
): Promise<SendResult> {
  const message: any = { text }
  if (quickReplies?.length) {
    message.quick_replies = quickReplies.slice(0, 13).map((q) => ({
      content_type: "text",
      title: q.title.slice(0, 20),
      payload: q.payload,
    }))
  }
  return post("me/messages", token, { recipient, message }, accountId)
}

export async function sendCardDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  card: IGCard,
  accountId?: string | number | null,
): Promise<SendResult> {
  return post("me/messages", token, { recipient, message: buildCardAttachment(card) }, accountId)
}

export async function sendButtonDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  buttons: IGButton[],
  accountId?: string | number | null,
): Promise<SendResult> {
  const templateButtons = buttons.flatMap<IGButton>((button) => {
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
  }).slice(0, 3)

  if (!text.trim() || !templateButtons.length || (!recipient.id && !recipient.comment_id)) {
    return { ok: false, error: "A button message requires a recipient, text, and at least one valid button" }
  }

  return post("me/messages", token, {
    recipient,
    message: {
      attachment: {
        type: "template",
        payload: { template_type: "button", text: text.slice(0, 640), buttons: templateButtons },
      },
    },
  }, accountId)
}

export async function sendMediaDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  mediaType: "image" | "video" | "audio",
  url: string,
  accountId?: string | number | null,
): Promise<SendResult> {
  return post("me/messages", token, {
    recipient,
    message: { attachment: { type: mediaType, payload: { url } } },
  }, accountId)
}

export async function sendSenderAction(
  token: string,
  recipientId: string,
  action: "typing_on" | "typing_off" | "mark_seen",
  accountId?: string | number | null,
): Promise<SendResult> {
  return post("me/messages", token, { recipient: { id: recipientId }, sender_action: action }, accountId)
}

export async function sendMessageReaction(
  token: string,
  recipientId: string,
  messageId: string,
  reaction = "love",
  accountId?: string | number | null,
): Promise<SendResult> {
  return post("me/messages", token, {
    recipient: { id: recipientId },
    sender_action: "react",
    payload: { message_id: messageId, reaction },
  }, accountId)
}

export async function replyToComment(token: string, commentId: string, message: string): Promise<SendResult> {
  return post(`${commentId}/replies`, token, { message })
}

export async function fetchProfile(token: string, igUserId: string): Promise<{ username?: string; name?: string } | null> {
  try {
    const res = await fetch(`${graphBase()}/${igUserId}?fields=username,name&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(5000) })
    const json = await res.json()
    if (!res.ok || json.error) return null
    return json
  } catch {
    return null
  }
}

export async function verifyIdOwnership(token: string, id: string): Promise<boolean> {
  try {
    const res = await fetch(`${graphBase()}/${id}?fields=id&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(5000) })
    return res.ok
  } catch {
    return false
  }
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.min(ms, 8000)))
}
