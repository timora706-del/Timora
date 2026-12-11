-- Timora — fix infinite RLS recursion on the group tables (2026-12-11).
-- Run once in the Supabase SQL Editor (project ctufoyacyszshmhtnrzu).
-- Idempotent: safe to run again.
--
-- ROOT CAUSE: the group policies read each other in a circle —
-- user_groups_select reads user_group_members, whose own select policy
-- reads user_groups (and itself, via the m2 subquery), and
-- group_messages policies read user_group_members too. PostgreSQL raises
-- "infinite recursion detected in policy" for ANY authenticated query on
-- these tables, so the app's Messages and Groups screens could never load.
--
-- FIX: SECURITY DEFINER helpers that check membership / ownership with RLS
-- bypassed. Policies call the helpers instead of querying the tables
-- directly, so no policy ever re-enters another policy.

CREATE OR REPLACE FUNCTION public.is_group_member(p_group_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_group_members m
    WHERE m.group_id = p_group_id AND m.user_id = auth.uid()
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_group_member(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_group_member(bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_group_owner(p_group_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_groups g
    WHERE g.id = p_group_id AND g.owner_id = auth.uid()
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_group_owner(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_group_owner(bigint) TO authenticated;

-- user_groups: owner, or a member (via helper — no direct table read).
DROP POLICY IF EXISTS user_groups_select ON public.user_groups;
CREATE POLICY user_groups_select ON public.user_groups FOR SELECT TO authenticated
  USING (
    auth.uid() = owner_id
    OR public.is_group_member(user_groups.id)
  );

-- user_group_members: own rows, or the group's owner (via helper).
DROP POLICY IF EXISTS user_group_members_select ON public.user_group_members;
CREATE POLICY user_group_members_select ON public.user_group_members FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_group_owner(user_group_members.group_id)
  );
DROP POLICY IF EXISTS user_group_members_insert ON public.user_group_members;
CREATE POLICY user_group_members_insert ON public.user_group_members FOR INSERT TO authenticated
  WITH CHECK (public.is_group_owner(user_group_members.group_id));
DROP POLICY IF EXISTS user_group_members_delete ON public.user_group_members;
CREATE POLICY user_group_members_delete ON public.user_group_members FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_group_owner(user_group_members.group_id)
  );

-- group_messages: members only (via helper).
DROP POLICY IF EXISTS group_messages_select ON public.group_messages;
CREATE POLICY group_messages_select ON public.group_messages FOR SELECT TO authenticated
  USING (public.is_group_member(group_messages.group_id));
DROP POLICY IF EXISTS group_messages_insert ON public.group_messages;
CREATE POLICY group_messages_insert ON public.group_messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND public.is_group_member(group_messages.group_id)
  );
