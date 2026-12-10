// Meta moved apps created after 30 Oct 2026 to "Unified Login"
// (Facebook Login for Business with a config_id). Those apps have no separate
// Instagram app ID/secret and must call graph.facebook.com with the explicit
// Instagram professional account ID instead of graph.instagram.com + "me".
// Older apps keep using Instagram Login; presence of a login config ID env
// var is the switch between the two modes.

export function instagramLoginConfigId(): string | undefined {
  return process.env.INSTAGRAM_LOGIN_CONFIG_ID || process.env.NEXT_PUBLIC_INSTAGRAM_LOGIN_CONFIG_ID || undefined
}

export function isUnifiedLogin(): boolean {
  return Boolean(instagramLoginConfigId())
}

export function graphBase(version = "v24.0"): string {
  return isUnifiedLogin()
    ? `https://graph.facebook.com/${version}`
    : `https://graph.instagram.com/${version}`
}

/**
 * Path segment for the connected Instagram account. Under Unified Login the
 * token belongs to a system user, so "me" is not the IG account — the
 * explicit IG professional account ID is required. Under Instagram Login
 * "me" resolves to the IG account and any explicit ID is ignored.
 */
export function accountSegment(accountId?: string | number | null): string {
  if (isUnifiedLogin() && accountId) return encodeURIComponent(String(accountId))
  return "me"
}
