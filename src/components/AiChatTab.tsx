import { useEffect, useRef, useState } from 'react'
import {
  CHAT_TIMEOUT_MS,
  FALLBACK_PREFIX,
  callTimoraAi,
  detectLanguage,
  type AiLanguage,
} from '../lib/ai'
import {
  deleteAiChatMessages,
  getChatContext,
  insertAiChatMessage,
  listAiChatMessages,
  type AiChatMessage,
  type ChatContext,
} from '../lib/data'
import { translate } from '../lib/i18n'
import { useLang } from '../lib/lang'
import { useAuth } from '../lib/auth'
import { assistantNameOf } from '../lib/profile'

// AI Chat — full-screen tab (the Shell hides the header and bottom dock
// while this tab is open; the Back button returns to the previous tab).
// Conversation is saved in `ai_chat_messages`. Each message's language is
// auto-detected (en/fr/ar; Darija → Fusha reply) and the AI answers fully
// in that language, even if the app language differs. No "Replied in …"
// badge anywhere. If the AI is unavailable (35 s deadline, network or
// server error), a labelled answer built from the user's own data shows
// instead. Fallback messages are stored with FALLBACK_PREFIX so the label
// survives a reload.

interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  detectedLang: AiLanguage
  fallback: boolean
}

function toUi(row: AiChatMessage): UiMessage {
  const fallback = row.text.startsWith(FALLBACK_PREFIX)
  return {
    id: `db-${row.id}`,
    role: row.role,
    text: fallback ? row.text.slice(FALLBACK_PREFIX.length).trimStart() : row.text,
    detectedLang: (row.detected_lang ?? 'en') as AiLanguage,
    fallback,
  }
}

function buildFallback(lang: AiLanguage, ctx: ChatContext): string {
  // The own-data fallback has no Darija strings; use Fusha for it.
  // 'auto' never reaches here mapped (callers use the app language),
  // but fall back to English so the type stays safe.
  const t = (key: string) =>
    translate(lang === 'darija' ? 'ar' : lang === 'auto' ? 'en' : lang, key)
  const lines: string[] = [t('aiChat.fallbackIntro')]
  const remaining = ctx.tasksToday.filter((task) => !task.done)
  if (ctx.tasksToday.length === 0) {
    lines.push(`• ${t('aiChat.fallbackNoTasks')}`)
  } else {
    const names = remaining
      .slice(0, 3)
      .map((task) => task.title)
      .join(', ')
    lines.push(
      `• ${t('aiChat.fallbackTasks')}: ${remaining.length}/${ctx.tasksToday.length}` +
        (names ? ` — ${names}` : ''),
    )
  }
  const next = ctx.upcomingExams[0] ?? ctx.upcomingLessons[0]
  if (next) {
    lines.push(`• ${t('aiChat.fallbackNext')}: ${next.title} — ${next.due_date}`)
  } else {
    lines.push(`• ${t('aiChat.fallbackNoNext')}`)
  }
  if (ctx.moodToday !== null) {
    lines.push(`• ${t('aiChat.fallbackMood')}: ${ctx.moodToday}/5`)
  } else {
    lines.push(`• ${t('aiChat.fallbackNoMood')}`)
  }
  lines.push(t('aiChat.fallbackTip'))
  return lines.join('\n')
}

const SUGGESTION_KEYS = [
  'aiChat.suggest1',
  'aiChat.suggest2',
  'aiChat.suggest3',
  'aiChat.suggest4',
]

interface AiChatTabProps {
  userId: string
  onBack: () => void
  /** Show the bottom dock under the chat (the dock stays visible). */
  withDock?: boolean
}

