import { useState } from 'react'
import { callTimoraAi } from '../lib/ai'
import {
  applyRoutineBlocks,
  listTasksForDay,
  reminderTimeOf,
  timeToMinutes,
  type RoutineBlock,
  type RoutineBlockCategory,
  type TaskCategory,
} from '../lib/data'
import { useLang } from '../lib/lang'

// Routine Intelligente: ask the AI to organise the day (wake-up → bedtime),
// let the user edit the generated block times/durations, then insert the
// approved blocks as tasks with source 'ia'.

const TASK_CATEGORY_TO_AI: Record<TaskCategory, RoutineBlockCategory> = {
  etude: 'study',
  travail: 'work',
  personnel: 'personal',
  loisir: 'leisure',
  repos: 'rest',
  autre: 'personal',
}

const AI_CATEGORIES: RoutineBlockCategory[] = ['study', 'work', 'personal', 'leisure', 'rest']

function isAiCategory(value: unknown): value is RoutineBlockCategory {
  return typeof value === 'string' && AI_CATEGORIES.includes(value as RoutineBlockCategory)
}

function sortBlocks(blocks: RoutineBlock[]): RoutineBlock[] {
  return [...blocks].sort((a, b) => timeToMinutes(a.reminder_time) - timeToMinutes(b.reminder_time))
}

function normalizeBlocks(raw: unknown): RoutineBlock[] {
  if (!Array.isArray(raw)) return []
  const blocks: RoutineBlock[] = []
  for (const item of raw as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object') continue
    const title = typeof item.title === 'string' ? item.title.trim() : ''
    const reminderTime = typeof item.reminder_time === 'string' ? item.reminder_time : ''
    if (!title || !/^\d{2}:\d{2}$/.test(reminderTime)) continue
    const duration =
      typeof item.durationMinutes === 'number' && Number.isFinite(item.durationMinutes)
        ? Math.max(1, Math.round(item.durationMinutes))
        : 30
    blocks.push({
      title,
      reminder_time: reminderTime,
      durationMinutes: duration,
      category: isAiCategory(item.category) ? item.category : 'personal',
      note: typeof item.note === 'string' && item.note.trim() ? item.note.trim() : undefined,
    })
  }
  return sortBlocks(blocks)
}

interface RoutinePanelProps {
  userId: string
  date: string
  onApplied: () => void
}

export default function RoutinePanel({ userId, date, onApplied }: RoutinePanelProps) {
  const { lang, t } = useLang()
  const [wakeUp, setWakeUp] = useState('07:00')
  const [bedtime, setBedtime] = useState('23:00')
  const [blocks, setBlocks] = useState<RoutineBlock[] | null>(null)
  const [generating, setGenerating] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)

  async function handleGenerate(): Promise<void> {
    setGenerating(true)
    setError(null)
    setApplied(false)
    try {
      const tasks = await listTasksForDay(userId, date)
      const result = await callTimoraAi<{ blocks: RoutineBlock[] }>('generateRoutine', lang, {
        date,
        wakeUp: wakeUp || '07:00',
        bedtime: bedtime || '23:00',
        tasks: tasks.map((task) => ({
          title: task.title,
          reminder_time: reminderTimeOf(task),
          category: TASK_CATEGORY_TO_AI[task.category],
        })),
        lessons: [],
      })
      const generated = normalizeBlocks(result?.blocks)
      if (generated.length === 0) {
        setBlocks(null)
        setError(t('routine.noBlocks'))
        return
      }
      setBlocks(generated)
    } catch {
      // Includes the unconfigured-Supabase case (callTimoraAi throws).
      setBlocks(null)
      setError(t('routine.failed'))
    } finally {
      setGenerating(false)
    }
  }

  function updateBlock(index: number, patch: Partial<RoutineBlock>): void {
    setBlocks((prev) => {
      if (!prev) return prev
      const next = prev.map((block, i) => (i === index ? { ...block, ...patch } : block))
      return sortBlocks(next)
    })
  }

  async function handleApply(): Promise<void> {
    if (!blocks || blocks.length === 0) return
    setApplying(true)
    setError(null)
    try {
      await applyRoutineBlocks(userId, date, blocks)
      setBlocks(null)
      setApplied(true)
      onApplied()
    } catch {
      setError(t('routine.failed'))
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="card">
      <h2>{t('routine.title')}</h2>
      <p>{t('routine.description')}</p>

      <div className="field">
        <label htmlFor="routine-wake-up">{t('routine.wakeUp')}</label>
        <input
          id="routine-wake-up"
          className="text-input"
          type="time"
          value={wakeUp}
          onChange={(e) => setWakeUp(e.target.value)}
          disabled={generating}
        />
      </div>

      <div className="field">
        <label htmlFor="routine-bedtime">{t('routine.bedtime')}</label>
        <input
          id="routine-bedtime"
          className="text-input"
          type="time"
          value={bedtime}
          onChange={(e) => setBedtime(e.target.value)}
          disabled={generating}
        />
      </div>

      <button className="btn" type="button" onClick={handleGenerate} disabled={generating}>
        {generating ? t('routine.generating') : t('routine.generate')}
      </button>

      {error && (
        <div className="error-box" style={{ marginTop: 14, marginBottom: 0 }}>
          {error}
        </div>
      )}

      {applied && (
        <div className="success-box" style={{ marginTop: 14, marginBottom: 0 }}>
          {t('routine.applied')}
        </div>
      )}

      {blocks && blocks.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <p className="muted">{t('routine.editTimes')}</p>
          {blocks.map((block, index) => (
            <div className="routine-block" key={`${block.reminder_time}-${block.title}-${index}`}>
              <div className="rb-time">
                <input
                  type="time"
                  value={block.reminder_time}
                  aria-label={block.title}
                  onChange={(e) => updateBlock(index, { reminder_time: e.target.value })}
                  disabled={applying}
                />
              </div>
              <div className="rb-body">
                <div className="rb-title">{block.title}</div>
                {block.note && <div className="rb-note">{block.note}</div>}
                <div className="rb-note">
                  <span className="chip ai">{t(`tasks.cat.${block.category}`)}</span>
                </div>
                <div className="rb-note">
                  <label>
                    {t('routine.duration')}:{' '}
                    <input
                      type="number"
                      min={1}
                      max={720}
                      step={5}
                      value={block.durationMinutes}
                      aria-label={`${t('routine.duration')} — ${block.title}`}
                      onChange={(e) => {
                        const value = Number(e.target.value)
                        if (Number.isFinite(value) && value > 0) {
                          updateBlock(index, { durationMinutes: Math.round(value) })
                        }
                      }}
                      disabled={applying}
                      style={{
                        width: 64,
                        minHeight: 44,
                        borderRadius: 10,
                        border: '1.5px solid var(--border)',
                        background: 'var(--surface)',
                        color: 'var(--text)',
                        fontSize: 15,
                        padding: '6px 8px',
                      }}
                    />{' '}
                    {t('common.minutes')}
                  </label>
                </div>
              </div>
            </div>
          ))}
          <button
            className="btn"
            type="button"
            onClick={handleApply}
            disabled={applying}
            style={{ marginTop: 14 }}
          >
            {t('routine.apply')}
          </button>
        </div>
      )}
    </div>
  )
}
