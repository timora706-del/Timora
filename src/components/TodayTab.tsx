import { useCallback, useEffect, useRef, useState } from 'react'
import {
  clearSnoozeForTask,
  createTask,
  deleteTask,
  listSnoozes,
  listTasksForDay,
  nowTimeStr,
  reminderTimeOf,
  snoozeTask,
  timeToMinutes,
  todayStr,
  updateTask,
} from '../lib/data'
import type {
  SnoozedReminder,
  Task,
  TaskCategory,
  TaskInput,
  TaskPriority,
} from '../lib/data'
import { useLang } from '../lib/lang'
import { playNotificationChime } from '../lib/chime'

const CATEGORIES: TaskCategory[] = [
  'etude',
  'travail',
  'personnel',
  'loisir',
  'repos',
  'autre',
]

const CAT_LABEL_KEYS: Record<TaskCategory, string> = {
  etude: 'tasks.cat.study',
  travail: 'tasks.cat.work',
  personnel: 'tasks.cat.personal',
  loisir: 'tasks.cat.leisure',
  repos: 'tasks.cat.rest',
  autre: 'tasks.cat.other',
}

const PRIO_LABEL_KEYS: Record<TaskPriority, string> = {
  haute: 'tasks.priorityHigh',
  moyenne: 'tasks.priorityMedium',
  basse: 'tasks.priorityLow',
}

function isNotConfigured(e: unknown): boolean {
  return e instanceof Error && e.message.includes('not configured')
}

