import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Supabase connection is configured only through build-time env vars.
// The publishable (anon) key is client-safe; it is NOT a secret.
// The service-role key must never appear here or anywhere in this repo.
// A malformed URL must NOT crash the app: createClient throws on a bad URL,
// which would blank the whole page, so validate first and treat a bad value
// as "not configured" (the app then shows the not-connected banner instead).
const rawUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const url =
  rawUrl && /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : undefined

export const supabaseConfigured = Boolean(url && anonKey)

// The publishable (anon) key is client-safe and is also needed as the
// `apikey` header for Edge Function calls.
export const supabaseAnonKey = anonKey ?? null

/**
 * Supabase client, or null when env vars are missing (local scaffold state).
 * Auth uses email + 6-digit OTP codes, never email links, so
 * detectSessionInUrl stays off. The session persists in localStorage
 * under the same key the Muse app used, so a stable origin keeps the
 * user signed in.
 */
export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url as string, anonKey as string, {
      auth: {
        storageKey: 'timora-supabase-session',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null

export const AI_FUNCTION_URL = url
  ? `${url.replace(/\/$/, '')}/functions/v1/timora-ai`
  : null

export const PUSH_FUNCTION_URL = url
  ? `${url.replace(/\/$/, '')}/functions/v1/timora-push`
  : null
