-- Timora Social phase — cross-user tables + RLS (2026-12-11)
-- Run once in the Supabase SQL Editor (Timora project).
-- The owner applies this file; the app never applies SQL itself.
--
-- DESIGN (why new tables instead of reusing the base schema):
-- The 22-table base schema is per-user RLS only (auth.uid() = user_id), so
-- real users cannot read each other's posts, DMs or groups through it.
-- The base tables (social_people, posts, conversations, social_messages,
-- social_groups) stay untouched for the manual-people model; the real-user
-- Social layer lives in the new tables below, with RLS written for
-- cross-user access from the start:
--   * a post is readable by its author, by the wall owner, by anyone when
--     the author is public, or by an accepted follower of the author;
--   * a DM thread is readable only by its two participants;
--   * a group is readable only by its owner and members.
-- Profiles are still readable only by their owner through RLS, so the two
-- SECURITY DEFINER functions below are the only way the app learns another
-- user's display name / @username / creator mark — they return safe
-- columns only (never email or phone).
-- Chat photos: the `chat-photos` bucket stays private with owner-only
-- writes. The app shows a photo to the other participant through a signed
-- URL created by the owner (createSignedUrl); no storage policy change is
-- needed for that, and none is made here.
-- No service-role key is involved anywhere in this file.

-- ---------------------------------------------------------------------------
-- 1) Real-user posts + likes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_posts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wall_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  text         text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_posts_author_created
  ON public.user_posts (author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_posts_wall_created
  ON public.user_posts (wall_user_id, created_at DESC);
DROP TRIGGER IF EXISTS trg_user_posts_updated_at ON public.user_posts;
CREATE TRIGGER trg_user_posts_updated_at
  BEFORE UPDATE ON public.user_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- A post is visible to: its author, the wall owner, anyone when the author
-- is public, or an accepted follower of the author.
ALTER TABLE public.user_posts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_posts_select ON public.user_posts;
CREATE POLICY user_posts_select ON public.user_posts FOR SELECT TO authenticated
  USING (
    auth.uid() = author_id
    OR auth.uid() = wall_user_id
    OR EXISTS (SELECT 1 FROM public.profiles p
               WHERE p.id = user_posts.author_id AND p.visibility = 'public')
    OR EXISTS (SELECT 1 FROM public.user_follows f
               WHERE f.follower_id = auth.uid()
                 AND f.following_id = user_posts.author_id
                 AND f.status = 'accepted')
  );
DROP POLICY IF EXISTS user_posts_insert ON public.user_posts;
CREATE POLICY user_posts_insert ON public.user_posts FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = author_id
    AND (
      wall_user_id IS NULL
      OR wall_user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.profiles p
                 WHERE p.id = wall_user_id AND p.visibility = 'public')
      OR EXISTS (SELECT 1 FROM public.user_follows f
                 WHERE f.follower_id = auth.uid()
                   AND f.following_id = wall_user_id
                   AND f.status = 'accepted')
    )
  );
DROP POLICY IF EXISTS user_posts_delete ON public.user_posts;
CREATE POLICY user_posts_delete ON public.user_posts FOR DELETE TO authenticated
  USING (auth.uid() = author_id);
-- No UPDATE policy: posts are never edited, only deleted.

CREATE TABLE IF NOT EXISTS public.user_post_likes (
  post_id    bigint NOT NULL REFERENCES public.user_posts(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_post_likes_post
  ON public.user_post_likes (post_id);
-- Likes are visible / addable exactly where the post is visible.
ALTER TABLE public.user_post_likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_post_likes_select ON public.user_post_likes;
CREATE POLICY user_post_likes_select ON public.user_post_likes FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.user_posts p WHERE p.id = user_post_likes.post_id
      AND (
        auth.uid() = p.author_id
        OR auth.uid() = p.wall_user_id
        OR EXISTS (SELECT 1 FROM public.profiles pr
                   WHERE pr.id = p.author_id AND pr.visibility = 'public')
        OR EXISTS (SELECT 1 FROM public.user_follows f
                   WHERE f.follower_id = auth.uid()
                     AND f.following_id = p.author_id
                     AND f.status = 'accepted')
      ))
  );