/** "HH:MM" local time from an ISO timestamp. */
function fmtTimeOfDay(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

interface TaskRowProps {
  task: Task
  onToggle: () => void
  onEdit: () => void
  onDelete: () => void
}

function TaskRow({ task, onToggle, onEdit, onDelete }: TaskRowProps) {
  const { t } = useLang()
  const rt = reminderTimeOf(task)
  return (
    <div className="task-row">
      <button
        type="button"
        className={`task-check${task.done ? ' done' : ''}`}
        onClick={onToggle}
        aria-label={task.done ? t('tasks.markUndone') : t('tasks.markDone')}
      >
        {task.done ? '✓' : ''}
      </button>
      <div className="task-body">
        <div className={`task-title${task.done ? ' done' : ''}`}>{task.title}</div>
        <div className="task-meta">
          <span className={`cat-dot cat-${task.category}`} />
          <span>{t(CAT_LABEL_KEYS[task.category])}</span>
          {rt && <span>{rt}</span>}
          {task.end_time && <span>– {task.end_time}</span>}
          <span className={`prio-${task.priority}`}>{t(PRIO_LABEL_KEYS[task.priority])}</span>
          {task.source === 'ia' && <span className="chip ai">{t('tasks.fromAi')}</span>}
        </div>
        {task.notes && <div className="task-notes">{task.notes}</div>}
      </div>
      <div className="task-actions">
        <button
          type="button"
          className="mini-btn"
          onClick={onEdit}
          aria-label={t('common.edit')}
        >
          ✎
        </button>
        <button
          type="button"
          className="mini-btn"
          onClick={onDelete}
          aria-label={t('common.delete')}
        >
          🗑
        </button>
      </div>
    </div>
  )
}

interface TaskFormSheetProps {
  userId: string
  /** null = new task, otherwise the task being edited. */
  task: Task | null
  onClose: () => void
  onSaved: () => void
}

function TaskFormSheet({ userId, task, onClose, onSaved }: TaskFormSheetProps) {
  const { t } = useLang()
  const [title, setTitle] = useState(task?.title ?? '')
  const [date, setDate] = useState(task?.date ?? todayStr())
  const [reminderTime, setReminderTime] = useState(
    task ? (reminderTimeOf(task) ?? '') : '',
  )
  const [endTime, setEndTime] = useState(task?.end_time ?? '')
  const [category, setCategory] = useState<TaskCategory>(task?.category ?? 'personnel')
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'moyenne')
  const [notes, setNotes] = useState(task?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)

  const trimmedTitle = title.trim()
  const valid = trimmedTitle.length >= 1 && trimmedTitle.length <= 120

  const save = async () => {
    if (!valid || saving) return
    setSaving(true)
    setError(false)
    const input: TaskInput = {
      title: trimmedTitle,
      category,
      date,
      reminderTime: reminderTime || null,
      endTime: endTime || null,
      priority,
      notes: notes.trim(),
    }
    try {
      if (task) {
        await updateTask(task.id, input)
      } else {
        await createTask(userId, input)
      }
      onSaved()
      onClose()
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-label={task ? t('tasks.editTask') : t('tasks.newTask')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drag-handle" />
        <h2 className="section-title" style={{ marginTop: 0 }}>
          {task ? t('tasks.editTask') : t('tasks.newTask')}
        </h2>
        {error && <div className="error-box">{t('common.saveError')}</div>}
        <div className="field">
          <label htmlFor="task-title">{t('tasks.title')}</label>
          <input
            id="task-title"
            className="text-input"
            type="text"
            value={title}
            maxLength={120}
            placeholder={t('tasks.titlePlaceholder')}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="task-date">{t('tasks.date')}</label>
          <input
            id="task-date"
            className="text-input"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="task-reminder">{t('tasks.reminderTime')}</label>
          <input
            id="task-reminder"
            className="text-input"
            type="time"
            value={reminderTime}
            onChange={(e) => setReminderTime(e.target.value)}
          />
          <div className="hint">{t('tasks.reminderTimeHint')}</div>
        </div>
        <div className="field">
          <label htmlFor="task-end">{t('tasks.endTime')}</label>
          <input
            id="task-end"
            className="text-input"
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="task-category">{t('tasks.category')}</label>
          <select
            id="task-category"
            className="text-input"
            value={category}
            onChange={(e) => setCategory(e.target.value as TaskCategory)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(CAT_LABEL_KEYS[c])}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="task-priority">{t('tasks.priority')}</label>
          <select
            id="task-priority"
            className="text-input"
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
          >
            <option value="haute">{t('tasks.priorityHigh')}</option>
            <option value="moyenne">{t('tasks.priorityMedium')}</option>
            <option value="basse">{t('tasks.priorityLow')}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="task-notes">{t('tasks.notes')}</label>
          <textarea
            id="task-notes"
            className="text-input"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <button type="button" className="btn" onClick={save} disabled={!valid || saving}>
          {t('common.save')}
        </button>
        <button type="button" className="btn secondary mt-8" onClick={onClose}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}

interface TodayTabProps {
  userId: string
  refreshKey?: number
  remindersOn?: boolean
}

export default function TodayTab({ userId, refreshKey, remindersOn = true }: TodayTabProps) {
  const { t } = useLang()
  const [tasks, setTasks] = useState<Task[]>([])
  const [snoozes, setSnoozes] = useState<SnoozedReminder[]>([])
  const [loadError, setLoadError] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [sheet, setSheet] = useState<Task | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      const [dayTasks, daySnoozes] = await Promise.all([
        listTasksForDay(userId, todayStr()),
        listSnoozes(userId),
      ])
      setTasks(dayTasks)
      setSnoozes(daySnoozes)
      setLoadError(false)
    } catch (e) {
      if (isNotConfigured(e)) {
        // Supabase not configured: show the empty state, not a crash.
        setTasks([])
        setSnoozes([])
        setLoadError(false)
      } else {
        setLoadError(true)
      }
    }
  }, [userId])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  // Poll so reminders due while the app is open appear without a reload.
  useEffect(() => {
    const id = window.setInterval(() => {
      void load()
    }, 30_000)
    return () => window.clearInterval(id)
  }, [load])

  const toggleDone = async (task: Task) => {
    try {
      const updated = await updateTask(task.id, { done: !task.done })
      setTasks((prev) => prev.map((x) => (x.id === task.id ? updated : x)))
      setSaveError(false)
    } catch {
      setSaveError(true)
    }
  }

  const handleDelete = async (task: Task) => {
    if (!window.confirm(t('common.confirmDelete'))) return
    try {
      await deleteTask(task.id)
      setTasks((prev) => prev.filter((x) => x.id !== task.id))
      setSaveError(false)
    } catch {
      setSaveError(true)
    }
  }

  const handleSnooze = async (task: Task) => {
    try {
      await snoozeTask(userId, task.id, 5)
      await load()
    } catch {
      setSaveError(true)
    }
  }

  const handleStop = async (task: Task) => {
    try {
      await clearSnoozeForTask(userId, task.id)
      await updateTask(task.id, { done: true })
      await load()
    } catch {
      setSaveError(true)
    }
  }

  // --- Derived reminder state ---
  const nowMin = timeToMinutes(nowTimeStr())
  const snoozedUntilByTask = new Map<number, string>()
  for (const s of snoozes) {
    if (new Date(s.snoozed_until).getTime() > Date.now()) {
      snoozedUntilByTask.set(s.task_id, s.snoozed_until)
    }
  }
  const remaining = tasks.filter((x) => !x.done).length
  const due = tasks.filter((x) => {
    const rt = reminderTimeOf(x)
    return (
      !x.done && rt !== null && timeToMinutes(rt) <= nowMin && !snoozedUntilByTask.has(x.id)
    )
  })
  const upcoming = tasks.filter((x) => {
    const rt = reminderTimeOf(x)
    if (x.done || rt === null) return false
    if (snoozedUntilByTask.has(x.id)) return true
    return timeToMinutes(rt) > nowMin
  })

  // In-app sound: chime when a reminder newly comes due while the app
  // is open (the alarm banner appearing). Tasks already due when the
  // tab first loads don't chime.
  const prevDueIds = useRef<Set<number> | null>(null)
  const dueIdsKey = due.map((x) => x.id).join(',')
  useEffect(() => {
    const ids = new Set(dueIdsKey ? dueIdsKey.split(',').map(Number) : [])
    if (prevDueIds.current !== null && remindersOn) {
      for (const id of ids) {
        if (!prevDueIds.current.has(id)) {
          playNotificationChime()
          break
        }
      }
    }
    prevDueIds.current = ids
  }, [dueIdsKey, remindersOn])

  return (
    <div>
      {loadError && <div className="error-box">{t('common.loadError')}</div>}
      {saveError && <div className="error-box">{t('common.saveError')}</div>}

      <div className="card">
        <h2>{t('reminders.title')}</h2>
        {due.length === 0 && upcoming.length === 0 && (
          <p className="muted">{t('reminders.none')}</p>
        )}
        {due.map((task) => (
          <div key={task.id} className="alarm-banner">
            <div className="alarm-title">
              {t('reminders.dueNow')} — {task.title}
            </div>
            <div className="alarm-actions">
              <button
                type="button"
                className="alarm-snooze"
                onClick={() => void handleSnooze(task)}
              >
                {t('reminders.snooze')}
              </button>
              <button
                type="button"
                className="alarm-stop"
                onClick={() => void handleStop(task)}
              >
                {t('reminders.stop')}
              </button>
            </div>
          </div>
        ))}
        {upcoming.length > 0 && (
          <div>
            <div className="section-title" style={{ marginTop: 4 }}>
              {t('reminders.upcoming')}
            </div>
            {upcoming.map((task) => {
              const rt = reminderTimeOf(task)
              const snoozedUntil = snoozedUntilByTask.get(task.id)
              return (
                <div key={task.id} className="task-row">
                  <div className="task-body">
                    <div className="task-title">{task.title}</div>
                    <div className="task-meta">
                      {rt && <span>{rt}</span>}
                      {snoozedUntil && (
                        <span className="chip warn">
                          {t('reminders.snoozedUntil')} {fmtTimeOfDay(snoozedUntil)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="row-between">
          <h2 style={{ margin: 0 }}>{t('tasks.myTasks')}</h2>
          <button type="button" className="btn secondary" style={{ width: 'auto' }} onClick={() => setSheet('new')}>
            {t('tasks.addTask')}
          </button>
        </div>
        {tasks.length > 0 && (
          <p className="muted">
            {remaining} {t('tasks.remaining')}
          </p>
        )}
        {tasks.length === 0 && <p className="muted">{t('tasks.noTasksToday')}</p>}
        {tasks.length > 0 && remaining === 0 && (
          <p className="muted">{t('tasks.allDone')}</p>
        )}
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            onToggle={() => void toggleDone(task)}
            onEdit={() => setSheet(task)}
            onDelete={() => void handleDelete(task)}
          />
        ))}
      </div>

      {sheet !== null && (
        <TaskFormSheet
          userId={userId}
          task={sheet === 'new' ? null : sheet}
          onClose={() => setSheet(null)}
          onSaved={() => void load()}
        />
      )}
    </div>
  )
}
