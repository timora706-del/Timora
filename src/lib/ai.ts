import { AI_FUNCTION_URL, supabase, supabaseAnonKey } from './supabase'

// Client for the Timora AI Edge Function (`timora-ai`).
// Contract (see /tmp/timora-spec.md §5): POST { action, language, payload },
// headers apikey + Authorization Bearer <user JWT>. Response
// { ok:true, result } or { ok:false, error }. No Gemini key in the client.

export type AiAction = 'generateRoutine' | 'askStudyAi' | 'chatWithAi'
export type AiLanguage = 'en' | 'fr' | 'ar'

const DEFAULT_TIMEOUT_MS = 40000
export const CHAT_TIMEOUT_MS = 35000 // client hard deadline for AI Chat

/** Marker prefixed to stored fallback (own-data) assistant messages so the
 * "from your data" label survives a reload. Stripped before rendering. */
export const FALLBACK_PREFIX = '⟦fallback⟧'

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/

// Latin-script Darija words (distinctive; "3/7/9" spellings included).
// Checked before French so Darija written in Latin letters gets a Fusha
// reply, per the spec. Words are matched whole (space-padded).
const DARIJA_WORDS = [
  'chno', 'kifach', 'kifash', 'kif', 'ach', 'bghit', 'bghiti', 'dyal', 'dial',
  '3la', '3lach', '3afak', '3ndi', '3andek', '3andha', '3andou', '3lik', '3likoum',
  '7it', '7aja', 'wach', 'm3a', 'm3ak', 'm3alem', 'm3lich', 'ma3lich', 'b7al',
  'daba', 'kayn', 'kayna', 'ch7al', 'chhal', 'rani', 'nta', 'nti',
  'hadi', 'mzyan', 'mzyana', 'safi', 'wakha', 'zid', 'ghadi',
  'bzaf', 'chwiya', 'lyoum', 'gheda', 'bar7', 'achno', 'chkon',
  '9ol', '9oli', '5dam', 'khdam', 'liya', 'darti', '9raya',
  's7i7', 'walou', 'finahowa', 'malek', 'labas', 'kidayr',
  'salam', 'salamo', 'ahla', 'ahlan', 'marhba', 'marhaba',
  'shukran', 'choukran', 'chokran', 'hamdoullah', 'hamdullah',
  'inchallah', 'inshallah', 'yak', 'rah', 'ghir', 'hta', 'koulchi',
  'sava', 'cv', 'saha', 'zwin', 'zwina',
]

// French words (distinctive; matched whole). Accented characters alone
// already count as French below. Words that are also common English words
// (ai, as, plus, son, ton, est, ma) are deliberately NOT in this list.
const FRENCH_WORDS = [
  'bonjour', 'merci', 'comment', 'pourquoi', 'aujourd', 'peux', 'pouvez',
  'voudrais', 'voudriez', 'je', 'tu', 'il', 'elle', 'nous', 'vous',
  'suis', 'es', 'sommes', 'avez', 'ont', 'avons',
  'mes', 'tes', 'sa', 'ses',
  'notre', 'votre', 'leur', 'tres', 'aussi', 'avec', 'pour',
  'dans', 'chez', 'quand', 'qui', 'quoi', 'quel', 'quelle', 'quels',
  'quelles', 'faire', 'aller', 'venir', 'voir', 'savoir', 'devoir',
  'pouvoir', 'vouloir', 'temps', 'jour', 'semaine', 'matin', 'soir',
  'travail', 'ecole', 'cours', 'lecon', 'exercice', 'reviser', 'revision',
  'examen', 'aide', 'apprendre', 'comprendre', 'expliquer', 'donner',
  'prendre', 'mettre', 'passer', 'rester', 'penser', 'aimer', 'bon',
  'bien', 'mal', 'oui', 'peut', 'veut', 'dois', 'faut', 'aider',
  'planifier', 'organiser', 'fatigue',
]

/**
 * Detect the language of one message (en/fr/ar). Darija — in Arabic
 * letters or Latin letters — maps to 'ar' (the server answers in Fusha).
 * Short or ambiguous text falls back to the app language.
 */
export function detectLanguage(text: string, fallback: AiLanguage): AiLanguage {
  const trimmed = text.trim()
  if (!trimmed) return fallback
  if (ARABIC_SCRIPT.test(trimmed)) return 'ar'
  const padded = ` ${trimmed.toLowerCase().replace(/[’']/g, "'")} `
  const hasWord = (words: string[]): boolean =>
    words.some((w) => padded.includes(` ${w} `))
  if (hasWord(DARIJA_WORDS)) return 'ar'
  if (/[àâäéèêëîïôöùûüç]/.test(trimmed.toLowerCase())) return 'fr'
  if (hasWord(FRENCH_WORDS)) return 'fr'
  return fallback
}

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
