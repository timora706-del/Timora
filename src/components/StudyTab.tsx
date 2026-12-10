import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../lib/lang'
import StudyAssistant from './StudyAssistant'
import {
  STUDENT_KINDS,
  WORKER_KINDS,
  addDaysStr,
  createFocusSession,
  createHabit,
  createLesson,
  createPlace,
  deleteHabit,
  deleteLesson,
  deletePlace,
  getMood,
  listFocusSessions,
  listHabitLogs,
  listHabits,
  listLessons,
  listMoods,
  listPlaces,
  listTasks,
  setHabitDone,
  setMood,
  todayStr,
  updateLesson,
  updatePlace,
  weekStartStr,
} from '../lib/data'
import type {
  Habit,
  HabitLog,
  Lesson,
  LessonKind,
  LessonStatus,
  Place,
  PlaceKind,
} from '../lib/data'

interface StudyTabProps {
  userId: string
  profileType: 'student' | 'worker'
}

type FocusPhase = 'idle' | 'running' | 'paused' | 'finished'

interface ProgressData {
  tasksDone: number
  focusMinutes: number
  hobbiesDone: number
  moodAvg: string | null
}

const EMOJI_OPTIONS: string[] = ['🎨', '📚', '🏃', '🎵', '🌱', '🍳', '📷', '✈️', '🎮', '🧘']

const MOOD_OPTIONS: { value: number; emoji: string; key: string }[] = [
  { value: 1, emoji: '😞', key: 'mood.awful' },
  { value: 2, emoji: '🙁', key: 'mood.bad' },
  { value: 3, emoji: '😐', key: 'mood.okay' },
  { value: 4, emoji: '🙂', key: 'mood.good' },
  { value: 5, emoji: '😄', key: 'mood.great' },
]

const PLACE_KINDS: PlaceKind[] = [
  'bibliotheque',
  'cafe',
  'maison',
  'ecole',
  'parc',
  'bureau',
  'coworking',
  'autre',
]

const FOCUS_PRESETS: number[] = [25, 50, 90]

