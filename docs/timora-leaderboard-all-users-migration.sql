-- Leaderboard for every real Timora user — 2026-12-11.
-- The owner asked that everyone in the app compete on the leaderboard,
-- not only manually added competitors. Points use the confirmed formula
-- (task done 10, focus session 15, lesson done 10, hobby done 5;
-- 8 levels, one per 100 points). Weekly points cover the current week
-- (Monday–Sunday), same proxies as the client's getOwnerPoints.
--
-- SECURITY DEFINER so the function can read every user's activity rows;
-- it returns only safe public columns (display name, username, avatar
-- path, creator mark, points) — no private data. Same pattern as the
-- search_profiles / is_group_member helpers. RLS on the activity tables
-- still blocks direct reads; only this function exposes the totals.

create or replace function public.get_leaderboard()
returns table (
  user_id uuid,
  display_name text,
  username text,
  avatar_path text,
  is_creator boolean,
  points integer,
  weekly_points integer,
  level integer
)
language sql
security definer
set search_path = public
as $$
  with week as (
    select date_trunc('week', current_date)::date as start
  ),
  counts as (
    select
      p.id as user_id,
      coalesce((select count(*) from public.tasks t where t.user_id = p.id and t.done), 0) as tasks_done,
      coalesce((select count(*) from public.focus_sessions f where f.user_id = p.id), 0) as focus_sessions,
      coalesce((select count(*) from public.lessons l where l.user_id = p.id and l.status = 'termine'), 0) as lessons_done,
      coalesce((select count(*) from public.habit_logs h where h.user_id = p.id and h.done), 0) as hobbies_done,
      coalesce((select count(*) from public.tasks t, week w where t.user_id = p.id and t.done and t.date::date >= w.start), 0) as tasks_week,
      coalesce((select count(*) from public.focus_sessions f, week w where f.user_id = p.id and f.session_date::date >= w.start), 0) as focus_week,
      coalesce((select count(*) from public.habit_logs h, week w where h.user_id = p.id and h.done and h.date::date >= w.start), 0) as hobbies_week,
      coalesce((select count(*) from public.lessons l, week w where l.user_id = p.id and l.status = 'termine' and l.updated_at::date >= w.start), 0) as lessons_week
    from public.profiles p
  )
  select
    c.user_id,
    p.display_name,
    p.username,
    p.avatar_path,
    p.is_creator,
    (c.tasks_done * 10 + c.focus_sessions * 15 + c.lessons_done * 10 + c.hobbies_done * 5)::integer as points,
    (c.tasks_week * 10 + c.focus_week * 15 + c.lessons_week * 10 + c.hobbies_week * 5)::integer as weekly_points,
    least(8, floor((c.tasks_done * 10 + c.focus_sessions * 15 + c.lessons_done * 10 + c.hobbies_done * 5) / 100) + 1)::integer as level
  from counts c
  join public.profiles p on p.id = c.user_id
  order by points desc, p.display_name asc;
$$;

revoke all on function public.get_leaderboard() from public;
grant execute on function public.get_leaderboard() to authenticated;
