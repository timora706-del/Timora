import { useMemo, useState } from 'react'
import { callTimoraAi, detectLanguage, type AiLanguage } from '../lib/ai'
import {
  createLesson,
  todayStr,
  type Lesson,
} from '../lib/data'
import { useLang } from '../lib/lang'
import { useAuth } from '../lib/auth'
import { assistantNameOf } from '../lib/profile'

// AI Study / Work Assistant — lives inside the Study/Work tab and works on
// the user's real lessons and exams (Student) or meetings, projects and
// work tasks (Worker). Four modes: Explain, Quiz me (5 questions),
// Flashcards, Revision plan. The AI answers in the language of the
// question (auto-detected; Darija → Fusha reply), falling back to the app
// language. No "Replied in …" badge. Answers can be saved as summaries in
// "My studies" — Student only; the Worker assistant has no save button.

export type AssistantMode = 'explain' | 'quiz' | 'flashcards' | 'revisionPlan'

interface QuizQuestion {
  question: string
  choices: string[]
  answer: number
}

interface Flashcard {
  front: string
  back: string
}

interface StudyAssistantProps {
  userId: string
  profileType: 'student' | 'worker'
  lessons: Lesson[]
  onSummarySaved?: () => void
}

const MODES: AssistantMode[] = ['explain', 'quiz', 'flashcards', 'revisionPlan']

function normalizeQuiz(raw: unknown): QuizQuestion[] {
  const questions = (raw as { questions?: unknown })?.questions
  if (!Array.isArray(questions)) return []
  const out: QuizQuestion[] = []
  for (const item of questions as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object') continue
    const question = typeof item.question === 'string' ? item.question.trim() : ''
    const choices = Array.isArray(item.choices)
      ? (item.choices as unknown[]).filter((c): c is string => typeof c === 'string')
      : []
    const answer = typeof item.answer === 'number' ? item.answer : -1
    if (!question || choices.length !== 4 || answer < 0 || answer > 3) continue
    out.push({ question, choices, answer })
  }
  return out.slice(0, 5)
}

function normalizeCards(raw: unknown): Flashcard[] {
  const cards = (raw as { cards?: unknown })?.cards
  if (!Array.isArray(cards)) return []
  const out: Flashcard[] = []
  for (const item of cards as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object') continue
    const front = typeof item.front === 'string' ? item.front.trim() : ''
    const back = typeof item.back === 'string' ? item.back.trim() : ''
    if (!front || !back) continue
    out.push({ front, back })
  }
  return out.slice(0, 10)
}

