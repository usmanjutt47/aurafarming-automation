import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"

export async function GET(request: NextRequest) {
  try {
    const userId = request.nextUrl.searchParams.get("userId")
    if (!userId) return NextResponse.json({ error: "Missing userId" }, { status: 400 })

    const supabase = await getSupabaseServerClient()
    const { data, error } = await supabase
      .from("webhook_events")
      .select("id, data, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100)

    if (error) throw error

    const logs = (data || [])
      .filter((row: any) => row?.data?.type === "trigger_log")
      .map((row: any) => ({
        id: row.id,
        username: row.data.username || "unknown",
        commentText: row.data.comment_text || "",
        automationName: row.data.automation_name || null,
        triggerType: row.data.trigger_type || null,
        triggerValue: row.data.trigger_value || null,
        matched: Boolean(row.data.matched),
        isFollower: row.data.is_follower ?? null,
        actionTaken: row.data.action_taken || "",
        channel: row.data.channel || "instagram",
        createdAt: row.data.created_at || row.created_at,
      }))

    const channelFilter = request.nextUrl.searchParams.get("channel")
    const filteredLogs =
      channelFilter === "instagram" || channelFilter === "facebook"
        ? logs.filter((log) => log.channel === channelFilter)
        : logs

    return NextResponse.json({ logs: filteredLogs })
  } catch (error) {
    console.error("[dashboard/logs] Error:", error)
    return NextResponse.json({ error: "Failed to fetch trigger logs" }, { status: 500 })
  }
}
