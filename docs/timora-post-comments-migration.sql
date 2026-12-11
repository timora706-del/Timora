-- Timora — Post comments (2026-12-11)
-- New table public.post_comments: one row per comment on a user_posts post.
-- Comments are visible / addable exactly where the post is visible
-- (same rule as likes); a comment can be deleted by its author or by the
-- post's author. Run in the Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.post_comments (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id    bigint NOT NULL REFERENCES public.user_posts(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  text       text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_post_comments_post_created
  ON public.post_comments (post_id, created_at);

ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;

-- SELECT: anyone who can see the post can see its comments.
DROP POLICY IF EXISTS post_comments_select ON public.post_comments;
CREATE POLICY post_comments_select ON public.post_comments FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.user_posts p WHERE p.id = post_comments.post_id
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

-- INSERT: only my own comments, on a post I can see.
DROP POLICY IF EXISTS post_comments_insert ON public.post_comments;
CREATE POLICY post_comments_insert ON public.post_comments FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.user_posts p WHERE p.id = post_comments.post_id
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

-- DELETE: my own comment, or any comment on a post I authored.
DROP POLICY IF EXISTS post_comments_delete ON public.post_comments;
CREATE POLICY post_comments_delete ON public.post_comments FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.user_posts p
               WHERE p.id = post_comments.post_id AND p.author_id = auth.uid())
  );
-- No UPDATE policy: comments are never edited, only deleted.

GRANT SELECT, INSERT, DELETE ON public.post_comments TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.post_comments_id_seq TO authenticated;
