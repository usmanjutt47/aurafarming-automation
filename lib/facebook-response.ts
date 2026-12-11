// Facebook response sender — mirrors lib/automation-response.ts.
//
// Differences from Instagram, all driven by Meta's Facebook rules:
// • The private reply is the Send API with recipient { comment_id }: exactly
//   ONE message per comment, within 7 days. Error #10900 = already replied.
// • The follow gate is HONOR-SYSTEM (no API can verify a Page follow).
//   sendFacebookFollowGate sends the prompt card as the single private
//   reply; when the person taps "I Followed!" the webhook delivers the
//   content over Messenger and logs the unlock as UNVERIFIED.
// • No typing indicator / mark_seen on comment_id recipients (Messenger
//   sender actions need a PSID), so those are skipped for private replies.

import {
  buildFacebookFollowGateCard,
  sendFacebookButtonMessage,
  sendFacebookCard,
  sendFacebookMedia,
  sendFacebookSenderAction,
  sendFacebookText,
  sleep,
  type FBRecipient,
} from "./facebook-api"
import type { ResponseContent } from "./types"

export async function sendFacebookFollowGate(
  pageToken: string,
  recipient: FBRecipient,
  content: ResponseContent,
  params: {
    pageName: string
    pageId: string
    ruleId: string
    title?: string
    subtitle?: string
  },
  isRetry = false,
) {
  const customText = isRetry ? content.not_follow_text : content.gate_text
  const text =
    typeof customText === "string" ? customText.trim().replaceAll("{username}", () => params.pageName) : ""
  const card = buildFacebookFollowGateCard({
    ...params,
    buttonLabel: typeof content.gate_button_label === "string" ? content.gate_button_label : undefined,
    linkLabel: typeof content.gate_link_label === "string" ? content.gate_link_label : undefined,
    showLink: content.gate_show_follow_link,
  })
  if (text) {
    const result = await sendFacebookButtonMessage(pageToken, recipient, text, card.buttons)
    // A rejected template can fall back to the generic card without resending an accepted DM.
    if (result.ok || result.error?.code !== 100) return result
    card.subtitle = text.slice(0, 80)
  }
  return sendFacebookCard(pageToken, recipient, card)
}

// Unified response sender for Facebook — text, card, media, quick replies,
// typing indicators (PSID recipients only), and human-like delays.
export async function sendFacebookAutomationResponse(
  pageToken: string,
  recipient: FBRecipient,
  content: any,
  opts: { skipTyping?: boolean; skipDelay?: boolean } = {},
) {
  const delaySeconds = Number(content.delay_seconds) || 0
  const useTyping = content.typing_indicator === true && recipient.id && !opts.skipTyping

  if (useTyping) await sendFacebookSenderAction(pageToken, recipient.id!, "typing_on")
  if (delaySeconds > 0 && !opts.skipDelay) await sleep(delaySeconds * 1000)

  const quickReplies = Array.isArray(content.quick_replies)
    ? content.quick_replies
        .filter((q: any) => q?.title)
        .map((q: any) => ({ title: q.title, payload: q.payload || `QR_${q.title.toUpperCase().replace(/\s+/g, "_")}` }))
    : undefined

  let result
  if (content.media?.url) {
    result = await sendFacebookMedia(pageToken, recipient, content.media.type || "image", content.media.url)
    if (result.ok && content.message && recipient.id) {
      result = await sendFacebookText(pageToken, recipient, content.message, quickReplies)
    }
  } else if (typeof content.text_buttons?.text === "string") {
    const { text, buttons } = content.text_buttons
    result =
      Array.isArray(buttons) && buttons.length
        ? await sendFacebookButtonMessage(pageToken, recipient, text, buttons)
        : await sendFacebookText(pageToken, recipient, text, undefined)
  } else if (content.card) {
    result = await sendFacebookCard(pageToken, recipient, content.card)
  } else if (content.message) {
    result = await sendFacebookText(pageToken, recipient, content.message, quickReplies)
  } else {
    result = { ok: false, error: "empty content" }
  }

  if (useTyping) await sendFacebookSenderAction(pageToken, recipient.id!, "typing_off")
  return result
}
