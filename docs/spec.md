# Timora — Consolidated Implementation Spec (rebuild: Vite + React + TypeScript)

> Source of truth: the five sources listed in §0. Nothing here is invented;
> anything not in those sources is listed in §11 Gaps. Items marked
> **[memory]** come only from project memory (not the five files) and must be
> re-confirmed with the owner before building on them.

## 0. Sources

1. `workspace/goals/timora-graduation-project/GOAL.md`
2. `files/timora-resume-professionnel/.src/index.html` (professional résumé, FR)
3. `files/timora-fonctionnalites/build_nouveautes_app.py` (9 new features, 2026-12-01/02, updated 2026-12-09)
4. `hidden_files/timora-supabase-schema.sql` (22 tables, RLS, buckets — **the data model is law**)
5. `hidden_files/timora-ai/index.ts` (Edge Function `timora-ai`)
   Plus project memory for auth/theme/notification details the five files
   do not spell out (marked **[memory]**).

## 1. App identity

- **Name:** Timora — from *Time* + *Ora* (hour). **Tagline:** Smart Daily Life Organizer.
- **Slogan:** "Organize ur time to enjoy every day"
- **Philosophy:** not to work more, but to live the day better, with balance,
  without sacrificing rest time. Never suggest skipping rest, meals or sleep
  to work more (hard-coded in the AI system prompt).
- **Target users:** everyone — students, young workers, busy people, anyone
  wanting good habits. Not students only. User picks **Student or Worker**
  at registration; changeable later on the account screen.
- **Competitors (brief):** Todoist, TickTick, Google Calendar, Notion, My Study Life.
- **Logo/brand colours:** #092B78, #1769D2, #3998F5, #A9D4FF, #FFFFFF.
  Blue rounded "T" logo; rounded font for the wordmark **[memory]**.
- **App palette (dark design):** Midnight Navy #14243D, Deep Blue #243B5A,
  Electric Cyan #42C6D9, Light Cyan #DDF8FA, Soft White #F7FAFC.
- **Style:** minimaliste, moderne, dynamique et accessible. Values:
  organisation, équilibre, simplicité, autonomie, bien-être.
- **No ads** anywhere **[memory]**.
- **Platform:** mobile-first phone app. Data on the server (Supabase), real account. Fresh start: all tables start empty; no migration of local data.

## 2. Features per tab

Bottom-dock navigation. Tab list below is assembled from the résumé +
nouveautés slide; the five files never enumerate the dock exactly (see §11).

### 2.1 Today (Daily Planner)
- Today's tasks, with categories: Study, Work, Personal, Leisure, Rest
  (schema: `etude, travail, personnel, loisir, repos, autre`).
- Add Task: "+" button in the Study tab / "+ Task" in "My tasks" **[memory]**.
- Each task: title (1–120 chars), date, start/end time, priority (haute/moyenne/basse), notes, done flag, source (`manuel` | `ia`).
- Reminders card in Today; bell counting remaining tasks **[memory]**.
- **Routine Intelligente:** AI organises the whole day — study/work, breaks, meals, leisure, rest — and the study programme (lessons, summaries, revisions, exams, reminders). Applied blocks become tasks with `source='ia'`. Editable routine times **[memory]**.
- Profile photo or name initials at the top of every tab; tapping opens the account screen **[memory]**.

### 2.2 Week (Weekly Planner)
- Clear view of the whole week (tasks by day). No further detail in sources.

