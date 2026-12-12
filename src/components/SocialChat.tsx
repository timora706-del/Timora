// Social chat — direct chat per person and group chat per group.
// Fixed full-screen layer (same pattern as the AI chat): messages scroll
// inside it, the writing box stays pinned at the bottom above the keyboard.
// Text, photos from the phone (up to 5 MB, shown via signed URL) and the
// 24-sticker pack. Own messages can be deleted (two-tap confirm).

import { useEffect, useRef, useState } from 'react'
import { useLang } from '../lib/lang'
import { playNotificationChime } from '../lib/chime'
import {
  STICKERS,
  deleteDmMessage,
  deleteGroupMessage,
  listDmMessages,
  listGroupMessages,
  sendDmMessage,
  sendGroupMessage,
  signedPhotoUrl,
  uploadChatPhoto,
  type ChatMessage,
} from '../lib/social'

interface SocialChatProps {
  userId: string
  kind: 'dm' | 'group'
  threadId?: number
  groupId?: number
  title: string
  subtitle?: string
  /** Sender display names for group messages (id -> name). */
  senderNames?: Map<string, string>
  /** Chime when a new message from someone else arrives. */
  remindersOn?: boolean
  onBack: () => void
}

function messagePreview(m: ChatMessage): string {
  if (m.kind === 'photo') return m.text?.trim() ? m.text.trim() : '📷'
  if (m.kind === 'sticker') return m.sticker ?? '⭐'
  return m.text ?? ''
}

export function chatPreviewText(m: ChatMessage): string {
  return messagePreview(m)
}