DROP POLICY IF EXISTS user_post_likes_insert ON public.user_post_likes;
CREATE POLICY user_post_likes_insert ON public.user_post_likes FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.user_posts p WHERE p.id = user_post_likes.post_id
      AND (
        auth.uid() = p.author_id
        OR auth.uid() = p.wall_user_id
        OR EXISTS (SELECT 1 FROM public.profiles pr
                   WHERE pr.id = p.author_id AND pr.visibility = 'public')
        OR EXISTS (SELECT 1 FROM public.user_follows f
                   WHERE f.follower_id = auth.uid()
                     AND f.following_id = p.author_id
                     AND f.status = 'accepted')
      ))
  );
DROP POLICY IF EXISTS user_post_likes_delete ON public.user_post_likes;
CREATE POLICY user_post_likes_delete ON public.user_post_likes FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 2) Direct messages between real users
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dm_threads (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_a     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_b     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dm_no_self CHECK (user_a <> user_b),
  CONSTRAINT dm_canonical_order CHECK (user_a < user_b),
  CONSTRAINT dm_unique_pair UNIQUE (user_a, user_b)
);
CREATE INDEX IF NOT EXISTS idx_dm_threads_user_a ON public.dm_threads (user_a);
CREATE INDEX IF NOT EXISTS idx_dm_threads_user_b ON public.dm_threads (user_b);
ALTER TABLE public.dm_threads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dm_threads_select ON public.dm_threads;
CREATE POLICY dm_threads_select ON public.dm_threads FOR SELECT TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);
DROP POLICY IF EXISTS dm_threads_insert ON public.dm_threads;
CREATE POLICY dm_threads_insert ON public.dm_threads FOR INSERT TO authenticated
  WITH CHECK (
    (auth.uid() = user_a OR auth.uid() = user_b)
    AND user_a <> user_b AND user_a < user_b
  );
-- No UPDATE/DELETE policy: threads are never edited or deleted in this phase.

CREATE TABLE IF NOT EXISTS public.dm_messages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id   bigint NOT NULL REFERENCES public.dm_threads(id) ON DELETE CASCADE,
  sender_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'photo', 'sticker')),
  text        text,
  photo_path  text,
  sticker     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dm_messages_thread_created
  ON public.dm_messages (thread_id, created_at);
ALTER TABLE public.dm_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dm_messages_select ON public.dm_messages;
CREATE POLICY dm_messages_select ON public.dm_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.dm_threads t
                 WHERE t.id = dm_messages.thread_id
                   AND (auth.uid() = t.user_a OR auth.uid() = t.user_b)));
DROP POLICY IF EXISTS dm_messages_insert ON public.dm_messages;
CREATE POLICY dm_messages_insert ON public.dm_messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (SELECT 1 FROM public.dm_threads t
                WHERE t.id = dm_messages.thread_id
                  AND (auth.uid() = t.user_a OR auth.uid() = t.user_b))
  );
DROP POLICY IF EXISTS dm_messages_delete ON public.dm_messages;
CREATE POLICY dm_messages_delete ON public.dm_messages FOR DELETE TO authenticated
  USING (auth.uid() = sender_id);

