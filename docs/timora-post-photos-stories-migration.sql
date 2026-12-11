-- Timora — post photos + stories (2026-12-11).
-- Run once in the Supabase SQL Editor (project ctufoyacyszshmhtnrzu).
-- Idempotent: safe to run again.

-- 1) Photos on posts -------------------------------------------------------
ALTER TABLE public.user_posts
  ADD COLUMN IF NOT EXISTS photo_path text;

-- A photo-only post has empty text: relax the text length check.
ALTER TABLE public.user_posts DROP CONSTRAINT IF EXISTS user_posts_text_check;
ALTER TABLE public.user_posts
  ADD CONSTRAINT user_posts_text_check CHECK (char_length(text) BETWEEN 0 AND 500);

-- 2) Stories (shown for 24h; the client filters by created_at) ------------
CREATE TABLE IF NOT EXISTS public.user_stories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  photo_path text NOT NULL,
  caption    text CHECK (caption IS NULL OR char_length(caption) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_stories_user_created
  ON public.user_stories (user_id, created_at DESC);

-- A story is visible exactly where the author's posts are visible:
-- to the author, or anyone when the author is public, or an accepted
-- follower of the author.
ALTER TABLE public.user_stories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_stories_select ON public.user_stories;
CREATE POLICY user_stories_select ON public.user_stories FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.profiles p
               WHERE p.id = user_stories.user_id AND p.visibility = 'public')
    OR EXISTS (SELECT 1 FROM public.user_follows f
               WHERE f.follower_id = auth.uid()
                 AND f.following_id = user_stories.user_id
                 AND f.status = 'accepted')
  );
DROP POLICY IF EXISTS user_stories_insert ON public.user_stories;
CREATE POLICY user_stories_insert ON public.user_stories FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS user_stories_delete ON public.user_stories;
CREATE POLICY user_stories_delete ON public.user_stories FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
-- No UPDATE policy: stories are never edited, only deleted.

GRANT SELECT, INSERT, DELETE ON public.user_stories TO authenticated;

-- 3) Public bucket for post + story photos ----------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('post-photos', 'post-photos', true)
ON CONFLICT (id) DO NOTHING;

-- Only the owner can upload, update or delete their own photos
-- (path: post-photos/<user_id>/...). Public read comes from the bucket
-- being public, like the avatars bucket.
DROP POLICY IF EXISTS "own_post_photo_write" ON storage.objects;
CREATE POLICY "own_post_photo_write" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'post-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "own_post_photo_update" ON storage.objects;
CREATE POLICY "own_post_photo_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'post-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "own_post_photo_delete" ON storage.objects;
CREATE POLICY "own_post_photo_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'post-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text);
