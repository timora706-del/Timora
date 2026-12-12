-- Account verification requests — 2026-12-12.
-- The owner asked to add: if someone wants to verify their account,
-- they can send a request. Approved users get the gold check only;
-- the Creator & Founder / Professional pills stay creator-only
-- (is_creator), so verification is a separate is_verified flag.
-- Only the creator account can list and review requests.

-- 1) the verified flag (separate from is_creator)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_verified boolean NOT NULL DEFAULT false;

-- 2) requests table: one pending request per user at a time
CREATE TABLE IF NOT EXISTS public.verification_requests (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message     text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS verification_requests_one_pending
  ON public.verification_requests (user_id) WHERE status = 'pending';

ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS verification_requests_select_own ON public.verification_requests;
CREATE POLICY verification_requests_select_own ON public.verification_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS verification_requests_insert_own ON public.verification_requests;
CREATE POLICY verification_requests_insert_own ON public.verification_requests
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT ON public.verification_requests TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.verification_requests_id_seq TO authenticated;

-- 3) creator-only review functions (SECURITY DEFINER, checked inside)
CREATE OR REPLACE FUNCTION public.list_verification_requests()
RETURNS TABLE (id bigint, user_id uuid, display_name text, username text,
               avatar_path text, message text, status text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_creator) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  RETURN QUERY
    SELECT r.id, r.user_id, p.display_name, p.username, p.avatar_path,
           r.message, r.status, r.created_at
    FROM public.verification_requests r
    JOIN public.profiles p ON p.id = r.user_id
    ORDER BY (r.status = 'pending') DESC, r.created_at DESC;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.list_verification_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_verification_requests() TO authenticated;

CREATE OR REPLACE FUNCTION public.review_verification_request(request_id bigint, approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_creator) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  UPDATE public.verification_requests
     SET status = CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
         reviewed_at = now()
   WHERE id = request_id AND status = 'pending'
   RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'request not found or already reviewed';
  END IF;
  IF approve THEN
    UPDATE public.profiles SET is_verified = true WHERE id = v_user;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.review_verification_request(bigint, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_verification_request(bigint, boolean) TO authenticated;

-- 4) public profile / search / leaderboard functions now also return
--    is_verified so the gold check shows everywhere. Return types
--    change, so drop first (error 42P13 otherwise).
DROP FUNCTION IF EXISTS public.search_profiles(text);
CREATE OR REPLACE FUNCTION public.search_profiles(q text)
RETURNS TABLE (id uuid, display_name text, username text, avatar_path text, is_creator boolean, is_verified boolean, visibility text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.display_name, p.username, p.avatar_path, p.is_creator, p.is_verified, p.visibility
  FROM public.profiles p
  WHERE p.username IS NOT NULL
    AND char_length(trim(q)) >= 2
    AND (p.username ILIKE '%' || trim(q) || '%' OR p.display_name ILIKE '%' || trim(q) || '%')
  ORDER BY p.username
  LIMIT 20;
$$;
REVOKE EXECUTE ON FUNCTION public.search_profiles(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_profiles(text) TO authenticated;

DROP FUNCTION IF EXISTS public.get_public_profile(uuid);
DROP FUNCTION IF EXISTS public.get_public_profiles(uuid[]);

CREATE OR REPLACE FUNCTION public.get_public_profile(p_user_id uuid)
RETURNS TABLE (id uuid, display_name text, username text, avatar_path text, is_creator boolean, is_verified boolean, visibility text, bio text, gender text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.display_name, p.username, p.avatar_path, p.is_creator, p.is_verified, p.visibility, p.bio, p.gender
  FROM public.profiles p
  WHERE p.id = p_user_id AND p.username IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.get_public_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_profile(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_profiles(p_user_ids uuid[])
RETURNS TABLE (id uuid, display_name text, username text, avatar_path text, is_creator boolean, is_verified boolean, visibility text, bio text, gender text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.display_name, p.username, p.avatar_path, p.is_creator, p.is_verified, p.visibility, p.bio, p.gender
  FROM public.profiles p
  WHERE p.id = ANY (p_user_ids) AND p.username IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.get_public_profiles(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_profiles(uuid[]) TO authenticated;

DROP FUNCTION IF EXISTS public.get_leaderboard();
CREATE OR REPLACE FUNCTION public.get_leaderboard()
RETURNS TABLE (
  user_id uuid,
  display_name text,
  username text,
  avatar_path text,
  is_creator boolean,
  is_verified boolean,
  points integer,
  weekly_points integer,
  level integer
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH week AS (
    SELECT date_trunc('week', current_date)::date AS start
  ),
  counts AS (
    SELECT
      p.id AS user_id,
      coalesce((SELECT count(*) FROM public.tasks t WHERE t.user_id = p.id AND t.done), 0) AS tasks_done,
      coalesce((SELECT count(*) FROM public.focus_sessions f WHERE f.user_id = p.id), 0) AS focus_sessions,
      coalesce((SELECT count(*) FROM public.lessons l WHERE l.user_id = p.id AND l.status = 'termine'), 0) AS lessons_done,
      coalesce((SELECT count(*) FROM public.habit_logs h WHERE h.user_id = p.id AND h.done), 0) AS hobbies_done,
      coalesce((SELECT count(*) FROM public.tasks t, week w WHERE t.user_id = p.id AND t.done AND t.date::date >= w.start), 0) AS tasks_week,
      coalesce((SELECT count(*) FROM public.focus_sessions f, week w WHERE f.user_id = p.id AND f.session_date::date >= w.start), 0) AS focus_week,
      coalesce((SELECT count(*) FROM public.habit_logs h, week w WHERE h.user_id = p.id AND h.done AND h.date::date >= w.start), 0) AS hobbies_week,
      coalesce((SELECT count(*) FROM public.lessons l, week w WHERE l.user_id = p.id AND l.status = 'termine' AND l.updated_at::date >= w.start), 0) AS lessons_week
    FROM public.profiles p
  )
  SELECT
    c.user_id,
    p.display_name,
    p.username,
    p.avatar_path,
    p.is_creator,
    p.is_verified,
    (c.tasks_done * 10 + c.focus_sessions * 15 + c.lessons_done * 10 + c.hobbies_done * 5)::integer AS points,
    (c.tasks_week * 10 + c.focus_week * 15 + c.lessons_week * 10 + c.hobbies_week * 5)::integer AS weekly_points,
    least(8, floor((c.tasks_done * 10 + c.focus_sessions * 15 + c.lessons_done * 10 + c.hobbies_done * 5) / 100) + 1)::integer AS level
  FROM counts c
  JOIN public.profiles p ON p.id = c.user_id
  ORDER BY points DESC, p.display_name ASC;
$$;
REVOKE ALL ON FUNCTION public.get_leaderboard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_leaderboard() TO authenticated;
