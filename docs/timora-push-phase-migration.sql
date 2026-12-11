-- Timora Push phase — Web Push tables + deltas (2026-12-11)
-- Run once in the Supabase SQL Editor (Timora project).
-- The owner applies this file; the app never applies SQL itself.
--
-- DESIGN
-- * push_subscriptions: one row per (user, browser endpoint). The client
--   upserts its subscription after the user taps "Enable phone notifications"
--   in Settings → Reminders. The Edge Function timora-push reads them with
--   the service-role key (server-side only) to send. A user can have several
--   subscriptions (phone + PC); each endpoint is stored once per user.
-- * push_notifications: outbox. timora-push inserts a row when it finds
--   something due (task reminder, snooze, follow event) and then sends it.
--   (user_id, dedupe_key) is UNIQUE, so a reminder is never sent twice
--   even if the 1-minute cron runs twice or a run is retried. The client
--   never inserts here directly; the test button goes through timora-push
--   (action sendTest) with the user's own JWT.
-- * user_settings.timezone: the client stores its IANA timezone here, so
--   the server can tell when "today at HH:MM" is for each user. Tasks store
--   date + start_time in the user's LOCAL time, never UTC.
-- * user_follows.updated_at: follow rows had only created_at, so the server
--   could not tell when a private follow request was approved (status flips
--   pending → accepted on UPDATE). updated_at is kept by the existing
--   set_updated_at() trigger. Existing rows are backfilled with
--   updated_at = created_at, so the first push run after this migration
--   does NOT re-notify old follows as if they were new.
-- * VAPID keys are NOT stored in any table: the public key lives in the
--   client code (src/lib/push.ts) and the private key in the Edge Function
--   secret VAPID_PRIVATE_KEY. No service-role key is involved in this file.

-- ---------------------------------------------------------------------------
-- 1) Push subscriptions (one row per user + browser endpoint)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint   text NOT NULL,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_push_subscription UNIQUE (user_id, endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_push_subscriptions_select ON public.push_subscriptions;
CREATE POLICY own_push_subscriptions_select ON public.push_subscriptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS own_push_subscriptions_insert ON public.push_subscriptions;
CREATE POLICY own_push_subscriptions_insert ON public.push_subscriptions
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS own_push_subscriptions_update ON public.push_subscriptions;
CREATE POLICY own_push_subscriptions_update ON public.push_subscriptions
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS own_push_subscriptions_delete ON public.push_subscriptions;
CREATE POLICY own_push_subscriptions_delete ON public.push_subscriptions
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.push_subscriptions_id_seq TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) Push outbox (queued / sent / failed notifications, deduped)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_notifications (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN (
                'task_reminder', 'follow_request', 'new_follower',
                'follow_accepted', 'test')),
  title       text NOT NULL,
  body        text NOT NULL DEFAULT '',
  url         text NOT NULL DEFAULT '/',
 -- where the notification opens the app
  dedupe_key  text NOT NULL,
  status      text NOT NULL DEFAULT 'queued'
              CHECK (status IN ('queued', 'sent', 'failed')),
  attempts    int NOT NULL DEFAULT 0,
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  CONSTRAINT uq_push_notification_dedupe UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_push_notifications_queue
  ON public.push_notifications (status, created_at);
CREATE INDEX IF NOT EXISTS idx_push_notifications_user
  ON public.push_notifications (user_id, created_at DESC);

ALTER TABLE public.push_notifications ENABLE ROW LEVEL SECURITY;
-- The app only reads its own queued rows; inserts/updates go through the
-- Edge Function (service-role key), never from the client.
DROP POLICY IF EXISTS own_push_notifications_select ON public.push_notifications;
CREATE POLICY own_push_notifications_select ON public.push_notifications
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

GRANT SELECT ON public.push_notifications TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.push_notifications_id_seq TO authenticated;

-- ---------------------------------------------------------------------------
-- 3) Timezone on user_settings (server needs the user's local time)
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS timezone text;

-- ---------------------------------------------------------------------------
-- 4) updated_at on user_follows (approval moment for follow requests)
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_follows
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;
-- Backfill with created_at (not now()): old follows must NOT look newly
-- approved to the first push run after this migration.
UPDATE public.user_follows
  SET updated_at = created_at
  WHERE updated_at IS NULL;
ALTER TABLE public.user_follows
  ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.user_follows
  ALTER COLUMN updated_at SET DEFAULT now();

DROP TRIGGER IF EXISTS trg_user_follows_updated_at ON public.user_follows;
CREATE TRIGGER trg_user_follows_updated_at
  BEFORE UPDATE ON public.user_follows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
