-- Timora native push — FCM device tokens (2026-12-12)
-- Run once in the Supabase SQL Editor (Timora project).
-- The owner applies this file; the app never applies SQL itself.
--
-- DESIGN
-- * device_tokens: one row per FCM registration token (Android app).
--   The client upserts its token after the user enables phone
--   notifications in Settings → Reminders (or on sign-in when the
--   permission was already granted). The token is UNIQUE across users:
--   if a different account signs in on the same phone, the row moves to
--   that account instead of notifying the previous one.
-- * The Edge Function timora-push reads these rows with the service-role
--   key (server-side only) and sends via FCM HTTP v1, in addition to
--   Web Push. Tokens FCM reports as unregistered/invalid are deleted
--   by the function.
-- * The Firebase service-account key is NOT stored in any table: it
--   lives only in the Edge Function secret FIREBASE_SERVICE_ACCOUNT.
--   google-services.json (in the Android project) is not secret.

-- ---------------------------------------------------------------------------
-- 1) Device tokens (one row per FCM token)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.device_tokens (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token      text NOT NULL,
  platform   text NOT NULL DEFAULT 'android',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_device_token UNIQUE (token)
);
CREATE INDEX IF NOT EXISTS idx_device_tokens_user
  ON public.device_tokens (user_id);

ALTER TABLE public.device_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_device_tokens_select ON public.device_tokens;
CREATE POLICY own_device_tokens_select ON public.device_tokens
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS own_device_tokens_insert ON public.device_tokens;
CREATE POLICY own_device_tokens_insert ON public.device_tokens
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS own_device_tokens_update ON public.device_tokens;
CREATE POLICY own_device_tokens_update ON public.device_tokens
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS own_device_tokens_delete ON public.device_tokens;
CREATE POLICY own_device_tokens_delete ON public.device_tokens
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- 2) Register/refresh this device's token for the signed-in user.
--    SECURITY DEFINER so the row can move to the new account when a
--    different user signs in on the same phone (plain upsert would be
--    blocked by RLS on the previous owner's row). It only ever writes
--    user_id = auth.uid(), never a caller-supplied user.
CREATE OR REPLACE FUNCTION public.register_device_token(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_token IS NULL OR char_length(trim(p_token)) = 0 THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  INSERT INTO public.device_tokens (user_id, token, platform, updated_at)
  VALUES (auth.uid(), trim(p_token), 'android', now())
  ON CONFLICT (token) DO UPDATE
    SET user_id = EXCLUDED.user_id,
        platform = EXCLUDED.platform,
        updated_at = now();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.register_device_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_device_token(text) TO authenticated;

-- 3) grants (SQL-Editor-created tables need explicit grants for the app roles)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.device_tokens TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.device_tokens_id_seq TO authenticated;