-- ---------------------------------------------------------------------------
-- 3) Groups of real users + group chat
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_groups (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  emoji       text,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_groups_owner ON public.user_groups (owner_id);
DROP TRIGGER IF EXISTS trg_user_groups_updated_at ON public.user_groups;
CREATE TRIGGER trg_user_groups_updated_at
  BEFORE UPDATE ON public.user_groups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
-- NOTE: the members table must exist BEFORE the user_groups policies
-- below, because user_groups_select reads it; PostgreSQL validates a
-- policy's expression when the policy is created.
CREATE TABLE IF NOT EXISTS public.user_group_members (
  group_id bigint NOT NULL REFERENCES public.user_groups(id) ON DELETE CASCADE,
  user_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_group_members_user
  ON public.user_group_members (user_id);
ALTER TABLE public.user_groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_groups_select ON public.user_groups;
CREATE POLICY user_groups_select ON public.user_groups FOR SELECT TO authenticated
  USING (
    auth.uid() = owner_id
    OR EXISTS (SELECT 1 FROM public.user_group_members m
               WHERE m.group_id = user_groups.id AND m.user_id = auth.uid())
  );
DROP POLICY IF EXISTS user_groups_insert ON public.user_groups;
CREATE POLICY user_groups_insert ON public.user_groups FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = owner_id);
DROP POLICY IF EXISTS user_groups_update ON public.user_groups;
CREATE POLICY user_groups_update ON public.user_groups FOR UPDATE TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
DROP POLICY IF EXISTS user_groups_delete ON public.user_groups;
CREATE POLICY user_groups_delete ON public.user_groups FOR DELETE TO authenticated
  USING (auth.uid() = owner_id);

ALTER TABLE public.user_group_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_group_members_select ON public.user_group_members;
CREATE POLICY user_group_members_select ON public.user_group_members FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.user_groups g
            WHERE g.id = user_group_members.group_id
              AND (auth.uid() = g.owner_id
                   OR EXISTS (SELECT 1 FROM public.user_group_members m2
                              WHERE m2.group_id = g.id AND m2.user_id = auth.uid())))
  );
DROP POLICY IF EXISTS user_group_members_insert ON public.user_group_members;
CREATE POLICY user_group_members_insert ON public.user_group_members FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.user_groups g
            WHERE g.id = user_group_members.group_id AND auth.uid() = g.owner_id)
  );
DROP POLICY IF EXISTS user_group_members_delete ON public.user_group_members;
CREATE POLICY user_group_members_delete ON public.user_group_members FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.user_groups g
               WHERE g.id = user_group_members.group_id AND auth.uid() = g.owner_id)
  );

CREATE TABLE IF NOT EXISTS public.group_messages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id    bigint NOT NULL REFERENCES public.user_groups(id) ON DELETE CASCADE,
  sender_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'photo', 'sticker')),
  text        text,
  photo_path  text,
  sticker     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_group_messages_group_created
  ON public.group_messages (group_id, created_at);
ALTER TABLE public.group_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS group_messages_select ON public.group_messages;
CREATE POLICY group_messages_select ON public.group_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_group_members m
                 WHERE m.group_id = group_messages.group_id
                   AND m.user_id = auth.uid()));
DROP POLICY IF EXISTS group_messages_insert ON public.group_messages;
CREATE POLICY group_messages_insert ON public.group_messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (SELECT 1 FROM public.user_group_members m
                WHERE m.group_id = group_messages.group_id
                  AND m.user_id = auth.uid())
  );
DROP POLICY IF EXISTS group_messages_delete ON public.group_messages;
CREATE POLICY group_messages_delete ON public.group_messages FOR DELETE TO authenticated
  USING (auth.uid() = sender_id);

-- ---------------------------------------------------------------------------
-- 4) Safe public profile lookup (the only way to read another user's
--    display name / @username / creator mark — never email or phone)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_profile(p_user_id uuid)
RETURNS TABLE (id uuid, display_name text, username text, avatar_path text, is_creator boolean, visibility text, bio text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.display_name, p.username, p.avatar_path, p.is_creator, p.visibility, p.bio
  FROM public.profiles p
  WHERE p.id = p_user_id AND p.username IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.get_public_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_profile(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_profiles(p_user_ids uuid[])
RETURNS TABLE (id uuid, display_name text, username text, avatar_path text, is_creator boolean, visibility text, bio text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.display_name, p.username, p.avatar_path, p.is_creator, p.visibility, p.bio
  FROM public.profiles p
  WHERE p.id = ANY (p_user_ids) AND p.username IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.get_public_profiles(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_profiles(uuid[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5) Grants (SQL-Editor-created tables need explicit grants for the app roles)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, DELETE ON public.user_posts TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_post_likes TO authenticated;
GRANT SELECT, INSERT ON public.dm_threads TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.dm_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_groups TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_group_members TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.group_messages TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.user_posts_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.dm_threads_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.dm_messages_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.user_groups_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.group_messages_id_seq TO authenticated;