export default function SocialChat({
  userId,
  kind,
  threadId,
  groupId,
  title,
  subtitle,
  senderNames,
  remindersOn = true,
  onBack,
}: SocialChatProps) {
  const { t, lang } = useLang()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState(false)
  const [showStickers, setShowStickers] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [photoUrls, setPhotoUrls] = useState<Map<string, string>>(new Map())
  const listRef = useRef<HTMLDivElement | null>(null)
  const nearBottomRef = useRef(true)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const chevron = lang === 'ar' ? '›' : '‹'

  // In-app sound: chime when a new message from someone else arrives
  // while the chat is open (not for the initial load or own messages).
  const knownMessageIds = useRef<Set<number> | null>(null)

  async function load(): Promise<void> {
    try {
      const rows =
        kind === 'dm'
          ? await listDmMessages(threadId as number)
          : await listGroupMessages(groupId as number)
      if (knownMessageIds.current !== null && remindersOn) {
        const known = knownMessageIds.current
        if (rows.some((m) => !known.has(m.id) && m.sender_id !== userId)) {
          playNotificationChime()
        }
      }
      knownMessageIds.current = new Set(rows.map((m) => m.id))
      setMessages(rows)
      setError(false)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setLoading(true)
    knownMessageIds.current = null
    void load()
    const id = window.setInterval(() => void load(), 15000)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, threadId, groupId])

  // Signed URLs for photo messages (cached per path).
  useEffect(() => {
    const paths = messages
      .filter((m) => m.kind === 'photo' && m.photo_path)
      .map((m) => m.photo_path as string)
      .filter((p) => !photoUrls.has(p))
    if (paths.length === 0) return
    void Promise.all(
      paths.map(async (p) => {
        const url = await signedPhotoUrl(p)
        return [p, url] as const
      }),
    ).then((pairs) => {
      setPhotoUrls((prev) => {
        const next = new Map(prev)
        for (const [p, url] of pairs) {
          if (url) next.set(p, url)
        }
        return next
      })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages])

  // Auto-scroll only when already near the bottom (never yanks the view).
  useEffect(() => {
    const el = listRef.current
    if (el && nearBottomRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages])

  function handleScroll(): void {
    const el = listRef.current
    if (!el) return
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
  }

  async function handleSendText(): Promise<void> {
    const value = text.trim()
    if (!value || sending) return
    setSending(true)
    setText('')
    try {
      const sent =
        kind === 'dm'
          ? await sendDmMessage(threadId as number, userId, {
              kind: 'text',
              text: value,
            })
          : await sendGroupMessage(groupId as number, userId, {
              kind: 'text',
              text: value,
            })
      setMessages((prev) => [...prev, sent])
    } catch {
      setText(value)
    } finally {
      setSending(false)
    }
  }

  async function handleSendSticker(sticker: string): Promise<void> {
    if (sending) return
    setSending(true)
    setShowStickers(false)
    try {
      const sent =
        kind === 'dm'
          ? await sendDmMessage(threadId as number, userId, {
              kind: 'sticker',
              sticker,
            })
          : await sendGroupMessage(groupId as number, userId, {
              kind: 'sticker',
              sticker,
            })
      setMessages((prev) => [...prev, sent])
    } finally {
      setSending(false)
    }
  }

  async function handlePhoto(file: File | undefined): Promise<void> {
    if (!file || photoBusy) return
    setPhotoError(false)
    setPhotoBusy(true)
    try {
      const path = await uploadChatPhoto(userId, file)
      const sent =
        kind === 'dm'
          ? await sendDmMessage(threadId as number, userId, {
              kind: 'photo',
              photoPath: path,
            })
          : await sendGroupMessage(groupId as number, userId, {
              kind: 'photo',
              photoPath: path,
            })
      setMessages((prev) => [...prev, sent])
    } catch {
      setPhotoError(true)
    } finally {
      setPhotoBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function handleDelete(messageId: number): Promise<void> {
    try {
      if (kind === 'dm') await deleteDmMessage(messageId)
      else await deleteGroupMessage(messageId)
      setMessages((prev) => prev.filter((m) => m.id !== messageId))
      setDeletingId(null)
    } catch {
      setDeletingId(null)
    }
  }

  return (
    <div className="social-chat">
      <div className="ai-chat-topbar">
        <button type="button" className="link-btn" onClick={onBack}>
          {chevron} {t('common.back')}
        </button>
        <div className="ai-chat-title">
          {title}
          {subtitle && (
            <div style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-dim)' }}>
              {subtitle}
            </div>
          )}
        </div>
        <span style={{ width: 44 }} />
      </div>

      <div className="ai-chat-messages" ref={listRef} onScroll={handleScroll}>
        {loading ? (
          <p className="muted">{t('common.loading')}</p>
        ) : error ? (
          <div className="card">
            <p>{t('common.loadError')}</p>
            <button type="button" className="btn" onClick={() => void load()}>
              {t('common.retry')}
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="ai-intro">
            <p>{t('social.noMessagesYet')}</p>
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === userId
            const senderName =
              kind === 'group' && !mine
                ? (senderNames?.get(m.sender_id) ?? '')
                : ''
            return (
              <div key={m.id} className={`msg ${mine ? 'user' : 'assistant'}`}>
                {senderName && <div className="chat-sender">{senderName}</div>}
                {m.kind === 'photo' ? (
                  <>
                    {m.photo_path && photoUrls.get(m.photo_path) ? (
                      <img
                        className="chat-photo"
                        src={photoUrls.get(m.photo_path)}
                        alt=""
                      />
                    ) : (
                      <span>📷</span>
                    )}
                    {m.text && <div className="msg-text">{m.text}</div>}
                  </>
                ) : m.kind === 'sticker' ? (
                  <span className="chat-sticker">{m.sticker}</span>
                ) : (
                  <div className="msg-text">{m.text}</div>
                )}
                {mine && (
                  <div className="chat-msg-actions">
                    {deletingId === m.id ? (
                      <button
                        type="button"
                        className="link-btn lb-danger"
                        onClick={() => void handleDelete(m.id)}
                      >
                        {t('common.confirmDelete')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => setDeletingId(m.id)}
                      >
                        {t('common.delete')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {photoError && (
        <div className="ai-delete-note">{t('social.photoTooLarge')}</div>
      )}

      {showStickers && (
        <div className="sticker-picker">
          {STICKERS.map((s) => (
            <button
              key={s}
              type="button"
              className="sticker-btn"
              onClick={() => void handleSendSticker(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="ai-composer">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => void handlePhoto(e.target.files?.[0])}
        />
        <button
          type="button"
          className="send-btn"
          style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
          disabled={photoBusy}
          aria-label={t('social.sendPhoto')}
          onClick={() => fileRef.current?.click()}
        >
          📷
        </button>
        <button
          type="button"
          className="send-btn"
          style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
          aria-label={t('social.stickers')}
          onClick={() => setShowStickers((v) => !v)}
        >
          😀
        </button>
        <input
          className="text-input"
          type="text"
          value={text}
          maxLength={500}
          placeholder={t('social.writeMessage')}
          aria-label={t('social.writeMessage')}
          disabled={photoBusy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleSendText()
          }}
        />
        <button
          type="button"
          className="send-btn"
          disabled={sending || !text.trim()}
          aria-label={t('aiChat.send')}
          onClick={() => void handleSendText()}
        >
          ➤
        </button>
      </div>
      {photoBusy && <div className="ai-delete-note">{t('social.uploadingPhoto')}</div>}
    </div>
  )
}
