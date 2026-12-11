# Aura Farming Automation

Free Instagram comment-to-DM automation with follow gate, self-host your own ManyChat alternative.

## Features

- **Comment-to-DM Automation:** Automatically reply to Instagram comments with DMs, links, or cards when a keyword matches.
- **Follow Gate:** Verify whether a commenter follows your account before sending the reward DM, with a built-in *"I Followed!"* re-check button.
- **Separate Non-Follower Public Reply:** Configure a custom public comment reply for non-followers while followers receive your rotation replies.
- **Live Inbox:** Two-pane inbox to view automated threads and reply manually in real time.
- **Trigger Logs:** Full visibility into every incoming comment webhook (matched, ignored, follow gate, action taken).
- **Conversation Starters & Insights:** Manage DM ice breakers and track workflows, messages sent, and people reached.

## Dashboard Preview

<p align="center">
  <img src="public/dashboard-preview.jpg" alt="Aura Farming Automation Dashboard" width="680">
</p>

## Step-by-Step Setup

### 1. Fork & Clone
```bash
git clone https://github.com/usmanjutt47/aurafarming-automation.git
cd aurafarming-automation
npm install
```

### 2. Supabase Setup
1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** and run `schema.sql` from this repository.
3. Copy your `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

### 3. Meta App Setup
1. Create an app at [developers.facebook.com](https://developers.facebook.com) with **Facebook Login for Business** (`config_id`) and **Instagram** permissions.
2. Set your OAuth Redirect URI to `https://<your-domain>/api/instagram/callback`.
3. Configure your Webhook URL to `https://<your-domain>/api/instagram/webhook` with your `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` and subscribe to `comments` and `messages`.

### 4. Deploy to Vercel
1. Import your forked repository on [vercel.com](https://vercel.com).
2. Add the environment variables below in **Project Settings → Environment Variables**.
3. Deploy!

### 5. Environment Variables
```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

INSTAGRAM_APP_ID=
NEXT_PUBLIC_INSTAGRAM_APP_ID=
INSTAGRAM_APP_SECRET=
NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI=https://<your-domain>/api/instagram/callback
INSTAGRAM_WEBHOOK_VERIFY_TOKEN=
INSTAGRAM_LOGIN_CONFIG_ID=
NEXT_PUBLIC_INSTAGRAM_LOGIN_CONFIG_ID=
```

## Facebook Page Support

The same comment-to-DM automation, for Facebook Pages. One rule model,
one dashboard — rules carry a `channel` (`instagram` | `facebook`) and the
webhook, matching, and delivery code is channel-specific underneath.

### How the Facebook flow works

1. Someone comments a keyword (e.g. `AURA`) on a Page post.
2. Meta sends a `page` webhook (`feed` field) to `/api/facebook/webhook`.
3. The keyword is matched against the Page's active Facebook rules
   (global, or scoped to specific post IDs).
4. **Private reply first:** one Messenger message to the commenter via the
   Send API (`recipient: { comment_id }`). Facebook allows exactly **one**
   private reply per comment, within **7 days** of the comment — a second
   attempt fails with error `#10900`.
5. **Public reply** under the comment (default: "check your dms! 📥" or
   the rule's `public_replies` rotation) — posted only after the private
   reply was sent, same ordering as Instagram.
6. Messenger DMs work the same way: keyword DMs and postbacks
   (`UNLOCK_CONTENT_FB_<ruleId>`) are matched against Facebook DM rules.

### The follow-gate limitation (read this)

Facebook has **no API to check whether a user follows a Page**. The
`/{page-id}/likes` edge returns Pages the Page likes, not users, and
checking a specific user would need that user to grant the `user_likes`
permission — impossible for a random commenter. So the Facebook follow
gate is **honor-system by design**:

- With `check_follow` on, the commenter gets the follow prompt card
  (link to the Page + "I Followed!" button) as their one private reply.
- Tapping "I Followed!" delivers the content over Messenger and is logged
  as `follow_gate_fb_unverified_unlock`.
- The code never claims a follow was verified. Do not "fix" this by
  adding a check — there is nothing to call.

### Meta App setup (Facebook)

1. In the Meta App Dashboard, add the **Messenger** use case
   ("Engage with customers on Messenger from Meta") and the
   **Pages** webhook. (The Instagram use case from the main setup stays
   as-is; this is additive.)
2. Permissions to request (App Review for public use):
   `pages_show_list`, `pages_manage_posts`, `pages_manage_engagement`,
   `pages_read_engagement`, `pages_read_user_content`, `pages_messaging`,
   `pages_manage_metadata`.
   - Standard Access (no review) only works for people with a role on the
     app — same limitation Instagram has. Public use needs Advanced Access
     via App Review, with a screencast of the comment → DM flow.
3. Webhooks product: subscribe the app to the **`page`** object, fields
   `feed`, `messages`, `messaging_postbacks`. Callback URL:
   `https://<your-domain>/api/facebook/webhook`, verify token =
   `FACEBOOK_WEBHOOK_VERIFY_TOKEN`.
4. Connect the Page in the dashboard (Settings → Facebook Page). The
   connect flow stores the Page access token and subscribes the Page with
   `subscribed_fields=feed,messages,messaging_postbacks`. The Page must
   also be added to the Meta Business portfolio that owns it.
5. Env vars (see `.env.example`): `FACEBOOK_WEBHOOK_VERIFY_TOKEN`
   (required), `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` (optional —
   default to the Instagram/Meta app values), `FACEBOOK_PAGE_ID`
   (optional pin).

### Database

Run `scripts/09-add-facebook-support.sql` once in the Supabase SQL editor
(new `facebook_pages` table, `channel` columns on `automations`,
`conversations`, `messages`, indexes + RLS). The `CREATE TABLE`/`INDEX`
parts are also in `schema.sql` so the auto-migration keeps them in sync;
the `ALTER TABLE` column adds are one-time manual steps, same convention
as the RLS policies.

## Contributing & Support

Star this repo if it helped you! Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

- **Email:** [usmanjutt04747@gmail.com](mailto:usmanjutt04747@gmail.com)
- **Instagram:** [@aurafarming.studio](https://www.instagram.com/aurafarming.studio/)
- **LinkedIn:** [Muhammad Usman Tariq](https://www.linkedin.com/in/muhammad-usman-tariq-ab33ab32a/)