export default function AiChatTab({ userId, onBack, withDock = false }: AiChatTabProps) {
  const { lang, t } = useLang()
  const { settings } = useAuth()
  const assistantName = assistantNameOf(settings)
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const busyRef = useRef(false)
  const queueRef = useRef<string[]>([])
  // Auto-scroll only when the user is already near the bottom, so new
  // messages never yank her away while she reads older ones.
  const nearBottomRef = useRef(true)
  const messagesRef = useRef<UiMessage[]>([])
  messagesRef.current = messages

  useEffect(() => {
    let mounted = true
    listAiChatMessages(userId)
      .then((rows) => {
        if (mounted) setMessages(rows.map(toUi))
      })
      .catch(() => {
        if (mounted) setLoadError(true)
      })
    return () => {
      mounted = false
    }
  }, [userId])

  useEffect(() => {
    const el = scrollRef.current
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight
  }, [messages, busy])

  useEffect(() => {
    if (!confirmDelete) return
    const id = window.setTimeout(() => setConfirmDelete(false), 4000)
    return () => window.clearTimeout(id)
  }, [confirmDelete])

  async function persist(
    role: 'user' | 'assistant',
    text: string,
    detectedLang: AiLanguage,
    fallback: boolean,
  ): Promise<UiMessage> {
    const local: UiMessage = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      role,
      text: fallback ? text.slice(FALLBACK_PREFIX.length).trimStart() : text,
      detectedLang,
      fallback,
    }
    try {
      const row = await insertAiChatMessage(userId, role, text, detectedLang)
      return toUi(row)
    } catch {
      // Persistence is best-effort: keep the message on screen anyway.
      return local
    }
  }

  async function send(rawText: string): Promise<void> {
    const text = rawText.trim()
    if (!text) return
    // Never block typing: while the AI answers, queue the message and
    // send it right after the reply instead of dropping it.
    if (busyRef.current) {
      queueRef.current.push(text)
      setInput('')
      return
    }
    busyRef.current = true
    setBusy(true)
    setInput('')
    const detected = detectLanguage(text, lang)
    const userMsg = await persist('user', text, detected, false)
    const prior = [...messagesRef.current, userMsg]
    setMessages(prior)

    let ctx: ChatContext | null = null
    try {
      ctx = await getChatContext(userId)
    } catch {
      ctx = null
    }

    try {
      const history = prior
        .slice(-11, -1)
        .map((m) => ({ role: m.role, text: m.text }))
      const result = await callTimoraAi<{ text: string }>(
        'chatWithAi',
        detected,
        {
          message: text,
          context: ctx ?? {},
          history,
          assistantName,
        },
        { timeoutMs: CHAT_TIMEOUT_MS },
      )
      const answer = typeof result?.text === 'string' ? result.text.trim() : ''
      if (!answer) throw new Error('Empty AI answer')
      const assistantMsg = await persist('assistant', answer, detected, false)
      setMessages((prev) => [...prev, assistantMsg])
    } catch {
      // AI unavailable: labelled answer from the user's own data. The
      // fallback has strings only in en/fr/ar, so an 'auto' message falls
      // back to the app language here (the live AI answers in any language).
      const fallbackLang: AiLanguage = detected === 'auto' ? lang : detected
      const fallbackText = ctx
        ? buildFallback(fallbackLang, ctx)
        : translate(fallbackLang === 'darija' ? 'ar' : fallbackLang, 'aiChat.failed')
      const stored = FALLBACK_PREFIX + fallbackText
      const assistantMsg = await persist('assistant', stored, detected, true)
      setMessages((prev) => [...prev, assistantMsg])
    } finally {
      busyRef.current = false
      setBusy(false)
      const next = queueRef.current.shift()
      if (next) void send(next)
    }
  }

  async function handleDelete(): Promise<void> {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setConfirmDelete(false)
    try {
      await deleteAiChatMessages(userId)
    } catch {
      /* best-effort: clear the screen even if the delete fails */
    }
    setMessages([])
  }

  const empty = messages.length === 0

  return (
    <div className={`ai-chat${withDock ? ' ai-chat-with-dock' : ''}`}>
      <div className="ai-chat-topbar">
        <button type="button" className="link-btn" onClick={onBack}>
          {lang === 'ar' ? '›' : '‹'} {t('common.back')}
        </button>
        <div className="ai-chat-title">✨ {assistantName}</div>
        <button
          type="button"
          className="mini-btn"
          onClick={() => void handleDelete()}
          aria-label={t('aiChat.delete')}
          disabled={empty && !confirmDelete}
        >
          {confirmDelete ? '⚠️' : '🗑'}
        </button>
      </div>
      {confirmDelete && (
        <div className="ai-delete-note">{t('aiChat.deleteConfirm')}</div>
      )}
      {loadError && <div className="error-box">{t('common.loadError')}</div>}

      <div
        className="ai-chat-messages"
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          nearBottomRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 120
        }}
      >
        {empty && !busy && (
          <div className="ai-intro">
            <img className="ai-intro-logo" src="/timora-logo.svg" alt="Timora" />
            <p>{t('aiChat.intro').replace('{name}', assistantName)}</p>
            <div className="ai-suggestions">
              {SUGGESTION_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="suggestion-chip"
                  onClick={() => void send(t(key))}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`msg ${msg.role}`}>
            {msg.fallback && (
              <div className="fallback-chip">📋 {t('aiChat.fromYourData')}</div>
            )}
            <div className="msg-text" dir="auto">
              {msg.text}
            </div>
          </div>
        ))}

        {busy && (
          <div className="msg assistant">
            <div className="msg-text typing" aria-label={t('aiChat.typing')}>
              <span />
              <span />
              <span />
            </div>
          </div>
        )}
      </div>

      <form
        className="ai-composer"
        onSubmit={(e) => {
          e.preventDefault()
          void send(input)
        }}
      >
        <input
          className="text-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('aiChat.placeholder').replace('{name}', assistantName)}
          aria-label={t('aiChat.placeholder').replace('{name}', assistantName)}
          autoComplete="off"
        />
        <button
          type="submit"
          className="send-btn"
          disabled={!input.trim()}
          aria-label={t('aiChat.send')}
        >
          ➤
        </button>
      </form>
    </div>
  )
}
