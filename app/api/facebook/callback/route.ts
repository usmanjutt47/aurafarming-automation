// Facebook Page connect — step 2: OAuth callback.
//
//   ?code=...  → exchange for a short user token → exchange for a long-lived
//               user token (60 days) → GET /me/accounts → pick the Page →
//               store its Page access token in `facebook_pages` → subscribe
//               the Page to the app's webhook fields → redirect back to the
//               dashboard settings page.
//
// Page pick order:
//   1. FACEBOOK_PAGE_ID env (when the deployer pins one Page), if it is in
//      the returned list.
//   2. A Page whose name matches FACEBOOK_PAGE_NAME (default
//      "AuraFarming AI & Dev") — the user's own Page.
//   3. The first Page in the list.
//
// Page access tokens obtained from a long-lived user token do not expire
// while the user token is valid; a system-user token (Business Settings →
// System Users) is the production-hardened alternative — see
// FACEBOOK_SUPPORT.md.

import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { getInstagramSession } from "@/lib/instagram-session"
import { fetchManagedFacebookPages, subscribeFacebookPage } from "@/lib/facebook-api"

const GRAPH = "https://graph.facebook.com/v24.0"

function appId(): string | undefined {
  return process.env.FACEBOOK_APP_ID || process.env.INSTAGRAM_APP_ID || undefined
}

function appSecret(): string | undefined {
  return process.env.FACEBOOK_APP_SECRET || process.env.META_APP_SECRET || process.env.INSTAGRAM_APP_SECRET || undefined
}

function redirectUri(request: NextRequest): string {
  return (
    process.env.NEXT_PUBLIC_FACEBOOK_REDIRECT_URI ||
    `${new URL(request.url).origin}/api/facebook/callback`
  )
}

function backToDashboard(request: NextRequest, params: Record<string, string>) {
  const url = new URL("/dashboard/settings", request.url)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return NextResponse.redirect(url)
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const error = searchParams.get("error")
  if (error) return backToDashboard(request, { facebook: "error", reason: error })

  const code = searchParams.get("code")
  if (!code) return NextResponse.json({ error: "Invalid callback" }, { status: 400 })

  const sessionUserId = getInstagramSession(request)
  let stateUserId: string | null = null
  try {
    const state = JSON.parse(Buffer.from(searchParams.get("state") || "", "base64url").toString())
    stateUserId = typeof state?.userId === "string" ? state.userId : null
  } catch {
    // No usable state — fall back to the session cookie below.
  }
  const userId = sessionUserId || stateUserId
  if (!userId) return backToDashboard(request, { facebook: "error", reason: "session_expired" })

  const clientId = appId()
  const clientSecret = appSecret()
  if (!clientId || !clientSecret) {
    return NextResponse.json({ error: "Missing Meta App ID/secret env vars (FACEBOOK_APP_ID / FACEBOOK_APP_SECRET)." }, { status: 500 })
  }

  try {
    // 1. Short-lived user token
    const tokenUrl = new URL(`${GRAPH}/oauth/access_token`)
    tokenUrl.searchParams.set("client_id", clientId)
    tokenUrl.searchParams.set("client_secret", clientSecret)
    tokenUrl.searchParams.set("redirect_uri", redirectUri(request))
    tokenUrl.searchParams.set("code", code)
    const tokenRes = await fetch(tokenUrl, { cache: "no-store" })
    const tokenData = await tokenRes.json().catch(() => null)
    if (!tokenRes.ok || !tokenData?.access_token) {
      console.error("[fb-connect] Token exchange failed:", JSON.stringify(tokenData?.error || tokenRes.status))
      return backToDashboard(request, { facebook: "error", reason: "token_exchange_failed" })
    }

    // 2. Long-lived user token (60 days)
    const longUrl = new URL(`${GRAPH}/oauth/access_token`)
    longUrl.searchParams.set("grant_type", "fb_exchange_token")
    longUrl.searchParams.set("client_id", clientId)
    longUrl.searchParams.set("client_secret", clientSecret)
    longUrl.searchParams.set("fb_exchange_token", tokenData.access_token)
    const longRes = await fetch(longUrl, { cache: "no-store" })
    const longData = await longRes.json().catch(() => null)
    const userToken = longData?.access_token || tokenData.access_token

    // 3. Pages this user manages
    const pages = await fetchManagedFacebookPages(userToken)
    if (!pages.length) {
      console.error("[fb-connect] /me/accounts returned no Pages")
      return backToDashboard(request, { facebook: "error", reason: "no_pages_found" })
    }

    const pinnedId = process.env.FACEBOOK_PAGE_ID
    const preferredName = (process.env.FACEBOOK_PAGE_NAME || "AuraFarming AI & Dev").toLowerCase()
    const page =
      (pinnedId && pages.find((p) => p.id === pinnedId)) ||
      pages.find((p) => p.name.toLowerCase() === preferredName) ||
      pages[0]

    // 4. Store the Page access token
    const supabase = await getSupabaseServerClient()
    const { error: upsertError } = await supabase.from("facebook_pages").upsert(
      {
        page_id: page.id,
        user_id: userId,
        page_name: page.name,
        access_token: page.access_token,
        subscribed_fields: "feed,messages,messaging_postbacks",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "page_id" },
    )
    if (upsertError) throw upsertError

    // 5. Subscribe the Page to the app's webhook fields (best effort: the
    // dashboard webhook config still has to point at /api/facebook/webhook).
    try {
      const sub = await subscribeFacebookPage(page.access_token, page.id)
      console.log("[fb-connect] subscribed_apps:", JSON.stringify(sub))
    } catch (e) {
      console.error("[fb-connect] subscribed_apps request failed:", e)
    }

    return backToDashboard(request, { facebook: "connected", page: page.name })
  } catch (error: any) {
    console.error("[fb-connect] Error:", error)
    return backToDashboard(request, { facebook: "error", reason: "connect_failed" })
  }
}
