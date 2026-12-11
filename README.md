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

## Contributing & Support

Star this repo if it helped you! Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

- **Email:** [usmanjutt04747@gmail.com](mailto:usmanjutt04747@gmail.com)
- **Instagram:** [@aurafarming.studio](https://www.instagram.com/aurafarming.studio/)
- **LinkedIn:** [Muhammad Usman Tariq](https://www.linkedin.com/in/muhammad-usman-tariq-ab33ab32a/)
