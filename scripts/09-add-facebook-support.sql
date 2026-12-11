-- ==========================================
-- 09. Facebook Page support (one-time migration)
-- ==========================================
-- Run once in the Supabase SQL editor (Dashboard -> SQL Editor), then the
-- app's auto-migration keeps schema.sql in sync on every deploy.
--
-- What this adds:
--   * public.facebook_pages — one row per connected Facebook Page: the Page
--     access token the webhook + senders use, and which webhook fields the
--     Page is subscribed to.
--   * automations.channel — 'instagram' (default, existing rows untouched)
--     or 'facebook'. The webhook + dashboard filter rules by channel.
--   * conversations.channel / messages.channel — 'instagram' (default) or
--     'facebook', so the inbox and trigger logs can tell the channels apart.
--
-- Design rules (same as schema.sql): IF NOT EXISTS everywhere, additive
-- only, no DROP TABLE, existing data is preserved.

-- ==========================================
-- 1. Table: public.facebook_pages
-- ==========================================
CREATE TABLE IF NOT EXISTS public.facebook_pages (
  page_id TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  page_name TEXT NOT NULL,
  access_token TEXT NOT NULL,
  subscribed_fields TEXT NOT NULL DEFAULT 'feed,messages,messaging_postbacks',
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 2. Channel columns (additive; existing rows default to Instagram)
-- ==========================================
ALTER TABLE public.automations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'instagram'
  CHECK (channel IN ('instagram', 'facebook'));

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'instagram'
  CHECK (channel IN ('instagram', 'facebook'));

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'instagram'
  CHECK (channel IN ('instagram', 'facebook'));

-- ==========================================
-- Indexes
-- ==========================================
CREATE INDEX IF NOT EXISTS idx_facebook_pages_user ON public.facebook_pages(user_id);
CREATE INDEX IF NOT EXISTS idx_automations_channel ON public.automations(channel);
CREATE INDEX IF NOT EXISTS idx_conversations_channel ON public.conversations(user_id, channel);

-- ==========================================
-- RLS (manual one-time setup, same convention as schema.sql):
-- service-role key bypasses RLS; these policies restrict the anon role to
-- per-user ownership, matching the automations/conversations policies.
-- ==========================================
DROP POLICY IF EXISTS "facebook_pages_select_own" ON public.facebook_pages;
DROP POLICY IF EXISTS "facebook_pages_insert_own" ON public.facebook_pages;
DROP POLICY IF EXISTS "facebook_pages_update_own" ON public.facebook_pages;
DROP POLICY IF EXISTS "facebook_pages_delete_own" ON public.facebook_pages;

CREATE POLICY "facebook_pages_select_own" ON public.facebook_pages
  FOR SELECT TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "facebook_pages_insert_own" ON public.facebook_pages
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "facebook_pages_update_own" ON public.facebook_pages
  FOR UPDATE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);
CREATE POLICY "facebook_pages_delete_own" ON public.facebook_pages
  FOR DELETE TO anon, authenticated
  USING (user_id = (current_setting('request.jwt.claims', true)::json->>'sub')::bigint);

ALTER TABLE public.facebook_pages ENABLE ROW LEVEL SECURITY;
