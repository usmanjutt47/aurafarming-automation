import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { setInstagramSession } from "@/lib/instagram-session"
import { instagramLoginConfigId } from "@/lib/instagram-graph"

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get("code")
  const error = searchParams.get("error")

  if (error) {
    const redirectUrl = new URL("/", request.url)
    redirectUrl.searchParams.set("error", error)
    return NextResponse.redirect(redirectUrl)
  }

  if (code) {
    const redirectUrl = new URL("/", request.url)
    redirectUrl.searchParams.set("code", code)
    return NextResponse.redirect(redirectUrl)
  }

  return NextResponse.json({ error: "Invalid callback" }, { status: 400 })
}

// Unified Login (Meta apps created after 30 Oct 2026): the code is exchanged
// at graph.facebook.com with the parent Meta App ID/secret, yielding a
// system-user token. The connected IG professional account is discovered via
// /me/assigned_instagram_accounts; its ID becomes both the user row ID and
// business_account_id so webhook entry.id matching keeps working.
async function handleUnifiedCallback(params: {
  code: string
  clientId: string
  clientSecret: string
  redirectUri: string
}) {
  const { code, clientId, clientSecret, redirectUri } = params

  const tokenUrl = new URL("https://graph.facebook.com/v24.0/oauth/access_token")
  tokenUrl.searchParams.set("client_id", clientId)
  tokenUrl.searchParams.set("client_secret", clientSecret)
  tokenUrl.searchParams.set("redirect_uri", redirectUri)
  tokenUrl.searchParams.set("code", code)

  const tokenRes = await fetch(tokenUrl, { cache: "no-store" })
  const tokenData = await tokenRes.json().catch(() => null)
  if (!tokenRes.ok || !tokenData?.access_token) {
    console.error("[unified-login] Token exchange failed:", JSON.stringify(tokenData?.error || tokenRes.status))
    return NextResponse.json(
      { error: tokenData?.error?.message || "Token exchange failed" },
      { status: 400 },
    )
  }

  const accessToken: string = tokenData.access_token
  // System-user tokens may never expire (no expires_in); store a far-future
  // expiry so nothing treats the connection as stale.
  const expiresIn = Number(tokenData.expires_in) > 0 ? Number(tokenData.expires_in) : 10 * 365 * 24 * 60 * 60

  const accountsRes = await fetch(
    "https://graph.facebook.com/v24.0/me/assigned_instagram_accounts?fields=id,username,profile_picture_url",
    { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
  )
  const accountsData = await accountsRes.json().catch(() => null)
  const accounts: any[] = Array.isArray(accountsData?.data) ? accountsData.data : []
  if (!accountsRes.ok || !accounts.length) {
    console.error("[unified-login] assigned_instagram_accounts failed:", JSON.stringify(accountsData?.error || accountsRes.status))
    return NextResponse.json(
      { error: accountsData?.error?.message || "No Instagram account assigned to this login. Connect the IG account to the business portfolio and retry." },
      { status: 400 },
    )
  }

  const preferredUsername = (process.env.INSTAGRAM_PREFERRED_USERNAME || "aurafarming.studio").toLowerCase()
  const account =
    accounts.find((a) => String(a.username || "").toLowerCase() === preferredUsername) || accounts[0]
  const businessAccountId = String(account.id)
  const loginUserId = businessAccountId
  const username = account.username || `user_${loginUserId}`
  const profilePic: string | null = account.profile_picture_url || null

  const supabase = await getSupabaseServerClient()
  const { error: upsertError } = await supabase.from("users").upsert(
    {
      id: loginUserId,
      username,
      access_token: accessToken,
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      updated_at: new Date().toISOString(),
      business_account_id: businessAccountId,
      page_id: businessAccountId,
    },
    { onConflict: "id" },
  )
  if (upsertError) throw upsertError

  // Subscribe this IG account to the app's webhook fields (best effort: the
  // dashboard webhook config still has to point at /api/instagram/webhook).
  try {
    const subRes = await fetch(
      `https://graph.facebook.com/v24.0/${encodeURIComponent(businessAccountId)}/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks`,
      { method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    )
    const subData = await subRes.json().catch(() => null)
    console.log("[unified-login] subscribed_apps:", subRes.status, JSON.stringify(subData))
  } catch (e) {
    console.error("[unified-login] subscribed_apps request failed:", e)
  }

  const response = NextResponse.json({ success: true, username, userId: loginUserId, profilePic })
  // Browsers cap cookie max-age (~400 days); the DB expiry above stays far-future.
  setInstagramSession(response, loginUserId, Math.min(expiresIn, 365 * 24 * 60 * 60))
  return response
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { code } = body
    if (!code) return NextResponse.json({ error: "No code" }, { status: 400 })

    // 1. Env Vars
    const clientId = process.env.INSTAGRAM_APP_ID
    const clientSecret = process.env.INSTAGRAM_APP_SECRET
    const redirectUri = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI

    if (!clientId || !clientSecret || !redirectUri) {
      throw new Error("Missing Env Vars: Check INSTAGRAM_APP_ID")
    }

    if (instagramLoginConfigId()) {
      return handleUnifiedCallback({ code, clientId, clientSecret, redirectUri })
    }

    // 2. Exchange Code for Short Token
    const tokenParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code,
    })

    const tokenRes = await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams.toString(),
    })

    const tokenData = await tokenRes.json()
    if (!tokenRes.ok) {
      if (tokenData.error_message?.includes("authorization code has been used")) {
        // Harmless double-fire from React StrictMode or double clicks
        return NextResponse.json({ error: "Code already used" }, { status: 400 })
      }
      console.error("[v0] 🔴 Token Error:", JSON.stringify(tokenData, null, 2))
      return NextResponse.json({ error: tokenData.error_description || "Token failed" }, { status: 400 })
    }

    const shortToken = tokenData.access_token
    const loginUserId = tokenData.user_id.toString()

    // 3. Exchange for Long Token (60 Days)
    const longLivedUrl = `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${clientSecret}&access_token=${shortToken}`
    const longRes = await fetch(longLivedUrl)
    const longData = await longRes.json()
    const accessToken = longData.access_token || shortToken
    const expiresIn = longData.expires_in || 5184000

    // 4. Get Username + IG Professional Account ID (webhook-matching ID)
    // Per Meta docs: /me?fields=user_id returns the IG_ID that matches webhook entry.id
    // https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/get-started
    let username = `user_${loginUserId}`
    let businessAccountId = loginUserId // fallback
    let profilePic: string | null = null

    try {
      const meRes = await fetch(
        `https://graph.instagram.com/v24.0/me?fields=user_id,username,profile_picture_url&access_token=${accessToken}`
      )
      const meData = await meRes.json()
      console.log("[v0] 📋 /me response:", JSON.stringify(meData))

      if (meData.username) username = meData.username
      if (meData.profile_picture_url) profilePic = meData.profile_picture_url
      if (meData.user_id) {
        businessAccountId = meData.user_id.toString()
        console.log(`[v0] 🎯 Got IG Professional Account ID (user_id): ${businessAccountId}`)
      } else {
        console.warn(`[v0] ⚠️ /me did not return user_id, using loginUserId: ${loginUserId}`)
      }
    } catch (e) {
      console.error("[v0] /me request failed:", e)
    }

    // 6. Save/Update User
    const supabase = await getSupabaseServerClient()

    const updates: any = {
      username,
      access_token: accessToken,
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      updated_at: new Date().toISOString(),
      business_account_id: businessAccountId,
      page_id: businessAccountId, // Always keep in sync
    }

    console.log(`[v0] 💾 Saving user: ${username} | id=${loginUserId} | biz_id=${businessAccountId}`)

    const { error: upsertError } = await supabase
      .from("users")
      .upsert({ id: loginUserId, ...updates }, { onConflict: "id" })

    if (upsertError) throw upsertError

    const response = NextResponse.json({ success: true, username, userId: loginUserId, profilePic })
    setInstagramSession(response, loginUserId, Number(expiresIn))
    return response

  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