### 2.3 Study / Work ("My studies & work")
- **Student:** Study tab. Lessons, summaries, revisions, homework, exams. Kinds: `cours, resume, revision, devoir, examen`; status `a_faire | en_cours | termine`; due date + optional due time; notes.
- **Worker:** tab becomes **Work** ("My work", briefcase icon) with only Meeting / Project / Work task kinds (`reunion, projet, tache`); **AI Assistant — work** (no save-as-summary); Focus Mode at the bottom. Existing study items are hidden, not deleted, and return on switching back to Student **[memory]**.
- **AI Study Assistant** (4 modes, from the user's real lessons/exams/meetings/projects): **Explain** (simple explanation + short examples), **Quiz** (5 multiple-choice questions), **Flashcards** (8–10 cards), **Revision plan** (dated plan, small daily steps). Answers saveable as summaries in "My studies" (Student only).
- **Focus Mode (Pomodoro):** sessions of 25, 50 or 90 minutes, or a custom
  duration. Finished sessions stored in `focus_sessions` (1–480 min).
- **My places:** study/work places — library, café, home, school, park,
  office, coworking, other; address, notes, rating 1–5.
- **My hobbies (formerly Habits):** hobby tracking (reading, sport, music,
  drawing…); one check per hobby per day (`habit_logs`, unique habit+date).
- **Mood:** one mood 1–5 per day + optional note (`moods`, unique user+date).
- **Progress Report:** weekly progress report (contents not specified — §11).

### 2.4 AI Chat (own tab)
- Free conversation with an AI that knows the user's real data: today's tasks, upcoming lessons/exams, hobbies, mood, points and level.
- Answers in the app language; **auto-detects the language of each message** (Darija, French, Arabic, English, or any other language — unmatched languages are sent as `'auto'` and Gemini detects and answers in that language) and answers fully in that language, even if the app language differs.
- History saved (`ai_chat_messages`); welcome message, ready-made suggestions, typing indicator, button to delete the conversation. If the AI is unavailable, a simple answer from the user's own data, labelled as such **[memory]**.
- Full-screen tab: header hidden on the chat tab, bottom dock stays visible under the chat (unchanged) and the chat ends above it; writing box pinned at the bottom above the dock; labelled Back button returns to the previous tab; intro text only while the conversation is empty **[memory]**.
- No "Replied in …" language badge on AI replies **[memory]**.

### 2.5 Leaderboard (own tab)
- Ranking by points, podium (gold/silver/bronze) for the top 3. Includes all Social people (0 pts if none) in its own tab only.
- **Points:** earned per accomplishment — task done 10, focus session 15, lesson/revision done 10, hobby done 5 **[confirmed 2026-12-10]**. **8 levels** (one per 100 points), **13 badges** (tasks 1/10/50, focus 1/10/25, hobbies 1/10, lessons 1/10, points 100/500, level 8). Points/badges are visible only with the Leaderboard.
- **Weekly reward:** #1 each week gets a weekly certificate + title "Star of the Week" with a gold star.
- Every real Timora user competes on the leaderboard (added 2026-12-11 at the user's request): their points/level are computed server-side by SECURITY DEFINER `get_leaderboard()` (same formula as the owner's live points; returns only safe public columns — name, username, avatar path, creator mark, points, weekly points, level), shown with avatars and the gold check; Star of the Week goes to the week's top earner among real users. `leaderboard_entries` holds only manually added competitors (name → points, unique name per user) for people not in the app.
- Points formula, level thresholds and badge list confirmed 2026-12-10 (see §2.5).

### 2.6 Social (own tab)
- **People:** added manually (name, emoji, bio), each with a profile page. Follow / Following / Followers counts. **Block** and **Report** a person (report reasons: `spam, inappropriate, harassment, other`). Jilali is person id 1 in the owner's circle (emoji ✨) **[memory]**.
- **Find friends by unique @username**; search by name or @username. Public accounts: direct Follow. Private accounts: Request button (requester sees "Requested", can cancel; owner approves/declines in Requests). Follow-request notifications: count badge on Social + banner naming the requester opening Social → Requests; clears on approve/decline. Header bell opens a Notifications list; each entry goes to its own place. While a request is pending the bell badge turns red and counts pending requests + today's remaining tasks **[memory]**.
- **Social phase (built 2026-12-11, migration `docs/timora-social-phase-migration.sql` — owner applies it):** real-user Social uses NEW cross-user tables, because the base schema is per-user RLS only: `user_posts` (+ `user_post_likes`), `dm_threads`/`dm_messages`, `user_groups`/`user_group_members`/`group_messages`, plus SECURITY DEFINER `get_public_profile(uuid)` / `get_public_profiles(uuid[])` (safe columns only) for reading other users. Posts are visible to the author, the wall owner, anyone when the author is public, or an accepted follower. DMs are readable only by the two participants; groups only by owner + members. Follow requests use the existing `user_follows` table. Chat photos upload to the private `chat-photos` bucket and are shown to the other participant via a signed URL (no storage-policy change). Games are OUT of scope for this phase. Social people do NOT yet join the Leaderboard board (their points cannot be computed from their data) — that stays a manual-competitors board until a design exists. **Post photos + stories (added 2026-12-11, migration `docs/timora-post-photos-stories-migration.sql`):** posts can carry one photo (public `post-photos` bucket, `user_posts.photo_path`, max 5 MB, text optional when a photo is present — the text check was relaxed to 0–500 chars); stories are photo + optional caption in `user_stories`, shown for 24h in a tray above the feed (own circle first with + to add, followed users' circles, tap to watch with prev/next and delete for own), visible under the same rules as posts. **RLS lesson (2026-12-11):** the group policies originally read each other's tables directly (user_groups_select ↔ user_group_members_select, group_messages via members), which made PostgreSQL raise "infinite recursion detected in policy" (42P17) on ANY authenticated query — Messages and Groups could never load. Fixed by SECURITY DEFINER helpers `is_group_member(bigint)` / `is_group_owner(bigint)` (migration `docs/timora-group-rls-recursion-fix.sql`); group policies must always go through these helpers, never direct cross-table reads.
- **Messages:** direct chat per person, group chat per group; last message shown in the Messages list. Message kinds: text, photo, sticker, game card. Chat photos from the phone (up to 5 MB **[memory]**), written message kept as caption; photo/sticker shows in the Messages list preview. Deleting a person or group also deletes its photos **[memory]**. Sticker pack: **24 large stickers** next to the writing box **[memory]**.
- **Posts / Feed:** publish a post on one's own wall or another person's page (text 1–500 chars); Feed gathers them with Like, delete, and **comments (added 2026-12-11, migration `docs/timora-post-comments-migration.sql`):** each post shows a comment count; tapping it opens the comments with author names, a composer (max 500 chars), and delete for the comment's author or the post's author. Comments live in `post_comments` and follow the same visibility rule as likes.
- **Games in chat:** chess, checkers (dama), sudoku. Game card opens the `chat_games` row; full board state as JSON (≤20 000 chars in the old app). Chess Elo: start 1200, K=32; one `chess_ratings` row per identity (`me`, `person:<id>`, `group:<id>`); Elo snapshots filled when a chess game finishes (winner `me | them | draw`).
- **Account screen** (dedicated screen): opened by tapping the avatar at top of any tab, or from the "My account" bar at the top of Settings (added 2026-12-11 at the user's request) — the Settings bar opens directly on the Edit Details form (only the account's own info: photo, display name, @username, bio max 150 chars, gender female/male/other/prefer-not-to-say, phone, email), with Back returning to the Settings menu; the avatar opens the full account page. Shows profile photo, profile, Edit my details (display name, @username with uniqueness check, bio, gender, phone, email — email change needs the current password and a confirmation email to the new address; photo change/remove uploads to the public `avatars` bucket at `avatars/<user_id>/avatar-<ts>.<ext>`, max 5 MB, shown in the header avatar button and on the account card), Change my password, Student/Worker toggle, phone number, "Signed in" line, Log out (with confirmation) **[memory]**. Gender shows on profile pages under the bio (added 2026-12-11 at the user's request, via `get_public_profile(s)` returning `gender`; changing a function's return type needs DROP FUNCTION first — error 42P13). It is not in `search_profiles`, so it does not appear in search rows.

### 2.7 Settings (menu of bars, each opening its own screen)
Bars **[memory]**: Language, Appearance (Day/Night), Reminders, Colour themes, My mood today, Progress report, My hobbies, My places. Each bar has an icon, its current value and a chevron (chevrons flip in RTL); tapping opens that setting's dedicated screen with a Back button to the menu.
- **Language:** en / fr / ar, applies immediately, saved.
- **Appearance:** Day (default) / Night, sun/moon toggle, saved, applied at once.
- **Reminders:** on/off switch + "Enable phone notifications" button.
- **Colour themes:** see §7.
- **No "My account" card in Settings** (account lives on its own screen).
- **No "Ads & earnings" section** (ads removed).

## 3. Data model (Supabase, schema file is law)

Project URL: `https://ctufoyacyszshmhtnrzu.supabase.co` (publishable key is
embedded in the app client; never put keys/secrets in this spec or in code
that is committed — use env config). PostgREST base: `<url>/rest/v1/`,
`Authorization: Bearer <user JWT>`.
IDs: `bigint GENERATED ALWAYS AS IDENTITY` except `profiles.id` (uuid =
`auth.users.id`). Every table has `user_id uuid REFERENCES profiles(id)
ON DELETE CASCADE` (except `profiles` itself); deleting an account deletes
all its data. `updated_at` kept fresh by `set_updated_at()` trigger.

| # | Table | Key columns (type) | Purpose |
|---|-------|--------------------|---------|
| 1 | `profiles` | `id` uuid PK→auth.users; `display_name` text NOT NULL default ''; `email` text UNIQUE; `phone` text; `bio` text; `avatar_path` text; `profile_type` text 'student'\|'worker' default student; `visibility` 'public'\|'private' default public; `is_creator` boolean default false; `privacy_accepted_at` timestamptz; created/updated_at | One row per account; app must create it with id = auth.uid() after signup |
| 2 | `user_settings` | `user_id` uuid PK→profiles; `language` en\|fr\|ar default en; `appearance` day\|night default day; `reminders_enabled` bool default true; `theme_id` (see §7) default 'midnight-ocean'; `custom_bg` text; `custom_accent` text; updated_at | Language/appearance/reminders/theme, follows user across devices |
| 3 | `tasks` | `id` bigint PK; `title` text 1–120; `category` etude\|travail\|personnel\|loisir\|repos\|autre default autre; `date` date NOT NULL; `start_time`/`end_time` time; `priority` haute\|moyenne\|basse default moyenne; `notes` text; `done` bool default false; `source` manuel\|ia default manuel; created/updated_at. Indexes (user_id,date), (user_id,done) | Daily/Weekly Planner; `ia` = applied Smart Routine block |
| 4 | `lessons` | `subject` text 1–80; `title` text 1–120; `kind` cours\|resume\|revision\|devoir\|examen\|reunion\|projet\|tache default cours; `due_date` date NOT NULL; `due_time` time; `notes`; `status` a_faire\|en_cours\|termine default a_faire | Study/Work organiser |
| 5 | `habits` | `name` text 1–60; `emoji` text | Hobbies (loisirs) |
| 6 | `habit_logs` | `habit_id`→habits; `date` date; `done` bool default true; UNIQUE(habit_id, date) | One check per hobby per day |
| 7 | `moods` | `date` date; `mood` int 1–5; `note` text; UNIQUE(user_id, date) | One mood per day |
| 8 | `places` | `name` text 1–80; `kind` bibliotheque\|cafe\|maison\|ecole\|parc\|bureau\|coworking\|autre default autre; `address`; `notes`; `rating` numeric 1–5 | Study/work places |
| 9 | `focus_sessions` | `minutes` int 1–480; `label` text; `session_date` date default CURRENT_DATE | Finished Pomodoro sessions |
| 10 | `leaderboard_entries` | `name` text 1–60; `emoji`; `points` int ≥0 default 0; UNIQUE(user_id, name) | Manual Top competitors only |
| 11 | `social_people` | `name` text 1–60; `emoji`; `bio`; `visibility` public\|private default public; `blocked` bool default false; `report_reason` spam\|inappropriate\|harassment\|other; `reported_at` timestamptz | Social circle (manual entries) |
| 12 | `follows` | `person_id`→social_people; `direction` following\|follower; UNIQUE(user_id, person_id, direction). Row presence = follow on | Follow state both directions |
| 13 | `social_groups` | `name` text 1–60; `emoji`; `description` text | Groups |
| 14 | `group_members` | PK (group_id, person_id) | Group membership |
| 15 | `conversations` | `kind` dm\|group default dm; `person_id` (dm) or `group_id` (group); CHECK enforces exactly one target; unique dm per (user,person), unique thread per (user,group) | One DM per person, one thread per group |
| 16 | `social_messages` | `conversation_id`→conversations; `sender_person_id` NULL = me, else the speaking person (pass-and-play); `kind` text\|photo\|sticker\|game default text; `text` (message / photo caption); `photo_path` text; `mime_type`; `sticker` text (id from 24-pack); `game_id`→chat_games | Chat messages |
| 17 | `posts` | `wall_person_id` NULL = own wall, else person's wall; `text` 1–500 chars | Wall posts |
| 18 | `post_likes` | PK (post_id, liker_person_id); liker 0 = me | Likes per person |
| 19 | `chat_games` | `conversation_id`; `game` chess\|checkers\|sudoku; `state` jsonb NOT NULL (full board); `status` playing\|finished default playing; `winner` me\|them\|draw; `elo_me_before/after`, `elo_them_before/after` int | In-chat games |
| 20 | `chess_ratings` | `player_key` 'me' \| 'person:%' \| 'group:%'; `rating` int default 1200; `games/wins/losses/draws` int default 0; UNIQUE(user_id, player_key) | Elo per identity, shared across conversations |
| 21 | `ai_chat_messages` | `role` user\|assistant; `text`; `detected_lang` en\|fr\|ar\|darija\|auto | AI Chat history |
| 22 | `snoozed_reminders` | `task_id`→tasks; `snoozed_until` timestamptz NOT NULL | Alarm snooze state (Snooze 5 min) |

### 3.1 RLS (all 22 tables, RLS enabled)
- **Per-user only:** authenticated users can SELECT/INSERT/UPDATE/DELETE
  only their own rows (`auth.uid() = user_id`; for `profiles`,
  `auth.uid() = id`). Anon key alone reads/writes NOTHING.
- Child tables via parent: `group_members` (via `social_groups`),
  `social_messages` + `chat_games` (via `conversations`), `post_likes`
  (via `posts`).
- **Schema-file caveat:** the schema header states there is *no shared-user
  access* and cross-user features (username search, public profiles
  directory) need a redesigned RLS and are NOT covered. But the app already
  has friend search by @username, follow requests and a public/private
  model **[memory]** — the rebuild must design that cross-user RLS (e.g. a
  public `search_profiles` view/function) instead of copying this file's
  policies verbatim. See §11.
- No password column anywhere. Auth lives in Supabase Auth (`auth.users`).

### 3.2 Storage buckets
- `avatars` — **public**. Object path `avatars/<user_id>/…`; only the owner
  can upload/update/delete their own avatar.
- `chat-photos` — **private**. Path `chat-photos/<user_id>/…`; only the
  owner can read/write their own photos. Tables store only the object path,
  never the image bytes.

### 3.3 Enums (CHECK constraints — use these exact values)
- `profile_type`: student, worker · `visibility`: public, private · `language`: en, fr, ar · `appearance`: day, night
- `theme_id`: midnight-ocean, lavender-dream, forest-green, rose-quartz, sunset-orange, royal-purple, minimal-monochrome, ocean-breeze
- `task category`: etude, travail, personnel, loisir, repos, autre · `priority`: haute, moyenne, basse · `task source`: manuel, ia
- `lesson kind`: cours, resume, revision, devoir, examen, reunion, projet, tache · `lesson status`: a_faire, en_cours, termine
- `place kind`: bibliotheque, cafe, maison, ecole, parc, bureau, coworking, autre · `follow direction`: following, follower
- `conversation kind`: dm, group · `message kind`: text, photo, sticker, game · `game`: chess, checkers, sudoku · `game status`: playing, finished · `game winner`: me, them, draw
- `report_reason`: spam, inappropriate, harassment, other · `chat role`: user, assistant · `detected_lang`: en, fr, ar

## 4. Auth flow (exact detail)

**[memory]** for most of this section — the schema file only proves
Supabase Auth + `profiles.id = auth.users.id` + `privacy_accepted_at`.
- **Sign-up:** email + password. Privacy policy must be accepted at signup
  (`privacy_accepted_at` set). Profile type (Student/Worker) chosen on the
  registration form. Then a **6-digit email OTP code** is sent (custom SMTP,
  sender timora706@gmail.com **[memory]**); sign-up uses **codes, not links**.
- **Code screen:** **6 separate boxes**, one digit each; **auto-advance**
  to the next box on entry; resend with a **60-second wait** before it can
  be requested again. Same 6-box screens for sign-up confirmation and
  forgot-password.
- **Sign-in:** email + password. Session saved (per-origin localStorage in
  the old app — the rebuild should use one stable entry point so the
  session persists) **[memory]**.
- **Forgot password:** via emailed 6-digit code, then set a new password.
- **Change password:** on the account screen; requires the **current
  password** check.
- **Password rules [memory]:** minimum **12** characters, requiring
  lowercase, uppercase, digits and symbols.
- **Username [memory]:** unique `@username`, **lowercase, 3–20 chars**,
  required at sign-up, changeable in Settings. ⚠️ **Gap:** the schema file
  has **no `username` column** in `profiles` — the rebuild must add it
  (unique, lowercase-checked) or the search/follow features cannot work.
- **hCaptcha [memory]:** widget on sign-up, sign-in, forgot-password,
  code-resend and change-password forms; the token is sent to Supabase Auth
  as **`captchaToken`**. (Server-side secret is held by the owner, never in
  the app or this spec.)
- **MFA [memory]:** TOTP (Google Authenticator) enabled on the owner's
  Supabase account; 2FA code prompt on fresh sign-in.
- **After signup:** the app must create the `profiles` row with
  `id = auth.uid()` and a `user_settings` row (defaults: en, day,
  midnight-ocean, reminders on). Until the profile row exists the user
  owns no data.
- **Splash [memory]:** on open, the logo shows centred, then sign-up/sign-in.

## 5. Edge Function contract — `timora-ai`

- **Endpoint:** `POST https://ctufoyacyszshmhtnrzu.supabase.co/functions/v1/timora-ai`
  (function name `timora-ai`; base URL from the Supabase project URL).
- **Auth:** headers `apikey: <publishable key>` + `Authorization: Bearer <user JWT>`.
  Function verifies the JWT via `supabase.auth.getUser()`; **401**
  `{ok:false, error:"Not signed in"}` if missing/invalid. CORS `*`
  (each build had its own origin); the JWT is the real auth, not cookies.
- **Model:** Google Gemini `gemini-3.5-flash-lite`, key from the Edge
  Function secret `GEMINI_API_KEY` (never in the app). Temperature 0.7.
- **Request (all actions):** `{ "action": "<name>", "language": "en"|"fr"|"ar"|"darija"|"auto", "payload": {…} }`
  `language` defaults to `"en"` if absent. `generateRoutine` never sends `'auto'` (uses the app language).
- **Response:** success `{ok:true, result: …}`; errors
  `{ok:false, error:"…"}` with HTTP 405 (non-POST), 400 (unknown action),
  401 (not signed in), 500 (no API key / AI failure).
- **Language handling:** `languageName()`: fr → French; darija → "Moroccan Darija"; ar → "Modern
  Standard Arabic (Fusha) — never Moroccan Darija"; **auto → "the same language as the user's message — detect it from the message itself"** (Gemini detects any other language: Chinese, Spanish, …); default English.
  System prompt always includes the Timora philosophy (balance, never skip
  rest/meals/sleep). All AI answers in the requested language. Client `detectLanguage()` returns `'auto'` only after ruling out Darija/French; Arabic script → ar/darija.
- **Timeouts / retries:** `callGemini` default 40 000 ms deadline,
  max 4096 output tokens; **chat: 25 000 ms, 1536 tokens**. Up to 2
  attempts: a Gemini **503 is retried once after 2 s** (only if >5 s
  remain in the deadline). Client-side hard deadline for AI Chat is
  **35 s [memory]**, then the labelled own-data fallback shows.
- **Actions:**
  - `generateRoutine` — payload: client-defined JSON describing the day to
    organise (exact fields NOT defined in the function — §11). System
    prompt: protect lunch time and the hour before bedtime (never schedule
    study/work there); alternate study/work blocks with short breaks;
    include rest, meals, leisure; cover wake-up → bedtime, sorted by time.
    Response: `{ok:true, result:{blocks:[{title, reminder_time:"HH:MM",
    durationMinutes, category:"study|work|personal|leisure|rest", note}]}}`
    (`reminder_time` = block start time, 24 h format; JSON only).
  - `askStudyAi` — payload: `{mode, …lesson/exam/meeting/project fields}`
    (exact fields client-defined — §11).
    - `mode:"quiz"` → `{result:{questions:[{question, choices:[4 strings], answer:0-3}]}}` (5 questions, JSON only).
    - `mode:"flashcards"` → `{result:{cards:[{front, back}]}}` (8–10 cards, JSON only).
    - `mode:"explain"` / `"revisionPlan"` / default → `{result:{text:"…"}}`
      free text; explain simply with short examples; revision plan = dated
      plan with small daily steps; use only the given lesson/exam/question.
  - `chatWithAi` — payload: `{message, context:{…real user data…},
    history:[{role:"user"|"assistant", text}]}`. History is trimmed to the
    **last 10 messages [memory]** before sending. System prompt: use the
    real data given (today's tasks, lessons, exams, hobbies, mood, points,
    level) when relevant; keep answers short and warm, max one concrete
    suggestion; **if the user writes in a different language than the app
    language, answer in the language they wrote in.**
    Response: `{ok:true, result:{text:"…"}}`.
  - Unknown action → 400 `{ok:false, error:"Unknown action: <name>"}`.
- **JSON parsing:** function strips ```json fences, then `JSON.parse`;
  on failure returns `{text: <raw>}`.
- **No Gemini key in the app.** Routine/Chat/Study Assistant call the
  function with the signed-in user's token and real data.

## 6. Themes

- **8 ready-made palettes** (`theme_id` values in §3.3):
  Midnight Ocean (default), Lavender Dream, Forest Green, Rose Quartz,
  Sunset Orange, Royal Purple, Minimal Monochrome, Ocean Breeze.
- Each theme recolours the whole app instantly on selection, in Day and
  Night modes. **Live Preview** before applying; **Custom Colours** for a
  background colour + an independent Accent colour (`custom_bg`,
  `custom_accent`); **Reset Theme** returns to the original colours.
  Choice is saved (`user_settings`).
- ⚠️ **Gap:** the sources name the 8 themes but give **no hex values per
  theme** (only the 5-colour app palette in §1). The v71 recolour
  ("each theme keeps its own colour family, solid vivid colours in the same
  logo roles: deep, main, vivid, pale; no glow") is **[memory]** only, with
  no hex values recorded. The builder must get the per-theme hex sets
  confirmed — do not invent them.
- **Day/Night:** Day is the default; sun/moon toggle switches instantly,
  saved in `user_settings.appearance`.

## 7. i18n

- **Languages:** English, Français, **Fusha Arabic** (Modern Standard
  Arabic — never Darija in the app). Switchable in Settings, applies
  immediately, saved (`user_settings.language`).
- **Arabic = full RTL:** layout flips (chevrons flip in RTL).
- **AI language:** per-message auto-detection in AI Chat and the Study
  Assistant (Darija, French, Arabic, English, or any other language via
  `'auto'` — Gemini detects and answers in the message's language).
  The manual Settings selector is the fallback for short/ambiguous
  messages. `ai_chat_messages.detected_lang` stores the detected language.
- **Replies to the user in chat stay in Moroccan Darija (Arabic script)**
  for the human assistant; app Arabic is Fusha. Do not mix the registers.

## 8. Layout rules (mobile-first)

- **Single 480 px column**; fixed header; **bottom-dock navigation**.
- **Touch targets ≥ 44 px**; buttons and fields at least 44 px.
- **Text inputs 16 px** (prevents auto-zoom on iPhone).
- **Modals as bottom sheets** with a drag handle.
- Chats adjusted for the on-screen keyboard.
- Global horizontal-overflow lock (verified at 390 px in English and
  Arabic RTL) **[memory]**.
- App opens directly to sign-up/sign-in (no key-entry screen) **[memory]**.
- Blank-screen/auth-gate fallback + error screen showing the technical
  detail **[memory]**.

## 9. Notifications / reminders

- **Single "Reminder time" per task; the notification is sent exactly at
  that time — no "15 minutes before".** Alarm-like: loud sound, vibration,
  large screen; user can stop the alarm or **snooze 5 minutes**
  (`snoozed_reminders.snoozed_until`).
- In-app: banner + a "Reminders" card in Today + bell counting remaining
  tasks; Settings switch + "Enable phone notifications" button for real
  phone notifications. In-app notifications only work while Timora is open;
  real push also delivers when closed **[memory]**.
- ⚠️ **Contradiction / gap:** the schema file's `tasks` table has **no
  `reminder_time` column** (only `start_time`/`end_time`), and the
  `snoozed_reminders` comment says "Reminders themselves are derived from
  tasks (15 min before + at start)". The rebuild must add a
  `reminder_time` (or define reminder = start_time) and delete the
  15-minutes-before behaviour. Existing tasks kept their former start time
  as the reminder time **[memory]**.
- ⚠️ **Push tables NOT in the schema file:** the task brief names
  `push_subscriptions, push_jobs, push_deliveries, push_vapid_keys` — none
  of these exist in the 22-table schema. Push (service worker + 1-minute
  push schedule **[memory]**) covers task reminders incl. snoozes, follow
  requests, new followers and accepted requests; queued notifications
  arrive when a powered-off phone is turned back on. The rebuild must
  design these tables (or confirm they live elsewhere) — do not assume
  their columns.
- **Push phase (built 2026-12-11, migration `docs/timora-push-phase-migration.sql` — owner applies it):** tables `push_subscriptions` (one row per user + browser endpoint, owner-only RLS) and `push_notifications` (outbox, `(user_id, dedupe_key)` unique so nothing is sent twice); `user_settings.timezone` (client saves its IANA timezone so the server knows local reminder times) and `user_follows.updated_at` (marks approvals). Client: `public/sw.js` (registered from `main.tsx`, `/_redirects` serves it before the SPA catch-all) + `src/lib/push.ts` (VAPID public key, subscribe/unsubscribe, test call); Settings → Reminders now has the reminders on/off switch, "Enable phone notifications" and "Send a test notification". Server: Edge Function `timora-push` (`hidden_files/timora-push/index.ts`, `web-push` via esm.sh) with actions `run` (cron secret `PUSH_CRON_SECRET`, 1-minute Supabase Cron — setup in `hidden_files/timora-push/NOTES.md`) and `sendTest` (user JWT, own devices only). No `push_jobs` / `push_deliveries` / `push_vapid_keys` tables: the outbox covers jobs + deliveries, and VAPID keys live in Edge Function secrets. Still to do by the owner: apply the migration, deploy the function, set its secrets, create the cron, test on the phone, then disable the old Muse 1-minute push cron so reminders are not sent twice.
- Follow-request notifications: see §2.6.

## 10. Verification marks (Creator)

- Gated **strictly on Supabase `profiles.is_creator`** **[memory]** — the
  schema file only defines the boolean (`is_creator`, default false,
  "Creator & Founder" badge). Owner's profile has it set true.
- **Full set** (verified check + gold "Creator & Founder of Timora" badge +
  "Professional account" pill): account screen, Social My page,
  found-profile page, leaderboard rows, leaderboard podium, Star of the
  Week card, weekly certificate.
- **Check only:** feed, search rows, follow-request rows, sticky header,
  follow-request notification entries.
- **No mark:** people / Messages surfaces.
- Owner's mark also shows on posts she writes on another person's page.
- ⚠️ The five files do not specify the marks at all — the surfaces above
  are **[memory]**; re-confirm before building.

## 11. Gaps & ambiguities — DO NOT GUESS, confirm with the owner

1. **Username:** no `username` column in the schema, yet @username search, uniqueness (lowercase 3–20) and follow requests depend on it. Add a column + unique index, or confirm where it lives.
2. **Reminder time:** no `reminder_time` column in `tasks`; schema comment still describes the old "15 min before + at start" derivation. Decide: new column vs. reminder = `start_time`.
3. **Push tables:** `push_subscriptions, push_jobs, push_deliveries, push_vapid_keys` are not in the schema. Columns, scheduling and the Edge Function/cron that sends push are undefined in the sources. — Designed 2026-12-11, see §9 (two tables + Edge Function `timora-push` + 1-minute Supabase Cron; no `push_jobs`/`push_deliveries`/`push_vapid_keys` tables).
4. **Cross-user RLS:** the schema explicitly says cross-user username search / public profiles are NOT covered and need redesigned RLS, but the app already has them. Design (public profile view/function, follow-request rows, who can read whose posts/messages) is undefined.
5. **Theme hex values:** 8 theme names only; no per-theme colours (deep/main/vivid/pale roles) in any source.
6. **Points formula / levels / badges:** confirmed 2026-12-10 — task done 10, focus session 15, lesson/revision done 10, hobby done 5; 8 levels, one per 100 points; 13 milestone badges (see §2.5).
7. **Progress Report contents:** "weekly progress report" is named only; metrics, layout and period are undefined.
8. **AI payload shapes:** `generateRoutine` and `askStudyAi` payload fields are client-defined; the function just `JSON.stringify(payload)`. The client must define (and document) exactly what it sends.
9. **Exact dock tabs:** the five files never list the bottom-dock tabs in order; §2's tab list is assembled from the résumé + nouveautés slide. Confirm tab order/labels and whether Week/Settings are dock tabs.
10. **Follow-request storage:** no `follow_requests` table in the schema (only `follows`, where row presence = follow on). Pending-request state, approve/decline flow and the Requests screen need a design.
11. **Verification-mark surfaces:** specified in memory only (§10).
12. **Weekly Planner, Progress Report, Places details, certificate design, sticker pack contents, chat photo limits (5 MB is memory-only), game rules (chess/checkers/sudoku UI; Elo K=32 is in the schema):** named but not specified in detail in the five files.
13. **hCaptcha sitekey/secret, SMTP credentials, Gemini key, VAPID keys:** secrets — held by the owner / in Supabase secrets; never in code, never in this spec. The hCaptcha secret was entered in Supabase 2026-12-09 **[memory]**; phone check of the widget on sign-up is still pending.
14. **Public launch:** no supported way to export the old fullstack artifact's code; the rebuild is the public route. Recommended host (from prior research **[memory]**): Cloudflare Pages free. Supabase needs only config changes (Site URL, redirect URLs, hCaptcha domain check); push sender must be rebuilt as Edge Function + Supabase Cron. Owner has **not yet confirmed** starting the rebuild — this spec does not authorise launch work.
15. **"Star of the Week" / certificate:** weekly winner = most points earned this week; only the owner has dated activity, so the star is the owner when she earned points this week (competitors' points are entered totals). Implemented 2026-12-10.

## Summary for the builder

- **What:** Timora, Smart Daily Life Organizer — Vite + React + TS, mobile-first (480 px column, bottom dock, bottom-sheet modals, 44 px targets, 16 px inputs), Supabase backend, 3 languages (en/fr/ar Fusha, full RTL for Arabic), Day/Night + 8 colour themes.
- **Backend of record:** the 22-table schema (`hidden_files/timora-supabase-schema.sql`) — per-user RLS, `profiles.id = auth.users.id`, buckets `avatars` (public) / `chat-photos` (private). Start empty.
- **Auth:** Supabase Auth, email + 6-digit OTP in 6-box code screens (auto-advance, 60 s resend), forgot-password via code, change password with current-password check, @username (lowercase 3–20, unique), Student/Worker choice, hCaptcha (`captchaToken`) on auth forms, 12-char complex passwords, TOTP MFA.
- **AI:** one Edge Function `timora-ai` (JWT auth, Gemini `gemini-3.5-flash-lite`): `generateRoutine` (JSON blocks), `askStudyAi` (explain / 5-Q quiz / 8–10 flashcards / revision plan), `chatWithAi` (real user data, last-10 history, 25 s timeout, per-message language auto-detect incl. `'auto'` for any language, Darija answered in Darija). No AI key in the client.
- **Key behaviours:** one Reminder time per task, notification exactly at that time (alarm-like, snooze 5 min); points/levels/badges + Leaderboard with weekly Star of the Week certificate; Social with @username search, follow requests for private accounts, groups, DMs/group chat with photos/stickers/games (chess Elo 1200/K=32, checkers, sudoku), posts/feed with likes; Routine Intelligente; Focus Mode Pomodoro 25/50/90/custom.
- **Do not build on guesswork:** username column, reminder_time column, push tables, cross-user RLS, follow-request storage, theme hex values, points/levels/badges definitions and the AI payload shapes are missing or contradictory in the sources — see §11 and confirm each with the owner before implementing.
