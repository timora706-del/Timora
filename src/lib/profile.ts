import { supabase } from './supabase'
import type { Language } from './i18n'
import type { ThemeId } from './themes'

// Typed rows for the Supabase tables the auth phase touches.
// Full data model: /tmp/timora-spec.md §3 (schema file is law).

export type ProfileType = 'student' | 'worker'
export type Visibility = 'public' | 'private'
export type Gender = 'female' | 'male' | 'other' | 'prefer_not_to_say'

/** Localised label for a gender value, or null when not set. */
export function genderLabel(
  t: (key: string) => string,
  gender: Gender | null | undefined,
): string | null {
  if (!gender) return null
  if (gender === 'female') return t('account.genderFemale')
  if (gender === 'male') return t('account.genderMale')
  if (gender === 'other') return t('account.genderOther')
  return t('account.genderPreferNotToSay')
}

export interface Profile {
  id: string
  display_name: string
  email: string
  phone: string | null
  bio: string | null
  gender: Gender | null
  avatar_path: string | null
  profile_type: ProfileType
  visibility: Visibility
  is_creator: boolean
  /** Gold check granted through an approved verification request.
   *  Separate from is_creator (Creator/Professional pills). Never
   *  written by the client — only the review RPC sets it. */
  is_verified: boolean
  username: string | null
  privacy_accepted_at: string | null
  created_at: string
  updated_at: string
}

export interface UserSettings {
  user_id: string
  language: Language
  appearance: 'day' | 'night'
  reminders_enabled: boolean
  theme_id: ThemeId
  custom_bg: string | null
  custom_accent: string | null
  assistant_name: string | null
  /** IANA timezone (e.g. Africa/Casablanca) — the server uses it to work
   *  out when a task's local Reminder time falls. Null until the client
   *  saves it (Settings → Reminders). */
  timezone: string | null
  updated_at: string
}

// The AI companion's name, changeable by the user in Settings.
// Falls back to Timora when nothing was chosen yet.
export const DEFAULT_ASSISTANT_NAME = 'Timora'
export function assistantNameOf(
  settings: UserSettings | null | undefined,
): string {
  return settings?.assistant_name?.trim() || DEFAULT_ASSISTANT_NAME
}

export const AVATAR_BUCKET = 'avatars'
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

/** Public URL for an avatar object path (bucket `avatars` is public). */
export function avatarUrl(path: string | null | undefined): string | null {
  if (!path || !supabase) return null
  return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl
}

/** Upload a new profile photo for a user; returns the stored object path.
 *  The file gets a unique name (so the new photo never shows a cached old
 *  one); the previous avatar is removed best-effort. */
export async function uploadAvatar(userId: string, file: File): Promise<string> {
  if (!supabase) throw new Error('no client')
  if (!file.type.startsWith('image/')) throw new Error('not-image')
  if (file.size > AVATAR_MAX_BYTES) throw new Error('too-big')
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
  const path = `${userId}/avatar-${Date.now()}.${ext}`
  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, file, { upsert: false, contentType: file.type })
  if (error) throw error
  return path
}

export async function deleteAvatar(path: string): Promise<void> {
  if (!supabase) return
  await supabase.storage.from(AVATAR_BUCKET).remove([path])
}

export async function loadProfile(userId: string): Promise<Profile | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  return (data as Profile | null) ?? null
}

export async function loadSettings(userId: string): Promise<UserSettings | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('user_settings')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return (data as UserSettings | null) ?? null
}

export interface NewProfile {
  id: string
  display_name: string
  email: string
  username: string
  profile_type: ProfileType
}

/**
 * Create the profile row right after sign-up verification (id = auth.uid()).
 * The `username` column comes from the 2026-12-07 username migration; if a
 * database was built from the base schema file only (no username column),
 * the insert is retried without it so sign-up still completes.
 */
export async function createProfileRow(p: NewProfile): Promise<Profile> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const row = {
    id: p.id,
    display_name: p.display_name,
    email: p.email,
    username: p.username.toLowerCase(),
    profile_type: p.profile_type,
    visibility: 'public' as Visibility,
    privacy_accepted_at: new Date().toISOString(),
  }
  const { data, error } = await supabase.from('profiles').insert(row).select().single()
  if (!error) return data as Profile
  if (/username/i.test(error.message)) {
    const { username: _u, ...withoutUsername } = row
    const retry = await supabase.from('profiles').insert(withoutUsername).select().single()
    if (retry.error) throw retry.error
    return retry.data as Profile
  }
  throw error
}

export async function createDefaultSettings(userId: string): Promise<UserSettings> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const row = {
    user_id: userId,
    language: 'en' as Language,
    appearance: 'day' as const,
    reminders_enabled: true,
    theme_id: 'midnight-ocean' as ThemeId,
  }
  const { data, error } = await supabase
    .from('user_settings')
    .upsert(row, { onConflict: 'user_id' })
    .select()
    .single()
  if (error) throw error
  return data as UserSettings
}

export async function saveSettings(
  userId: string,
  patch: Partial<Omit<UserSettings, 'user_id' | 'updated_at'>>,
): Promise<void> {
  if (!supabase) return
  const { error } = await supabase
    .from('user_settings')
    .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' })
  if (error) throw error
}

export async function saveProfile(
  userId: string,
  // is_creator / is_verified are never client-writable: the creator flag
  // is set server-side only, verification only via the review RPC.
  patch: Partial<
    Omit<Profile, 'id' | 'created_at' | 'updated_at' | 'is_creator' | 'is_verified'>
  >,
): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId)
  if (error) throw error
}
