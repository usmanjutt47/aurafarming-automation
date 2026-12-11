import crypto from "crypto"
import type { SupabaseClient } from "@supabase/supabase-js"

export async function recordOutgoingDM(
  db: SupabaseClient,
  params: {
    userId: string
    ownerUsername: string
    recipientId: string
    recipientUsername?: string | null
    content: string
    channel?: "instagram" | "facebook"
  },
) {
  const { userId, ownerUsername, recipientId, recipientUsername, content } = params
  if (!userId || !recipientId) return

  try {
    const { data: existing } = await db
      .from("conversations")
      .select("id")
      .eq("user_id", userId)
      .eq("recipient_id", recipientId)
      .maybeSingle()

    let convId = existing?.id as string | undefined
    const now = new Date().toISOString()

    if (!convId) {
      const { data: newConv, error: convErr } = await db
        .from("conversations")
        .insert({
          user_id: userId,
          recipient_id: recipientId,
          recipient_username: recipientUsername || `user_${recipientId.slice(0, 6)}`,
          last_message_at: now,
        })
        .select("id")
        .single()
      if (convErr) {
        console.error("[trigger-logger] Failed to create conversation:", convErr.message)
        return
      }
      convId = newConv?.id
    } else {
      await db
        .from("conversations")
        .update({ last_message_at: now })
        .eq("id", convId)
    }

    if (convId) {
      const { error: msgErr } = await db.from("messages").insert({
        id: `auto_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        conversation_id: convId,
        user_id: userId,
        sender_id: userId,
        sender_username: ownerUsername || "Aura Farming Automation",
        content,
        is_from_instagram: false,
        channel: params.channel || "instagram",
      })
      if (msgErr) {
        console.error("[trigger-logger] Failed to insert message:", msgErr.message)
      }
    }
  } catch (err) {
    console.error("[trigger-logger] recordOutgoingDM error:", err)
  }
}

export async function recordTriggerLog(
  db: SupabaseClient,
  params: {
    userId: string
    username: string
    commentId: string
    commentText: string
    automationId?: string | null
    automationName?: string | null
    triggerType?: string | null
    triggerValue?: string | null
    matched: boolean
    isFollower?: boolean | null
    actionTaken: string
    channel?: "instagram" | "facebook"
  },
) {
  try {
    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    const { error } = await db.from("webhook_events").insert({
      id,
      user_id: params.userId,
      data: {
        type: "trigger_log",
        username: params.username,
        comment_id: params.commentId,
        comment_text: params.commentText,
        automation_id: params.automationId || null,
        automation_name: params.automationName || null,
        trigger_type: params.triggerType || null,
        trigger_value: params.triggerValue || null,
        matched: params.matched,
        is_follower: params.isFollower ?? null,
        action_taken: params.actionTaken,
        channel: params.channel || "instagram",
        created_at: now,
      },
    })
    if (error) {
      console.error("[trigger-logger] Failed to insert trigger_log:", error.message)
    }
  } catch (err) {
    console.error("[trigger-logger] recordTriggerLog error:", err)
  }
}
