// Facebook connection status for the dashboard.
//
//   GET    → connected Pages for the signed-in user (id, name, subscribed
//             fields). No tokens are ever returned to the browser.
//   DELETE → disconnect a Page: unsubscribe it from the app's webhook
//             fields (best effort) and delete its stored token.

import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { getInstagramSession } from "@/lib/instagram-session"

function unauthorized() {
  return NextResponse.json({ error: "Sign in to Instagram again to manage Facebook Pages." }, { status: 401 })
}

export async function GET(request: NextRequest) {
  const userId = getInstagramSession(request)
  if (!userId) return unauthorized()
  try {
    const supabase = await getSupabaseServerClient()
    const { data, error } = await supabase
      .from("facebook_pages")
      .select("page_id,page_name,subscribed_fields,created_at,updated_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
    if (error) throw error
    return NextResponse.json({ pages: data || [] })
  } catch (error) {
    console.error("[fb-status] GET error:", error)
    return NextResponse.json({ error: "Failed to fetch Facebook Pages" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const userId = getInstagramSession(request)
  if (!userId) return unauthorized()
  try {
    const pageId = request.nextUrl.searchParams.get("page_id")
    if (!pageId) return NextResponse.json({ error: "Missing page_id" }, { status: 400 })

    const supabase = await getSupabaseServerClient()
    const { data: page } = await supabase
      .from("facebook_pages")
      .select("access_token")
      .eq("user_id", userId)
      .eq("page_id", pageId)
      .maybeSingle()

    // Best effort: unsubscribe the Page from the app's webhook fields.
    if (page?.access_token) {
      try {
        await fetch(
          `https://graph.facebook.com/v24.0/${encodeURIComponent(pageId)}/subscribed_apps?access_token=${encodeURIComponent(page.access_token)}`,
          { method: "DELETE", signal: AbortSignal.timeout(10000) },
        )
      } catch {
        // Non-fatal — the stored token is deleted below regardless.
      }
    }

    const { error } = await supabase
      .from("facebook_pages")
      .delete()
      .eq("user_id", userId)
      .eq("page_id", pageId)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[fb-status] DELETE error:", error)
    return NextResponse.json({ error: "Failed to disconnect Facebook Page" }, { status: 500 })
  }
}
