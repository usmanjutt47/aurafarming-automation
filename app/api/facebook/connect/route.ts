// Facebook Page connect — step 1: redirect the signed-in user to the
// Facebook Login dialog.
//
// This is an ADDITIONAL connection on the existing Instagram session, not
// a separate login: the user must already be signed in to Instagram on the
// dashboard (same insta_session cookie the automations API uses). The Page
// token is stored under that user id in `facebook_pages`.
//
// Scopes requested (see FACEBOOK_SUPPORT.md for what each one is for):
//   pages_show_list, pages_manage_posts, pages_manage_engagement,
//   pages_read_engagement, pages_read_user_content, pages_messaging,
//   pages_manage_metadata
// The Meta App ID is the parent app ID — under Unified Login that is
// INSTAGRAM_APP_ID; FACEBOOK_APP_ID overrides it when set.

import { type NextRequest, NextResponse } from "next/server"
import { getInstagramSession } from "@/lib/instagram-session"

const FACEBOOK_OAUTH_SCOPES = [
  "pages_show_list",
  "pages_manage_posts",
  "pages_manage_engagement",
  "pages_read_engagement",
  "pages_read_user_content",
  "pages_messaging",
  "pages_manage_metadata",
].join(",")

function appId(): string | undefined {
  return process.env.FACEBOOK_APP_ID || process.env.INSTAGRAM_APP_ID || undefined
}

function redirectUri(request: NextRequest): string {
  return (
    process.env.NEXT_PUBLIC_FACEBOOK_REDIRECT_URI ||
    `${new URL(request.url).origin}/api/facebook/callback`
  )
}

export async function GET(request: NextRequest) {
  const userId = getInstagramSession(request)
  if (!userId) {
    return NextResponse.json({ error: "Sign in to Instagram first, then connect a Facebook Page." }, { status: 401 })
  }
  const clientId = appId()
  if (!clientId) {
    return NextResponse.json(
      { error: "Missing Meta App ID: set FACEBOOK_APP_ID (or INSTAGRAM_APP_ID under Unified Login)." },
      { status: 500 },
    )
  }

  const dialogUrl = new URL("https://www.facebook.com/v24.0/dialog/oauth")
  dialogUrl.searchParams.set("client_id", clientId)
  dialogUrl.searchParams.set("redirect_uri", redirectUri(request))
  dialogUrl.searchParams.set("scope", FACEBOOK_OAUTH_SCOPES)
  dialogUrl.searchParams.set("response_type", "code")
  // Keep the dashboard origin so the callback can send the user back.
  dialogUrl.searchParams.set("state", Buffer.from(JSON.stringify({ userId })).toString("base64url"))

  return NextResponse.redirect(dialogUrl)
}
