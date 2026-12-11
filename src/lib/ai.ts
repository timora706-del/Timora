import { AI_FUNCTION_URL, supabase, supabaseAnonKey } from './supabase'

// Client for the Timora AI Edge Function (`timora-ai`).
// Contract (see /tmp/timora-spec.md §5): POST { action, language, payload },
// headers apikey + Authorization Bearer <user JWT>. Response
// { ok:true, result } or { ok:false, error }. No Gemini key in the client.

export type AiAction = 'generateRoutine' | 'askStudyAi' | 'chatWithAi'
export type AiLanguage = 'en' | 'fr' | 'ar' | 'darija' | 'auto'

const DEFAULT_TIMEOUT_MS = 40000
export const CHAT_TIMEOUT_MS = 35000 // client hard deadline for AI Chat

/** Marker prefixed to stored fallback (own-data) assistant messages so the
 * "from your data" label survives a reload. Stripped before rendering. */
export const FALLBACK_PREFIX = '⟦fallback⟧'

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/

// Latin-script Darija words (distinctive; "3/7/9" spellings included).
// Words are matched whole (space-padded). Short words that are also
// English or French words ('ma', 'had', 'hit') are deliberately NOT here.
const DARIJA_WORDS = [
  'chno', 'shno', 'kifach', 'kifash', 'kif', 'ach', 'ax', 'bghit', 'bghiti',
  'bghayt', 'bghayti', 'dyal', 'dial', 'dyali', 'dyalk', 'dyalou', 'dyalna',
  '3la', '3lach', '3afak', '3ndi', '3andek', '3andha', '3andou', '3lik', '3likoum',
  '7it', '7aja', 'wach', 'm3a', 'm3ak', 'm3alem', 'm3lich', 'ma3lich', 'b7al',
  'daba', 'db', 'kayn', 'kayna', 'makayn', 'ch7al', 'chhal', 'rani', 'nta', 'nti',
  'hadi', 'hna', 'hnaya', 'ntoma', 'homa', 'hadak', 'hadik', 'temma',
  'mzyan', 'mzyana', 'safi', 'wakha', 'zid', 'ghadi',
  'bzaf', 'chwiya', 'lyoum', 'gheda', 'bar7', 'achno', 'chkon', 'shkon',
  '9ol', '9oli', '5dam', 'khdam', 'liya', 'darti', '9raya',
  's7i7', 'walou', 'walo', 'hala', 'finahowa', 'malek', 'malki', 'labas', 'kidayr',
  'kidayra', 'salam', 'salamo', 'ahla', 'ahlan', 'marhba', 'marhaba',
  'shukran', 'choukran', 'chokran', 'hamdoullah', 'hamdullah',
  'inchallah', 'inshallah', 'yak', 'rah', 'ghir', 'hta', 'koulchi',
  'sava', 'cv', 'saha', 'zwin', 'zwina', 'wa', 'fin', 'ltaht', 'ltahta',
  'lfou9', 'lfouk', 'sahbi', 'sahbti', 'khoya', 'khti', 'drari', 'bnadem',
  'wesh', 'aji', 'yalah', 'yalla', 'dima', 'walakin', 'khass', 'khassni',
  'kanbghi', 'nbghi', 'nsawlak', 'nsawlek', 'mnin', 'andek',
  'fham', 'fhamni', 'tfham', 'katfham', 'kagol', 'kangol', 'katgol', 'golt', 'gol',
]

// Arabic-script Darija markers (strong, distinctive words). Plain Fusha
// text without these markers maps to 'ar'.
const DARIJA_ARABIC_MARKERS = [
  'ديال', 'بغيت', 'بغيتي', 'كاين', 'كاينة', 'شنو', 'علاش', 'دابا', 'واش',
  'فين', 'كيفاش', 'مزيان', 'مزيانة', 'صافي', 'واخا', 'شحال', 'راني',
  'هادي', 'هادا', 'نتا', 'نتي', 'ليا', 'مالك', 'كيدير', 'كيدايرة', 'منين',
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
 * Detect the language of one message. Darija — in Arabic letters or Latin
 * letters — maps to 'darija' (the server answers in Darija); plain Fusha
 * maps to 'ar'. Latin-script detection is scored (Darija words vs French
 * words, accents count for French, a word with a 3/5/7/9 in it counts for
 * Darija) because a single-word first match misses short messages like
 * "ma hala ma walo". Anything else maps to 'auto': the server (Gemini)
 * detects the language itself and answers in it, so any language works —
 * English, Chinese, Spanish and the rest. 'auto' is only reached after the
 * client has ruled out Darija and French, so the model is never asked to
 * tell Latin-script Darija apart from English.
 */
export function detectLanguage(text: string, fallback: AiLanguage): AiLanguage {
  const trimmed = text.trim()
  if (!trimmed) return fallback
  if (ARABIC_SCRIPT.test(trimmed)) {
    return DARIJA_ARABIC_MARKERS.some((m) => trimmed.includes(m))
      ? 'darija'
      : 'ar'
  }
  const lower = trimmed.toLowerCase()
  const padded = ` ${lower.replace(/[’']/g, "'")} `
  const countWords = (words: string[]): number =>
    words.reduce((n, w) => n + (padded.includes(` ${w} `) ? 1 : 0), 0)
  // A Latin word with a digit in it (3raft, 9raya, 7aja, ma3lich) is
  // Darija: French and English do not spell words with 3/5/7/9.
  const hasDigitWord = /[a-z]*[3579][a-z]+/i.test(trimmed)
  const darijaScore = countWords(DARIJA_WORDS) + (hasDigitWord ? 2 : 0)
  const frenchScore =
    countWords(FRENCH_WORDS) +
    (/[àâäéèêëîïôöùûüç]/.test(lower) ? 2 : 0)
  if (darijaScore > 0 && darijaScore >= frenchScore) return 'darija'
  if (frenchScore > 0 && frenchScore > darijaScore) return 'fr'
  return 'auto'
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
