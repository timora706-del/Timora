import { AI_FUNCTION_URL, supabase, supabaseAnonKey } from './supabase'

// Client for the Timora AI Edge Function (`timora-ai`).
// Contract (see /tmp/timora-spec.md §5): POST { action, language, payload },
// headers apikey + Authorization Bearer <user JWT>. Response
// { ok:true, result } or { ok:false, error }. No Gemini key in the client.

export type AiAction = 'generateRoutine' | 'askStudyAi' | 'chatWithAi'
export type AiLanguage = 'en' | 'fr' | 'ar'

const DEFAULT_TIMEOUT_MS = 40000
export const CHAT_TIMEOUT_MS = 35000 // client hard deadline for AI Chat

export async function callTimoraAi<T>(
  action: AiAction,
  language: AiLanguage,
  payload: Record<string, unknown>,
  opts?: { timeoutMs?: number },
): Promise<T> {
  if (!AI_FUNCTION_URL || !supabase) {
    throw new Error('Timora AI is not configured.')
  }
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) {
    throw new Error('Not signed in.')
  }
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const res = await fetch(AI_FUNCTION_URL, {
    method: 'POST',
    headers: {
      apikey: supabaseAnonKey as string,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, language, payload }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const json = (await res.json()) as { ok: boolean; result?: T; error?: string }
  if (!json.ok) {
    throw new Error(json.error ?? 'AI request failed.')
  }
  return json.result as T
}