export default function StudyAssistant({
  userId,
  profileType,
  lessons,
  onSummarySaved,
}: StudyAssistantProps) {
  const { lang, t } = useLang()
  const { settings } = useAuth()
  const assistantName = assistantNameOf(settings)
  const isWorker = profileType === 'worker'
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [mode, setMode] = useState<AssistantMode>('explain')
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [textResult, setTextResult] = useState<string | null>(null)
  const [quiz, setQuiz] = useState<QuizQuestion[] | null>(null)
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({})
  const [quizChecked, setQuizChecked] = useState(false)
  const [cards, setCards] = useState<Flashcard[] | null>(null)
  const [cardIndex, setCardIndex] = useState(0)
  const [cardFlipped, setCardFlipped] = useState(false)
  const [saved, setSaved] = useState(false)

  const selected = useMemo(
    () => lessons.find((l) => l.id === selectedId) ?? lessons[0] ?? null,
    [lessons, selectedId],
  )

  function resetResult(): void {
    setTextResult(null)
    setQuiz(null)
    setQuizAnswers({})
    setQuizChecked(false)
    setCards(null)
    setCardIndex(0)
    setCardFlipped(false)
    setSaved(false)
    setError(null)
  }

  function changeMode(next: AssistantMode): void {
    setMode(next)
    resetResult()
  }

  async function handleGenerate(): Promise<void> {
    if (!selected || busy) return
    setBusy(true)
    resetResult()
    try {
      const detected: AiLanguage = detectLanguage(
        question || `${selected.title} ${selected.notes ?? ''}`,
        lang,
      )
      const today = todayStr()
      const upcomingExams = lessons
        .filter((l) => l.kind === 'examen' && l.due_date >= today)
        .slice(0, 5)
        .map((l) => ({ title: l.title, subject: l.subject, due_date: l.due_date }))
      const payload: Record<string, unknown> = {
        mode,
        subject: selected.subject,
        title: selected.title,
        kind: selected.kind,
        due_date: selected.due_date,
        due_time: selected.due_time,
        notes: selected.notes,
        profileType,
        assistantName,
      }
      if (question.trim()) payload.question = question.trim()
      if (mode === 'revisionPlan') payload.upcomingExams = upcomingExams
      const result = await callTimoraAi<Record<string, unknown>>(
        'askStudyAi',
        detected,
        payload,
      )
      if (mode === 'quiz') {
        const questions = normalizeQuiz(result)
        if (questions.length > 0) {
          setQuiz(questions)
        } else if (typeof result?.text === 'string' && result.text.trim()) {
          setTextResult(result.text.trim())
        } else {
          setError(t('assistant.failed'))
        }
      } else if (mode === 'flashcards') {
        const found = normalizeCards(result)
        if (found.length > 0) {
          setCards(found)
        } else if (typeof result?.text === 'string' && result.text.trim()) {
          setTextResult(result.text.trim())
        } else {
          setError(t('assistant.failed'))
        }
      } else {
        const text = typeof result?.text === 'string' ? result.text.trim() : ''
        if (!text) {
          setError(t('assistant.failed'))
        } else {
          setTextResult(text)
        }
      }
    } catch {
      setError(t('assistant.failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveSummary(): Promise<void> {
    if (!selected || !textResult || isWorker) return
    try {
      const title = `Summary: ${selected.title}`.slice(0, 120)
      await createLesson(userId, {
        subject: selected.subject,
        title,
        kind: 'resume',
        due_date: todayStr(),
        notes: textResult,
        status: 'a_faire',
      })
      setSaved(true)
      onSummarySaved?.()
    } catch {
      setError(t('common.saveError'))
    }
  }

  const quizScore = quiz
    ? quiz.reduce((sum, q, i) => sum + (quizAnswers[i] === q.answer ? 1 : 0), 0)
    : 0

  return (
    <section className="card" aria-label={t('assistant.title')}>
      <h2>✨ {t('assistant.title')}</h2>
      <p>{t('assistant.description')}</p>

      {lessons.length === 0 ? (
        <p className="muted">{t('assistant.noLessons')}</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor="assistant-lesson">{t('assistant.chooseLesson')}</label>
            <select
              id="assistant-lesson"
              className="text-input"
              value={selected?.id ?? ''}
              onChange={(e) => {
                setSelectedId(Number(e.target.value))
                resetResult()
              }}
            >
              {lessons.map((lesson) => (
                <option key={lesson.id} value={lesson.id}>
                  {lesson.subject} — {lesson.title} ({lesson.due_date})
                </option>
              ))}
            </select>
          </div>

          <div className="assistant-modes" role="group" aria-label={t('assistant.title')}>
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                className={mode === m ? 'selected' : ''}
                onClick={() => changeMode(m)}
              >
                {t(`assistant.${m}`)}
              </button>
            ))}
          </div>

          {mode === 'explain' && (
            <div className="field mt-16">
              <label htmlFor="assistant-question">{t('assistant.question')}</label>
              <input
                id="assistant-question"
                className="text-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t('assistant.questionPlaceholder')}
              />
            </div>
          )}

          <button
            type="button"
            className="btn"
            onClick={() => void handleGenerate()}
            disabled={busy || !selected}
          >
            {busy ? t('assistant.generating') : t('assistant.generate')}
          </button>

          {error && (
            <div className="error-box" style={{ marginTop: 14, marginBottom: 0 }}>
              {error}
            </div>
          )}

          {textResult && (
            <div className="mt-16">
              <div className="ai-answer" dir="auto">
                {textResult}
              </div>
              {!isWorker && (
                <button
                  type="button"
                  className="btn secondary mt-8"
                  onClick={() => void handleSaveSummary()}
                  disabled={saved}
                >
                  {saved ? t('assistant.saved') : t('assistant.saveSummary')}
                </button>
              )}
              {saved && <p className="success-box mt-8">{t('assistant.saved')}</p>}
            </div>
          )}

          {quiz && (
            <div className="mt-16">
              {quiz.map((q, qi) => (
                <div key={qi} className="quiz-q">
                  <p className="quiz-question">
                    {qi + 1}. {q.question}
                  </p>
                  {q.choices.map((choice, ci) => {
                    const picked = quizAnswers[qi] === ci
                    const isCorrect = q.answer === ci
                    const cls = quizChecked
                      ? isCorrect
                        ? 'quiz-choice correct'
                        : picked
                          ? 'quiz-choice wrong'
                          : 'quiz-choice'
                      : picked
                        ? 'quiz-choice selected'
                        : 'quiz-choice'
                    return (
                      <button
                        key={ci}
                        type="button"
                        className={cls}
                        disabled={quizChecked}
                        onClick={() =>
                          setQuizAnswers((prev) => ({ ...prev, [qi]: ci }))
                        }
                      >
                        {choice}
                      </button>
                    )
                  })}
                </div>
              ))}
              {!quizChecked ? (
                <button
                  type="button"
                  className="btn mt-8"
                  onClick={() => setQuizChecked(true)}
                  disabled={Object.keys(quizAnswers).length < quiz.length}
                >
                  {t('assistant.checkAnswers')}
                </button>
              ) : (
                <div className="quiz-score">
                  {t('assistant.score')}: {quizScore} / {quiz.length}
                  <button
                    type="button"
                    className="btn secondary mt-8"
                    onClick={() => {
                      setQuizAnswers({})
                      setQuizChecked(false)
                    }}
                  >
                    {t('assistant.tryAgain')}
                  </button>
                </div>
              )}
            </div>
          )}

          {cards && (
            <div className="mt-16">
              <button
                type="button"
                className="flashcard"
                onClick={() => setCardFlipped((f) => !f)}
                aria-label={t('assistant.flipHint')}
              >
                <span className="flashcard-side">
                  {cardFlipped ? cards[cardIndex]?.back : cards[cardIndex]?.front}
                </span>
                <span className="flashcard-hint">{t('assistant.flipHint')}</span>
              </button>
              <div className="flashcard-nav">
                <button
                  type="button"
                  className="btn secondary"
                  style={{ width: 'auto' }}
                  disabled={cardIndex === 0}
                  onClick={() => {
                    setCardIndex((i) => Math.max(0, i - 1))
                    setCardFlipped(false)
                  }}
                >
                  {t('assistant.prev')}
                </button>
                <span className="flashcard-count">
                  {cardIndex + 1} / {cards.length}
                </span>
                <button
                  type="button"
                  className="btn secondary"
                  style={{ width: 'auto' }}
                  disabled={cardIndex >= cards.length - 1}
                  onClick={() => {
                    setCardIndex((i) => Math.min(cards.length - 1, i + 1))
                    setCardFlipped(false)
                  }}
                >
                  {t('assistant.next')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
