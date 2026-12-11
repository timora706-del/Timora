-- Show gender on profile pages — 2026-12-11.
-- The owner asked for gender to be visible, so the safe public profile
-- functions now return it too (same columns as before, plus gender).
-- search_profiles is untouched: search rows show no bio, so no gender
-- there either. Email and phone stay hidden as before.
-- NOTE: CREATE OR REPLACE cannot change a function's return type
-- (error 42P13), so drop the old functions first.

DROP FUNCTION IF EXISTS public.get_public_profile(uuid);
DROP FUNCTION IF EXISTS public.get_public_profiles(uuid[]);

CREATE OR REPLACE FUNCTION public.get_public_profile(p_user_id uuid)
RETURNS TABLE (id uuid, display_name text, username text, avatar_path text, is_creator boolean, visibility text, bio text, gender text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.display_name, p.username, p.avatar_path, p.is_creator, p.visibility, p.bio, p.gender
  FROM public.profiles p
  WHERE p.id = p_user_id AND p.username IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.get_public_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_profile(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_profiles(p_user_ids uuid[])
RETURNS TABLE (id uuid, display_name text, username text, avatar_path text, is_creator boolean, visibility text, bio text, gender text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.display_name, p.username, p.avatar_path, p.is_creator, p.visibility, p.bio, p.gender
  FROM public.profiles p
  WHERE p.id = ANY (p_user_ids) AND p.username IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.get_public_profiles(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_profiles(uuid[]) TO authenticated;