function sortLessons(items: Lesson[]): Lesson[] {
  return [...items].sort((a, b) => {
    if (a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1
    const ta = a.due_time ?? ''
    const tb = b.due_time ?? ''
    if (ta === tb) return 0
    return ta < tb ? -1 : 1
  })
}

function formatSeconds(total: number): string {
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}

export default function StudyTab({ userId, profileType }: StudyTabProps) {
  const { t } = useLang()
  const isWorker = profileType === 'worker'
  const kinds: LessonKind[] = isWorker ? WORKER_KINDS : STUDENT_KINDS

  const [loadError, setLoadError] = useState(false)
  const [saveError, setSaveError] = useState(false)

  // ---------- Lessons ----------
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [lessonSheetOpen, setLessonSheetOpen] = useState(false)
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null)
  const [lessonSubject, setLessonSubject] = useState('')
  const [lessonTitle, setLessonTitle] = useState('')
  const [lessonKind, setLessonKind] = useState<LessonKind>('cours')
  const [lessonDueDate, setLessonDueDate] = useState(todayStr())
  const [lessonDueTime, setLessonDueTime] = useState('')
  const [lessonNotes, setLessonNotes] = useState('')
  const [lessonStatus, setLessonStatus] = useState<LessonStatus>('a_faire')

  // ---------- Focus ----------
  const [durationMinutes, setDurationMinutes] = useState(25)
  const [customMinutes, setCustomMinutes] = useState('25')
  const [remainingSeconds, setRemainingSeconds] = useState(25 * 60)
  const [focusPhase, setFocusPhase] = useState<FocusPhase>('idle')
  const [focusSaved, setFocusSaved] = useState(false)
  const [todayFocus, setTodayFocus] = useState(0)
  const sessionMinutesRef = useRef(25)
  const focusSavedRef = useRef(false)

  // ---------- Hobbies ----------
  const [habits, setHabits] = useState<Habit[]>([])
  const [habitLogs, setHabitLogs] = useState<HabitLog[]>([])
  const [newHobbyName, setNewHobbyName] = useState('')
  const [newHobbyEmoji, setNewHobbyEmoji] = useState('🎨')

  // ---------- Mood ----------
  const [moodValue, setMoodValue] = useState<number | null>(null)
  const [moodNote, setMoodNote] = useState('')
  const [moodSaved, setMoodSaved] = useState(false)

  // ---------- Places ----------
  const [places, setPlaces] = useState<Place[]>([])
  const [placeSheetOpen, setPlaceSheetOpen] = useState(false)
  const [editingPlace, setEditingPlace] = useState<Place | null>(null)
  const [placeName, setPlaceName] = useState('')
  const [placeKind, setPlaceKind] = useState<PlaceKind>('bibliotheque')
  const [placeAddress, setPlaceAddress] = useState('')
  const [placeNotes, setPlaceNotes] = useState('')
  const [placeRating, setPlaceRating] = useState<number | null>(null)

  // ---------- Progress ----------
  const [progress, setProgress] = useState<ProgressData>({
    tasksDone: 0,
    focusMinutes: 0,
    hobbiesDone: 0,
    moodAvg: null,
  })

  const kindLabel = (kind: LessonKind): string => t(`study.kind.${kind}`)
  const placeKindLabel = (kind: PlaceKind): string => t(`places.kind.${kind}`)
  const statusLabel = (status: LessonStatus): string =>
    status === 'a_faire'
      ? t('study.statusTodo')
      : status === 'en_cours'
        ? t('study.statusDoing')
        : t('study.statusDone')

  const refreshTodayFocus = useCallback(async () => {
    const today = todayStr()
    const sessions = await listFocusSessions(userId, today, today)
    setTodayFocus(sessions.reduce((sum, s) => sum + s.minutes, 0))
  }, [userId])

  const refreshProgress = useCallback(async () => {
    const today = todayStr()
    const weekStart = weekStartStr(today)
    const weekEnd = addDaysStr(weekStart, 6)
    const [tasksWeek, focusWeek, logsWeek, moodsWeek] = await Promise.all([
      listTasks(userId, weekStart, weekEnd),
      listFocusSessions(userId, weekStart, weekEnd),
      listHabitLogs(userId, weekStart, weekEnd),
      listMoods(userId, weekStart, weekEnd),
    ])
    const moodAvg =
      moodsWeek.length > 0
        ? (moodsWeek.reduce((sum, m) => sum + m.mood, 0) / moodsWeek.length).toFixed(1)
        : null
    setProgress({
      tasksDone: tasksWeek.filter((task) => task.done).length,
      focusMinutes: focusWeek.reduce((sum, s) => sum + s.minutes, 0),
      hobbiesDone: logsWeek.filter((log) => log.done).length,
      moodAvg,
    })
  }, [userId])

  const loadAll = useCallback(async () => {
    const today = todayStr()
    const [lessonsData, habitsData, logsData, moodData, placesData] = await Promise.all([
      listLessons(userId, isWorker ? WORKER_KINDS : STUDENT_KINDS),
      listHabits(userId),
      listHabitLogs(userId, today, today),
      getMood(userId, today),
      listPlaces(userId),
    ])
    setLessons(sortLessons(lessonsData))
    setHabits(habitsData)
    setHabitLogs(logsData)
    setMoodValue(moodData ? moodData.mood : null)
    setMoodNote(moodData?.note ?? '')
    setPlaces(placesData)
    await refreshTodayFocus()
    await refreshProgress()
  }, [userId, isWorker, refreshTodayFocus, refreshProgress])

  useEffect(() => {
    setLoadError(false)
    loadAll().catch(() => setLoadError(true))
  }, [loadAll])

  // ---------- Focus timer ----------
  useEffect(() => {
    if (focusPhase !== 'running') return
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => window.clearInterval(id)
  }, [focusPhase])

  useEffect(() => {
    if (focusPhase !== 'running' || remainingSeconds !== 0 || focusSavedRef.current) return
    focusSavedRef.current = true
    setFocusPhase('finished')
    const minutes = sessionMinutesRef.current
    createFocusSession(userId, minutes, null)
      .then(() => {
        setFocusSaved(true)
        return refreshTodayFocus()
      })
      .then(() => refreshProgress())
      .catch(() => setSaveError(true))
  }, [focusPhase, remainingSeconds, userId, refreshTodayFocus, refreshProgress])

  const applyDuration = (minutes: number) => {
    setDurationMinutes(minutes)
    setCustomMinutes(String(minutes))
    if (focusPhase === 'idle' || focusPhase === 'finished') {
      setRemainingSeconds(minutes * 60)
    }
  }

  const handleCustomMinutes = (value: string) => {
    setCustomMinutes(value)
    const parsed = parseInt(value, 10)
    if (!Number.isNaN(parsed)) {
      const clamped = Math.min(480, Math.max(1, parsed))
      setDurationMinutes(clamped)
      if (focusPhase === 'idle' || focusPhase === 'finished') {
        setRemainingSeconds(clamped * 60)
      }
    }
  }

  const startFocus = () => {
    focusSavedRef.current = false
    setFocusSaved(false)
    sessionMinutesRef.current = durationMinutes
    setRemainingSeconds(durationMinutes * 60)
    setFocusPhase('running')
  }

  const stopFocus = () => {
    focusSavedRef.current = false
    setFocusSaved(false)
    setFocusPhase('idle')
    setRemainingSeconds(durationMinutes * 60)
  }

  // ---------- Lessons ----------
  const openNewLesson = () => {
    setEditingLesson(null)
    setLessonSubject('')
    setLessonTitle('')
    setLessonKind(kinds[0] ?? 'cours')
    setLessonDueDate(todayStr())
    setLessonDueTime('')
    setLessonNotes('')
    setLessonStatus('a_faire')
    setLessonSheetOpen(true)
  }

  const openEditLesson = (lesson: Lesson) => {
    setEditingLesson(lesson)
    setLessonSubject(lesson.subject)
    setLessonTitle(lesson.title)
    setLessonKind(lesson.kind)
    setLessonDueDate(lesson.due_date)
    setLessonDueTime(lesson.due_time ?? '')
    setLessonNotes(lesson.notes ?? '')
    setLessonStatus(lesson.status)
    setLessonSheetOpen(true)
  }

  const saveLesson = async () => {
    if (!lessonSubject.trim() || !lessonTitle.trim() || !lessonDueDate) return
    setSaveError(false)
    try {
      const input = {
        subject: lessonSubject.trim(),
        title: lessonTitle.trim(),
        kind: lessonKind,
        due_date: lessonDueDate,
        due_time: lessonDueTime || null,
        notes: lessonNotes,
        status: lessonStatus,
      }
      if (editingLesson) {
        const updated = await updateLesson(editingLesson.id, input)
        setLessons((prev) => sortLessons(prev.map((l) => (l.id === updated.id ? updated : l))))
      } else {
        const created = await createLesson(userId, input)
        setLessons((prev) => sortLessons([...prev, created]))
      }
      setLessonSheetOpen(false)
    } catch {
      setSaveError(true)
    }
  }

  const cycleLessonStatus = async (lesson: Lesson) => {
    const next: LessonStatus =
      lesson.status === 'a_faire' ? 'en_cours' : lesson.status === 'en_cours' ? 'termine' : 'a_faire'
    setSaveError(false)
    try {
      const updated = await updateLesson(lesson.id, { status: next })
      setLessons((prev) => prev.map((l) => (l.id === updated.id ? updated : l)))
    } catch {
      setSaveError(true)
    }
  }

  const removeLesson = async (lesson: Lesson) => {
    if (!window.confirm(t('common.confirmDelete'))) return
    setSaveError(false)
    try {
      await deleteLesson(lesson.id)
      setLessons((prev) => prev.filter((l) => l.id !== lesson.id))
    } catch {
      setSaveError(true)
    }
  }

  // ---------- Hobbies ----------
  const isHabitDoneToday = (habitId: number): boolean =>
    habitLogs.some((log) => log.habit_id === habitId && log.done)

  const toggleHobby = async (habit: Habit) => {
    const nextDone = !isHabitDoneToday(habit.id)
    setSaveError(false)
    try {
      const today = todayStr()
      await setHabitDone(userId, habit.id, today, nextDone)
      setHabitLogs(await listHabitLogs(userId, today, today))
      void refreshProgress()
    } catch {
      setSaveError(true)
    }
  }

  const addHobby = async () => {
    if (!newHobbyName.trim()) return
    setSaveError(false)
    try {
      const created = await createHabit(userId, newHobbyName.trim(), newHobbyEmoji)
      setHabits((prev) => [...prev, created])
      setNewHobbyName('')
    } catch {
      setSaveError(true)
    }
  }

  const removeHobby = async (habit: Habit) => {
    if (!window.confirm(t('common.confirmDelete'))) return
    setSaveError(false)
    try {
      await deleteHabit(habit.id)
      setHabits((prev) => prev.filter((h) => h.id !== habit.id))
      setHabitLogs((prev) => prev.filter((l) => l.habit_id !== habit.id))
      void refreshProgress()
    } catch {
      setSaveError(true)
    }
  }

  // ---------- Mood ----------
  const saveMood = async (value: number) => {
    setMoodValue(value)
    setMoodSaved(false)
    setSaveError(false)
    try {
      await setMood(userId, todayStr(), value, moodNote)
      setMoodSaved(true)
      void refreshProgress()
    } catch {
      setSaveError(true)
    }
  }

  // ---------- Places ----------
  const openNewPlace = () => {
    setEditingPlace(null)
    setPlaceName('')
    setPlaceKind('bibliotheque')
    setPlaceAddress('')
    setPlaceNotes('')
    setPlaceRating(null)
    setPlaceSheetOpen(true)
  }

  const openEditPlace = (place: Place) => {
    setEditingPlace(place)
    setPlaceName(place.name)
    setPlaceKind(place.kind)
    setPlaceAddress(place.address ?? '')
    setPlaceNotes(place.notes ?? '')
    setPlaceRating(place.rating)
    setPlaceSheetOpen(true)
  }

  const savePlace = async () => {
    if (!placeName.trim()) return
    setSaveError(false)
    try {
      const input = {
        name: placeName.trim(),
        kind: placeKind,
        address: placeAddress,
        notes: placeNotes,
        rating: placeRating,
      }
      if (editingPlace) {
        const updated = await updatePlace(editingPlace.id, input)
        setPlaces((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      } else {
        const created = await createPlace(userId, input)
        setPlaces((prev) => [...prev, created])
      }
      setPlaceSheetOpen(false)
    } catch {
      setSaveError(true)
    }
  }

  const removePlace = async (place: Place) => {
    if (!window.confirm(t('common.confirmDelete'))) return
    setSaveError(false)
    try {
      await deletePlace(place.id)
      setPlaces((prev) => prev.filter((p) => p.id !== place.id))
    } catch {
      setSaveError(true)
    }
  }

  // ---------- Derived ----------
  const today = todayStr()
  const examsSoon = lessons.filter(
    (l) =>
      l.kind === 'examen' && l.due_date >= today && l.due_date <= addDaysStr(today, 14),
  )
  const hasProgressData =
    progress.tasksDone > 0 ||
    progress.focusMinutes > 0 ||
    progress.hobbiesDone > 0 ||
    progress.moodAvg !== null
  const focusRunning = focusPhase === 'running'
  const focusPaused = focusPhase === 'paused'

  return (
    <div>
      <h1 className="section-title">
        {isWorker ? t('study.workTitle') : t('study.title')}
      </h1>

      {loadError && <div className="error-box">{t('common.loadError')}</div>}
      {saveError && <div className="error-box">{t('common.saveError')}</div>}

      {/* 1. Lessons organiser */}
      <section className="card" aria-label={t('study.lessons')}>
        <div className="row-between">
          <h2>{t('study.lessons')}</h2>
          <button
            type="button"
            className="btn secondary"
            style={{ width: 'auto' }}
            onClick={openNewLesson}
          >
            {t('study.addLesson')}
          </button>
        </div>

        {examsSoon.length > 0 && (
          <p className="info-box">
            {t('study.examsSoon')}:{' '}
            {examsSoon.map((exam) => `${exam.title} — ${exam.due_date}`).join(', ')}
          </p>
        )}

        {lessons.length === 0 ? (
          <p className="muted">{t('study.noLessons')}</p>
        ) : (
          lessons.map((lesson) => (
            <div key={lesson.id} className="task-row">
              <button
                type="button"
                className={`task-check${lesson.status === 'termine' ? ' done' : ''}`}
                onClick={() => void cycleLessonStatus(lesson)}
                aria-label={statusLabel(lesson.status)}
              >
                {lesson.status === 'termine' ? '✓' : ''}
              </button>
              <div className="task-body">
                <div className={`task-title${lesson.status === 'termine' ? ' done' : ''}`}>
                  {lesson.title}
                </div>
                <div className="task-meta">
                  <span>{lesson.subject}</span>
                  <span>{kindLabel(lesson.kind)}</span>
                  <span>
                    {lesson.due_date}
                    {lesson.due_time ? ` ${lesson.due_time}` : ''}
                  </span>
                  <span>{statusLabel(lesson.status)}</span>
                </div>
                {lesson.notes && <div className="task-notes">{lesson.notes}</div>}
              </div>
              <div className="task-actions">
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => openEditLesson(lesson)}
                  aria-label={t('common.edit')}
                >
                  ✎
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => void removeLesson(lesson)}
                  aria-label={t('common.delete')}
                >
                  🗑
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      {/* 2. AI Study / Work Assistant */}
      <StudyAssistant
        userId={userId}
        profileType={profileType}
        lessons={lessons}
        onSummarySaved={() => void loadAll()}
      />

      {/* 3. Focus Mode */}
      <section className="card" aria-label={t('focus.title')}>
        <h2>{t('focus.title')}</h2>
        <div className="focus-circle-wrap">
          <div className="focus-circle">
            <span className="focus-time">{formatSeconds(remainingSeconds)}</span>
            <span className="focus-state">
              {focusPhase === 'idle' || focusPhase === 'finished'
                ? t('focus.ready')
                : focusPaused
                  ? t('focus.pause')
                  : `${sessionMinutesRef.current} ${t('focus.min')}`}
            </span>
          </div>
        </div>

        <div className="focus-presets">
          {FOCUS_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={durationMinutes === preset ? 'selected' : ''}
              disabled={focusRunning}
              onClick={() => applyDuration(preset)}
            >
              {preset} {t('focus.min')}
            </button>
          ))}
        </div>

        <div className="field">
          <label htmlFor="focus-custom">{t('focus.customMinutes')}</label>
          <input
            id="focus-custom"
            className="text-input"
            type="number"
            min={1}
            max={480}
            value={customMinutes}
            disabled={focusRunning}
            onChange={(e) => handleCustomMinutes(e.target.value)}
          />
        </div>

        {focusPhase === 'finished' && (
          <div className="success-box">
            {t('focus.finished')}
            {focusSaved ? ` ${t('focus.sessionSaved')}` : ''}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          {focusRunning ? (
            <button type="button" className="btn" onClick={() => setFocusPhase('paused')}>
              {t('focus.pause')}
            </button>
          ) : focusPaused ? (
            <button type="button" className="btn" onClick={() => setFocusPhase('running')}>
              {t('focus.resume')}
            </button>
          ) : (
            <button type="button" className="btn" onClick={startFocus}>
              {t('focus.start')}
            </button>
          )}
          {(focusRunning || focusPaused) && (
            <button type="button" className="btn secondary" onClick={stopFocus}>
              {t('focus.stop')}
            </button>
          )}
        </div>

        <p className="muted mt-8">
          {t('focus.todayTotal')}: {todayFocus} {t('focus.min')}
        </p>
      </section>

      {/* 4. Hobbies */}
      <section className="card" aria-label={t('hobbies.title')}>
        <h2>{t('hobbies.title')}</h2>
        {habits.length === 0 ? (
          <p className="muted">{t('hobbies.noHobbies')}</p>
        ) : (
          habits.map((habit) => {
            const done = isHabitDoneToday(habit.id)
            return (
              <div key={habit.id} className="task-row">
                <button
                  type="button"
                  className={`task-check${done ? ' done' : ''}`}
                  onClick={() => void toggleHobby(habit)}
                  aria-label={done ? t('hobbies.doneToday') : habit.name}
                >
                  {done ? '✓' : ''}
                </button>
                <div className="task-body">
                  <div className={`task-title${done ? ' done' : ''}`}>
                    {habit.emoji ? `${habit.emoji} ` : ''}
                    {habit.name}
                  </div>
                  {done && (
                    <div className="task-meta">
                      <span className="chip">{t('hobbies.doneToday')}</span>
                    </div>
                  )}
                </div>
                <div className="task-actions">
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => void removeHobby(habit)}
                    aria-label={t('common.delete')}
                  >
                    🗑
                  </button>
                </div>
              </div>
            )
          })
        )}

        <div className="field mt-16">
          <label htmlFor="hobby-name">{t('hobbies.name')}</label>
          <input
            id="hobby-name"
            className="text-input"
            type="text"
            value={newHobbyName}
            onChange={(e) => setNewHobbyName(e.target.value)}
          />
        </div>
        <div className="field">
          <label>{t('hobbies.emoji')}</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {EMOJI_OPTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="mini-btn"
                style={{
                  fontSize: 24,
                  border: newHobbyEmoji === emoji ? '2px solid var(--accent)' : '1px solid var(--border)',
                  borderRadius: 12,
                  background: newHobbyEmoji === emoji ? 'var(--c-pale)' : 'var(--surface)',
                }}
                onClick={() => setNewHobbyEmoji(emoji)}
                aria-label={emoji}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className="btn secondary"
          disabled={!newHobbyName.trim()}
          onClick={() => void addHobby()}
        >
          {t('hobbies.add')}
        </button>
      </section>

      {/* 5. Mood */}
      <section className="card" aria-label={t('mood.title')}>
        <h2>{t('mood.title')}</h2>
        <p>{t('mood.howAreYou')}</p>
        <div className="mood-row">
          {MOOD_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`mood-btn${moodValue === option.value ? ' selected' : ''}`}
              onClick={() => void saveMood(option.value)}
            >
              {option.emoji}
              <small>{t(option.key)}</small>
            </button>
          ))}
        </div>
        <div className="field mt-16">
          <label htmlFor="mood-note">{t('mood.note')}</label>
          <input
            id="mood-note"
            className="text-input"
            type="text"
            value={moodNote}
            onChange={(e) => {
              setMoodNote(e.target.value)
              setMoodSaved(false)
            }}
          />
        </div>
        <button
          type="button"
          className="btn secondary"
          disabled={moodValue === null}
          onClick={() => {
            if (moodValue !== null) void saveMood(moodValue)
          }}
        >
          {t('common.save')}
        </button>
        {moodSaved && <p className="success-box mt-8">{t('mood.saved')}</p>}
      </section>

      {/* 6. Places */}
      <section className="card" aria-label={t('places.title')}>
        <div className="row-between">
          <h2>{t('places.title')}</h2>
          <button
            type="button"
            className="btn secondary"
            style={{ width: 'auto' }}
            onClick={openNewPlace}
          >
            {t('places.add')}
          </button>
        </div>
        {places.length === 0 ? (
          <p className="muted">{t('places.noPlaces')}</p>
        ) : (
          places.map((place) => (
            <div key={place.id} className="task-row">
              <div className="task-body">
                <div className="task-title">{place.name}</div>
                <div className="task-meta">
                  <span>{placeKindLabel(place.kind)}</span>
                  {place.rating !== null && (
                    <span>
                      {'★'.repeat(place.rating)}
                      {'☆'.repeat(5 - place.rating)}
                    </span>
                  )}
                </div>
                {place.address && <div className="task-notes">{place.address}</div>}
                {place.notes && <div className="task-notes">{place.notes}</div>}
              </div>
              <div className="task-actions">
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => openEditPlace(place)}
                  aria-label={t('common.edit')}
                >
                  ✎
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => void removePlace(place)}
                  aria-label={t('common.delete')}
                >
                  🗑
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      {/* 7. Progress Report */}
      <section className="card" aria-label={t('progress.title')}>
        <h2>{t('progress.title')}</h2>
        <p className="muted">{t('progress.thisWeek')}</p>
        {hasProgressData ? (
          <div className="progress-grid">
            <div className="stat-box">
              <div className="stat-num">{progress.tasksDone}</div>
              <div className="stat-label">{t('progress.tasksDone')}</div>
            </div>
            <div className="stat-box">
              <div className="stat-num">{progress.focusMinutes}</div>
              <div className="stat-label">{t('progress.focusMinutes')}</div>
            </div>
            <div className="stat-box">
              <div className="stat-num">{progress.hobbiesDone}</div>
              <div className="stat-label">{t('progress.hobbiesDone')}</div>
            </div>
            <div className="stat-box">
              <div className="stat-num">{progress.moodAvg ?? '–'}</div>
              <div className="stat-label">{t('progress.moodAvg')}</div>
            </div>
          </div>
        ) : (
          <p className="muted">{t('progress.noData')}</p>
        )}
      </section>

      {/* Lesson bottom sheet */}
      {lessonSheetOpen && (
        <div className="sheet-backdrop" onClick={() => setLessonSheetOpen(false)}>
          <div
            className="sheet"
            role="dialog"
            aria-label={editingLesson ? t('study.editLesson') : t('study.newLesson')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drag-handle" />
            <h2>{editingLesson ? t('study.editLesson') : t('study.newLesson')}</h2>
            <div className="field">
              <label htmlFor="lesson-subject">{t('study.subject')}</label>
              <input
                id="lesson-subject"
                className="text-input"
                type="text"
                value={lessonSubject}
                onChange={(e) => setLessonSubject(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lesson-title">{t('study.lessonTitle')}</label>
              <input
                id="lesson-title"
                className="text-input"
                type="text"
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lesson-kind">{t('study.kind')}</label>
              <select
                id="lesson-kind"
                className="text-input"
                value={lessonKind}
                onChange={(e) => setLessonKind(e.target.value as LessonKind)}
              >
                {kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {kindLabel(kind)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="lesson-due-date">{t('study.dueDate')}</label>
              <input
                id="lesson-due-date"
                className="text-input"
                type="date"
                value={lessonDueDate}
                onChange={(e) => setLessonDueDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lesson-due-time">{t('study.dueTime')}</label>
              <input
                id="lesson-due-time"
                className="text-input"
                type="time"
                value={lessonDueTime}
                onChange={(e) => setLessonDueTime(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lesson-status">{t('study.status')}</label>
              <select
                id="lesson-status"
                className="text-input"
                value={lessonStatus}
                onChange={(e) => setLessonStatus(e.target.value as LessonStatus)}
              >
                <option value="a_faire">{t('study.statusTodo')}</option>
                <option value="en_cours">{t('study.statusDoing')}</option>
                <option value="termine">{t('study.statusDone')}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="lesson-notes">{t('places.notes')}</label>
              <textarea
                id="lesson-notes"
                className="text-input"
                value={lessonNotes}
                onChange={(e) => setLessonNotes(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn"
              disabled={!lessonSubject.trim() || !lessonTitle.trim() || !lessonDueDate}
              onClick={() => void saveLesson()}
            >
              {t('common.save')}
            </button>
            <button
              type="button"
              className="btn secondary mt-8"
              onClick={() => setLessonSheetOpen(false)}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Place bottom sheet */}
      {placeSheetOpen && (
        <div className="sheet-backdrop" onClick={() => setPlaceSheetOpen(false)}>
          <div
            className="sheet"
            role="dialog"
            aria-label={t('places.title')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drag-handle" />
            <h2>{editingPlace ? t('common.edit') : t('places.add')}</h2>
            <div className="field">
              <label htmlFor="place-name">{t('places.name')}</label>
              <input
                id="place-name"
                className="text-input"
                type="text"
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="place-kind">{t('places.kind')}</label>
              <select
                id="place-kind"
                className="text-input"
                value={placeKind}
                onChange={(e) => setPlaceKind(e.target.value as PlaceKind)}
              >
                {PLACE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {placeKindLabel(kind)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="place-address">{t('places.address')}</label>
              <input
                id="place-address"
                className="text-input"
                type="text"
                value={placeAddress}
                onChange={(e) => setPlaceAddress(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="place-notes">{t('places.notes')}</label>
              <textarea
                id="place-notes"
                className="text-input"
                value={placeNotes}
                onChange={(e) => setPlaceNotes(e.target.value)}
              />
            </div>
            <div className="field">
              <label>{t('places.rating')}</label>
              <div className="stars">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    className={placeRating !== null && placeRating >= star ? 'on' : ''}
                    onClick={() => setPlaceRating(star)}
                    aria-label={`${star} / 5`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              className="btn"
              disabled={!placeName.trim()}
              onClick={() => void savePlace()}
            >
              {t('common.save')}
            </button>
            <button
              type="button"
              className="btn secondary mt-8"
              onClick={() => setPlaceSheetOpen(false)}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
