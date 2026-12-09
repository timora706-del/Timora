import { useCallback, useEffect, useState } from 'react'
import {
  addDaysStr,
  listTasks,
  reminderTimeOf,
  todayStr,
  updateTask,
  weekStartStr,
} from '../lib/data'
import type { Task } from '../lib/data'
import { useLang } from '../lib/lang'
import type { Language } from '../lib/i18n'

function isNotConfigured(e: unknown): boolean {
  return e instanceof Error && e.message.includes('not configured')
}

const LOCALES: Record<Language, string> = {
  en: 'en',
  fr: 'fr',
  ar: 'ar',
}

function dayName(lang: Language, dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Intl.DateTimeFormat(LOCALES[lang], { weekday: 'long' }).format(
    new Date(y, m - 1, d),
  )
}

function shortDate(lang: Language, dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Intl.DateTimeFormat(LOCALES[lang], {
    day: 'numeric',
    month: 'short',
  }).format(new Date(y, m - 1, d))
}

interface WeekTabProps {
  userId: string
}

export default function WeekTab({ userId }: WeekTabProps) {
  const { t, lang } = useLang()
  const [weekStart, setWeekStart] = useState<string>(() => weekStartStr(todayStr()))
  const [tasksByDay, setTasksByDay] = useState<Record<string, Task[]>>({})
  const [expanded, setExpanded] = useState<string | null>(todayStr())
  const [loadError, setLoadError] = useState(false)
  const [saveError, setSaveError] = useState(false)

  const load = useCallback(async () => {
    try {
      const all = await listTasks(userId, weekStart, addDaysStr(weekStart, 6))
      const byDay: Record<string, Task[]> = {}
      for (const task of all) {
        if (!byDay[task.date]) byDay[task.date] = []
        byDay[task.date].push(task)
      }
      setTasksByDay(byDay)
      setLoadError(false)
    } catch (e) {
      if (isNotConfigured(e)) {
        // Supabase not configured: show the empty state, not a crash.
        setTasksByDay({})
        setLoadError(false)
      } else {
        setLoadError(true)
      }
    }
  }, [userId, weekStart])

  useEffect(() => {
    void load()
  }, [load])

  const goToWeek = (start: string, expandToday: boolean) => {
    setWeekStart(start)
    setExpanded(expandToday ? todayStr() : null)
  }

  const toggleDone = async (task: Task) => {
    try {
      const updated = await updateTask(task.id, { done: !task.done })
      setTasksByDay((prev) => {
        const day = [...(prev[task.date] ?? [])]
        const idx = day.findIndex((x) => x.id === task.id)
        if (idx >= 0) day[idx] = updated
        return { ...prev, [task.date]: day }
      })
      setSaveError(false)
    } catch {
      setSaveError(true)
    }
  }

  const today = todayStr()
  const weekEnd = addDaysStr(weekStart, 6)
  const days: string[] = []
  for (let i = 0; i < 7; i++) days.push(addDaysStr(weekStart, i))

  return (
    <div>
      <h2 className="section-title" style={{ marginTop: 0 }}>
        {t('week.title')}
      </h2>
      {loadError && <div className="error-box">{t('common.loadError')}</div>}
      {saveError && <div className="error-box">{t('common.saveError')}</div>}

      <div className="week-nav">
        <button
          type="button"
          className="icon-btn"
          aria-label={t('week.prevWeek')}
          onClick={() => goToWeek(addDaysStr(weekStart, -7), false)}
        >
          ‹
        </button>
        <span className="week-label">
          {shortDate(lang, weekStart)} – {shortDate(lang, weekEnd)}
        </span>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('week.nextWeek')}
          onClick={() => goToWeek(addDaysStr(weekStart, 7), false)}
        >
          ›
        </button>
      </div>
      <div className="center" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className="link-btn"
          onClick={() => goToWeek(weekStartStr(today), true)}
        >
          {t('week.thisWeek')}
        </button>
      </div>

      <div className="week-grid">
        {days.map((date) => {
          const dayTasks = tasksByDay[date] ?? []
          const doneCount = dayTasks.filter((x) => x.done).length
          const isToday = date === today
          const isOpen = expanded === date
          return (
            <div
              key={date}
              className={`card week-day${isToday ? ' today' : ''}`}
              style={{ marginBottom: 0 }}
              onClick={() => setExpanded(isOpen ? null : date)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setExpanded(isOpen ? null : date)
                }
              }}
            >
              <div className="day-head">
                <span className="day-name">
                  {dayName(lang, date)}
                  {isToday ? ` · ${t('common.today')}` : ''}
                </span>
                <span className="day-date">{shortDate(lang, date)}</span>
              </div>
              <div className="day-count">
                {dayTasks.length === 0
                  ? t('week.noTasks')
                  : `${doneCount}/${dayTasks.length}`}
              </div>
              {isOpen && (
                <div onClick={(e) => e.stopPropagation()}>
                  {dayTasks.length === 0 && (
                    <p className="muted" style={{ marginBottom: 0 }}>
                      {t('tasks.noTasksDay')}
                    </p>
                  )}
                  {dayTasks.map((task) => {
                    const rt = reminderTimeOf(task)
                    return (
                      <div key={task.id} className="task-row">
                        <button
                          type="button"
                          className={`task-check${task.done ? ' done' : ''}`}
                          onClick={() => void toggleDone(task)}
                          aria-label={
                            task.done ? t('tasks.markUndone') : t('tasks.markDone')
                          }
                        >
                          {task.done ? '✓' : ''}
                        </button>
                        <div className="task-body">
                          <div
                            className={`task-title${task.done ? ' done' : ''}`}
                          >
                            {task.title}
                          </div>
                          {rt && <div className="task-meta">{rt}</div>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
