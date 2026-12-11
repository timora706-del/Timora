-- Bio + gender on the profile — 2026-12-11.
-- The bio column already exists on profiles (shown on profile pages);
-- gender is new, editable in Settings → My account. It is NOT added to
-- search_profiles / get_public_profiles, so it stays private to the
-- owner and only shows on their own account screen.

alter table public.profiles
  add column if not exists gender text
  check (gender is null or gender in ('female', 'male', 'other', 'prefer_not_to_say'));
