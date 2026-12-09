# Timora — public web app

Timora, Smart Daily Life Organizer. "Organize ur time to enjoy every day."
Standalone Vite + React + TypeScript rebuild of the Timora app, backed by
Supabase. The Muse fullstack artifact stays the private dev copy; this
project is the public route.

## Status — Phase 1 (2026-12-09)

**Built and verified:** project scaffold, Supabase client from env vars,
app shell (mobile-first 480px column, fixed header, bottom-dock navigation,
Day/Night, 8 colour themes, EN/FR/Fusha-Arabic i18n with full RTL), and the
complete auth flow: sign-up (display name, unique @username, Student/Worker)
with 6-digit OTP code screen, sign-in, forgot password via code, code
resend (60s wait), change password with current-password check, hCaptcha
widget on every auth form (token sent as `captchaToken`).

**Still to build (later phases):** Today / Week / Study & Work tabs
(tasks, lessons, Focus Mode, Hobbies, Mood, Places, Progress Report),
Routine Intelligente, AI Chat, Study Assistant, Leaderboard, Social
(@username search, follow requests, groups, chat, posts, games), push
notifications, and the `timora-push` Edge Function + Supabase Cron.

## Setup

```bash
npm install
cp .env.example .env   # fill in the real values, never commit .env
npm run dev            # local dev
npm run build          # typecheck + production build
npm run preview        # serve the production build locally
```

## Environment variables

| Variable | What it is |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable (anon) key — client-safe, NOT a secret |

For the public deploy, enter these in **Cloudflare Pages → Settings →
Environment variables**. Never put the service-role key, database password,
Gemini key, Gmail App Password or hCaptcha secret anywhere in this repo.

## Deploy (Cloudflare Pages, free)

- Build command: `npm run build`
- Output directory: `dist`
- Add the two env vars above.
- SPA fallback: `public/_redirects` contains `/* /index.html 200`.

After deploy, in Supabase: set the Site URL to the public URL and add
`https://<domain>/**` to Redirect URLs; check the hCaptcha sitekey's domain
allowlist. See the phase report for the full checklist.

## Known gaps (from the spec, /tmp/timora-spec.md §11)

- The base schema file has no `username` column and no `reminder_time`
  column, and no push tables — the live Supabase project gained the username
  column/index via a later migration; the rebuild adds `reminder_time` and
  the push tables as part of later phases.
- Per-theme hex values, points/levels/badges definitions, Progress Report
  contents and AI payload shapes are not in the sources and need owner
  confirmation before those features are built.
