// Timora data layer — Supabase access for the core tabs (phase 2).
// All access goes through the existing client with per-user RLS; the
// service-role key is never used here.
//
// REMINDER TIME: the schema file's `tasks` table has NO `reminder_time`
// column, and no migration adds one (verified 2026-12-09). The live app's
// single "Reminder time" is therefore `tasks.start_time`: one time per
// task, notification exactly at that time, no 15-minutes-before. The
// form exposes a single "Reminder time" field which writes start_time;
// end_time stays an optional separate field. If a `reminder_time` column
// is ever added to the live DB, switch `reminderTimeOf` / writes here.

import { supabase } from './supabase'
import {
  levelFromPoints,
  pointsFromCounts,
  type OwnerCounts,
} from './points'

export function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

// ---------- Date helpers (local time, YYYY-MM-DD) ----------

export function localDateStr(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayStr(): string {
  return localDateStr(new Date())
}

export function addDaysStr(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return localDateStr(dt)
}

/** Monday of the week containing dateStr. */
export function weekStartStr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  const dow = (dt.getDay() + 6) % 7 // Mon = 0
  return addDaysStr(dateStr, -dow)
}

/** "HH:MM" 24h local time, or null. */
export function nowTimeStr(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60) % 24
  const m = totalMinutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}

// ---------- Tasks ----------

export type TaskCategory = 'etude' | 'travail' | 'personnel' | 'loisir' | 'repos' | 'autre'
export type TaskPriority = 'haute' | 'moyenne' | 'basse'
export type TaskSource = 'manuel' | 'ia'

export interface Task {
  id: number
  user_id: string
  title: string
  category: TaskCategory
  date: string
  start_time: string | null
  end_time: string | null
  priority: TaskPriority
  notes: string | null
  done: boolean
  source: TaskSource
  created_at: string
  updated_at: string
}

export interface TaskInput {
  title: string
  category: TaskCategory
  date: string
  /** Single reminder time — stored as start_time (see header note). */
  reminderTime: string | null
  endTime?: string | null
  priority: TaskPriority
  notes?: string
  source?: TaskSource
}

/** The single reminder time of a task (its start time). */
export function reminderTimeOf(task: Task): string | null {
  return task.start_time
}

export async function listTasks(userId: string, from: string, to: string): Promise<Task[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('tasks')
    .select('*')
    .eq('user_id', userId)
    .gte('date', from)
    .lte('date', to)
    .order('date', { ascending: true })
    .order('start_time', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Task[]
}

export async function listTasksForDay(userId: string, date: string): Promise<Task[]> {
  return listTasks(userId, date, date)
}

export async function countRemainingToday(userId: string, date: string): Promise<number> {
  const client = requireClient()
  const { count, error } = await client
    .from('tasks')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('date', date)
    .eq('done', false)
  if (error) throw error
  return count ?? 0
}

export async function createTask(userId: string, input: TaskInput): Promise<Task> {
  const client = requireClient()
  const { data, error } = await client
    .from('tasks')
    .insert({
      user_id: userId,
      title: input.title.trim(),
      category: input.category,
      date: input.date,
      start_time: input.reminderTime,
      end_time: input.endTime ?? null,
      priority: input.priority,
      notes: input.notes?.trim() ? input.notes.trim() : null,
      source: input.source ?? 'manuel',
    })
    .select()
    .single()
  if (error) throw error
  return data as Task
}

export async function updateTask(
  id: number,
  patch: Partial<Omit<TaskInput, 'source'>> & { done?: boolean },
): Promise<Task> {
  const client = requireClient()
  const row: Record<string, unknown> = {}
  if (patch.title !== undefined) row.title = patch.title.trim()
  if (patch.category !== undefined) row.category = patch.category
  if (patch.date !== undefined) row.date = patch.date
  if (patch.reminderTime !== undefined) row.start_time = patch.reminderTime
  if (patch.endTime !== undefined) row.end_time = patch.endTime
  if (patch.priority !== undefined) row.priority = patch.priority
  if (patch.notes !== undefined) row.notes = patch.notes?.trim() ? patch.notes.trim() : null
  if (patch.done !== undefined) row.done = patch.done
  const { data, error } = await client
    .from('tasks')
    .update(row)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as Task
}

export async function deleteTask(id: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('tasks').delete().eq('id', id)
  if (error) throw error
}

// ---------- Lessons (Study / Work organiser) ----------

export type LessonKind =
  | 'cours'
  | 'resume'
  | 'revision'
  | 'devoir'
  | 'examen'
  | 'reunion'
  | 'projet'
  | 'tache'
export type LessonStatus = 'a_faire' | 'en_cours' | 'termine'

export interface Lesson {
  id: number
  user_id: string
  subject: string
  title: string
  kind: LessonKind
  due_date: string
  due_time: string | null
  notes: string | null
  status: LessonStatus
  created_at: string
  updated_at: string
}

export interface LessonInput {
  subject: string
  title: string
  kind: LessonKind
  due_date: string
  due_time?: string | null
  notes?: string
  status?: LessonStatus
}

export const STUDENT_KINDS: LessonKind[] = ['cours', 'resume', 'revision', 'devoir', 'examen']
export const WORKER_KINDS: LessonKind[] = ['reunion', 'projet', 'tache']

export async function listLessons(userId: string, kinds?: LessonKind[]): Promise<Lesson[]> {
  const client = requireClient()
  let q = client
    .from('lessons')
    .select('*')
    .eq('user_id', userId)
    .order('due_date', { ascending: true })
    .order('due_time', { ascending: true, nullsFirst: false })
  if (kinds && kinds.length > 0) q = q.in('kind', kinds)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as Lesson[]
}

export async function createLesson(userId: string, input: LessonInput): Promise<Lesson> {
  const client = requireClient()
  const { data, error } = await client
    .from('lessons')
    .insert({
      user_id: userId,
      subject: input.subject.trim(),
      title: input.title.trim(),
      kind: input.kind,
      due_date: input.due_date,
      due_time: input.due_time ?? null,
      notes: input.notes?.trim() ? input.notes.trim() : null,
      status: input.status ?? 'a_faire',
    })
    .select()
    .single()
  if (error) throw error
  return data as Lesson
}

export async function updateLesson(id: number, patch: Partial<LessonInput>): Promise<Lesson> {
  const client = requireClient()
  const row: Record<string, unknown> = {}
  if (patch.subject !== undefined) row.subject = patch.subject.trim()
  if (patch.title !== undefined) row.title = patch.title.trim()
  if (patch.kind !== undefined) row.kind = patch.kind
  if (patch.due_date !== undefined) row.due_date = patch.due_date
  if (patch.due_time !== undefined) row.due_time = patch.due_time
  if (patch.notes !== undefined) row.notes = patch.notes?.trim() ? patch.notes.trim() : null
  if (patch.status !== undefined) row.status = patch.status
  const { data, error } = await client
    .from('lessons')
    .update(row)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as Lesson
}

export async function deleteLesson(id: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('lessons').delete().eq('id', id)
  if (error) throw error
}

// ---------- Hobbies (habits) ----------

export interface Habit {
  id: number
  user_id: string
  name: string
  emoji: string | null
  created_at: string
}

export interface HabitLog {
  id: number
  habit_id: number
  user_id: string
  date: string
  done: boolean
}

export async function listHabits(userId: string): Promise<Habit[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('habits')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Habit[]
}

export async function createHabit(
  userId: string,
  name: string,
  emoji: string | null,
): Promise<Habit> {
  const client = requireClient()
  const { data, error } = await client
    .from('habits')
    .insert({ user_id: userId, name: name.trim(), emoji })
    .select()
    .single()
  if (error) throw error
  return data as Habit
}

export async function deleteHabit(id: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('habits').delete().eq('id', id)
  if (error) throw error
}

export async function listHabitLogs(
  userId: string,
  from: string,
  to: string,
): Promise<HabitLog[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('habit_logs')
    .select('*')
    .eq('user_id', userId)
    .gte('date', from)
    .lte('date', to)
  if (error) throw error
  return (data ?? []) as HabitLog[]
}

export async function setHabitDone(
  userId: string,
  habitId: number,
  date: string,
  done: boolean,
): Promise<void> {
  const client = requireClient()
  if (!done) {
    const { error } = await client
      .from('habit_logs')
      .delete()
      .eq('habit_id', habitId)
      .eq('date', date)
    if (error) throw error
    return
  }
  const { error } = await client
    .from('habit_logs')
    .upsert(
      { habit_id: habitId, user_id: userId, date, done: true },
      { onConflict: 'habit_id,date' },
    )
  if (error) throw error
}

// ---------- Mood (one per day) ----------

export interface MoodRow {
  id: number
  user_id: string
  date: string
  mood: number
  note: string | null
}

export async function getMood(userId: string, date: string): Promise<MoodRow | null> {
  const client = requireClient()
  const { data, error } = await client
    .from('moods')
    .select('*')
    .eq('user_id', userId)
    .eq('date', date)
    .maybeSingle()
  if (error) throw error
  return (data as MoodRow | null) ?? null
}

export async function setMood(
  userId: string,
  date: string,
  mood: number,
  note: string | null,
): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('moods')
    .upsert(
      { user_id: userId, date, mood, note: note?.trim() ? note.trim() : null },
      { onConflict: 'user_id,date' },
    )
  if (error) throw error
}

export async function listMoods(userId: string, from: string, to: string): Promise<MoodRow[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('moods')
    .select('*')
    .eq('user_id', userId)
    .gte('date', from)
    .lte('date', to)
    .order('date', { ascending: true })
  if (error) throw error
  return (data ?? []) as MoodRow[]
}

// ---------- Places ----------

export type PlaceKind =
  | 'bibliotheque'
  | 'cafe'
  | 'maison'
  | 'ecole'
  | 'parc'
  | 'bureau'
  | 'coworking'
  | 'autre'

export interface Place {
  id: number
  user_id: string
  name: string
  kind: PlaceKind
  address: string | null
  notes: string | null
  rating: number | null
  created_at: string
  updated_at: string
}

export interface PlaceInput {
  name: string
  kind: PlaceKind
  address?: string
  notes?: string
  rating?: number | null
}

export async function listPlaces(userId: string): Promise<Place[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('places')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Place[]
}

export async function createPlace(userId: string, input: PlaceInput): Promise<Place> {
  const client = requireClient()
  const { data, error } = await client
    .from('places')
    .insert({
      user_id: userId,
      name: input.name.trim(),
      kind: input.kind,
      address: input.address?.trim() ? input.address.trim() : null,
      notes: input.notes?.trim() ? input.notes.trim() : null,
      rating: input.rating ?? null,
    })
    .select()
    .single()
  if (error) throw error
  return data as Place
}

export async function updatePlace(id: number, patch: Partial<PlaceInput>): Promise<Place> {
  const client = requireClient()
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.kind !== undefined) row.kind = patch.kind
  if (patch.address !== undefined)
    row.address = patch.address?.trim() ? patch.address.trim() : null
  if (patch.notes !== undefined) row.notes = patch.notes?.trim() ? patch.notes.trim() : null
  if (patch.rating !== undefined) row.rating = patch.rating
  const { data, error } = await client
    .from('places')
    .update(row)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as Place
}

export async function deletePlace(id: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('places').delete().eq('id', id)
  if (error) throw error
}

// ---------- Focus sessions ----------

export interface FocusSession {
  id: number
  user_id: string
  minutes: number
  label: string | null
  session_date: string
}

export async function createFocusSession(
  userId: string,
  minutes: number,
  label: string | null,
): Promise<FocusSession> {
  const client = requireClient()
  const { data, error } = await client
    .from('focus_sessions')
    .insert({
      user_id: userId,
      minutes,
      label,
      session_date: todayStr(),
    })
    .select()
    .single()
  if (error) throw error
  return data as FocusSession
}

export async function listFocusSessions(
  userId: string,
  from: string,
  to: string,
): Promise<FocusSession[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('focus_sessions')
    .select('*')
    .eq('user_id', userId)
    .gte('session_date', from)
    .lte('session_date', to)
    .order('session_date', { ascending: true })
  if (error) throw error
  return (data ?? []) as FocusSession[]
}

// ---------- Snoozed reminders ----------

export interface SnoozedReminder {
  id: number
  user_id: string
  task_id: number
  snoozed_until: string
}

export async function listSnoozes(userId: string): Promise<SnoozedReminder[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('snoozed_reminders')
    .select('*')
    .eq('user_id', userId)
    .order('snoozed_until', { ascending: true })
  if (error) throw error
  return (data ?? []) as SnoozedReminder[]
}

export async function snoozeTask(
  userId: string,
  taskId: number,
  minutesFromNow: number,
): Promise<void> {
  const client = requireClient()
  const until = new Date(Date.now() + minutesFromNow * 60_000).toISOString()
  // One snooze per task: clear any previous one first.
  await client.from('snoozed_reminders').delete().eq('task_id', taskId)
  const { error } = await client
    .from('snoozed_reminders')
    .insert({ user_id: userId, task_id: taskId, snoozed_until: until })
  if (error) throw error
}

export async function clearSnoozeForTask(userId: string, taskId: number): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('snoozed_reminders')
    .delete()
    .eq('user_id', userId)
    .eq('task_id', taskId)
  if (error) throw error
}

// ---------- Routine Intelligente: apply AI blocks as tasks ----------

export type RoutineBlockCategory = 'study' | 'work' | 'personal' | 'leisure' | 'rest'

export interface RoutineBlock {
  title: string
  reminder_time: string // "HH:MM" — block start time
  durationMinutes: number
  category: RoutineBlockCategory
  note?: string
}

const BLOCK_CATEGORY_TO_TASK: Record<RoutineBlockCategory, TaskCategory> = {
  study: 'etude',
  work: 'travail',
  personal: 'personnel',
  leisure: 'loisir',
  rest: 'repos',
}

/** Insert approved routine blocks as tasks with source 'ia'. */
export async function applyRoutineBlocks(
  userId: string,
  date: string,
  blocks: RoutineBlock[],
): Promise<Task[]> {
  const client = requireClient()
  const rows = blocks.map((b) => ({
    user_id: userId,
    title: b.title,
    category: BLOCK_CATEGORY_TO_TASK[b.category] ?? 'autre',
    date,
    start_time: b.reminder_time,
    end_time: minutesToTime(timeToMinutes(b.reminder_time) + b.durationMinutes),
    priority: 'moyenne' as TaskPriority,
    notes: b.note ?? null,
    source: 'ia' as TaskSource,
  }))
  const { data, error } = await client.from('tasks').insert(rows).select()
  if (error) throw error
  return (data ?? []) as Task[]
}

// ---------- AI Chat (ai_chat_messages) ----------

export type AiChatRole = 'user' | 'assistant'

export interface AiChatMessage {
  id: number
  user_id: string
  role: AiChatRole
  text: string
  detected_lang: 'en' | 'fr' | 'ar' | 'darija' | 'auto' | null
  created_at: string
}

export async function listAiChatMessages(userId: string): Promise<AiChatMessage[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('ai_chat_messages')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
  if (error) throw error
  return (data ?? []) as AiChatMessage[]
}

export async function insertAiChatMessage(
  userId: string,
  role: AiChatRole,
  text: string,
  detectedLang: 'en' | 'fr' | 'ar' | 'darija' | 'auto',
): Promise<AiChatMessage> {
  const client = requireClient()
  const { data, error } = await client
    .from('ai_chat_messages')
    .insert({ user_id: userId, role, text, detected_lang: detectedLang })
    .select()
    .single()
  if (error) throw error
  return data as AiChatMessage
}

export async function deleteAiChatMessages(userId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client
    .from('ai_chat_messages')
    .delete()
    .eq('user_id', userId)
  if (error) throw error
}

// ---------- AI Chat context (real user data for chatWithAi) ----------
//
// Points and level are NOT included: the points formula / level
// thresholds are undefined in the sources (spec §11.6), so the app must
// not invent them. The context carries what is computable today:
// tasks, lessons/exams, hobbies, mood and focus minutes.

export interface ChatContext {
  today: string
  tasksToday: { title: string; done: boolean; time: string | null }[]
  tasksDoneToday: number
  upcomingLessons: { title: string; subject: string; kind: string; due_date: string }[]
  upcomingExams: { title: string; subject: string; due_date: string }[]
  hobbies: { name: string; doneToday: boolean }[]
  moodToday: number | null
  focusMinutesWeek: number
  hobbiesDoneWeek: number
  points: number
  level: number
}

export async function getChatContext(userId: string): Promise<ChatContext> {
  const today = todayStr()
  const weekStart = weekStartStr(today)
  const weekEnd = addDaysStr(weekStart, 6)
  const [tasks, lessons, habits, logsToday, logsWeek, mood, focus, ownerPoints] = await Promise.all([
    listTasksForDay(userId, today),
    listLessons(userId),
    listHabits(userId),
    listHabitLogs(userId, today, today),
    listHabitLogs(userId, weekStart, weekEnd),
    getMood(userId, today),
    listFocusSessions(userId, weekStart, weekEnd),
    getOwnerPoints(userId),
  ])
  const upcoming = lessons
    .filter((l) => l.due_date >= today && l.status !== 'termine')
    .slice(0, 8)
  return {
    today,
    tasksToday: tasks.map((t) => ({ title: t.title, done: t.done, time: t.start_time })),
    tasksDoneToday: tasks.filter((t) => t.done).length,
    upcomingLessons: upcoming.map((l) => ({
      title: l.title,
      subject: l.subject,
      kind: l.kind,
      due_date: l.due_date,
    })),
    upcomingExams: upcoming
      .filter((l) => l.kind === 'examen')
      .slice(0, 5)
      .map((l) => ({ title: l.title, subject: l.subject, due_date: l.due_date })),
    hobbies: habits.map((h) => ({
      name: h.name,
      doneToday: logsToday.some((log) => log.habit_id === h.id && log.done),
    })),
    moodToday: mood?.mood ?? null,
    focusMinutesWeek: focus.reduce((sum, s) => sum + s.minutes, 0),
    hobbiesDoneWeek: logsWeek.filter((log) => log.done).length,
    points: ownerPoints.points,
    level: ownerPoints.level,
  }
}

// ---------- Points & Leaderboard ----------

export interface OwnerPoints {
  points: number
  weeklyPoints: number
  level: number
  counts: OwnerCounts
  weeklyCounts: OwnerCounts
}

/**
 * The owner's live points, computed from real data (confirmed formula
 * 2026-12-10: task done 10, focus session 15, lesson done 10, hobby done 5).
 * Count-only queries: no rows are transferred. Weekly points cover the
 * current week (Monday–Sunday). Lessons have no completion date, so the
 * weekly lesson count uses updated_at within the week as the closest proxy.
 */
export async function getOwnerPoints(userId: string): Promise<OwnerPoints> {
  const client = requireClient()
  const weekStart = weekStartStr(todayStr())
  // Count-only queries: no rows are transferred.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const count = async (table: string, build: (q: any) => any): Promise<number> => {
    const { count: n, error } = await build(
      client
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId),
    )
    if (error) throw error
    return n ?? 0
  }
  const [
    tasksDone,
    focusSessions,
    lessonsDone,
    hobbiesDone,
    tasksDoneWeek,
    focusSessionsWeek,
    hobbiesDoneWeek,
    lessonsDoneWeek,
  ] = await Promise.all([
    count('tasks', (q) => q.eq('done', true)),
    count('focus_sessions', (q) => q),
    count('lessons', (q) => q.eq('status', 'termine')),
    count('habit_logs', (q) => q.eq('done', true)),
    count('tasks', (q) => q.eq('done', true).gte('date', weekStart)),
    count('focus_sessions', (q) => q.gte('session_date', weekStart)),
    count('habit_logs', (q) => q.eq('done', true).gte('date', weekStart)),
    count('lessons', (q) => q.eq('status', 'termine').gte('updated_at', weekStart)),
  ])
  const counts: OwnerCounts = { tasksDone, focusSessions, lessonsDone, hobbiesDone }
  const weeklyCounts: OwnerCounts = {
    tasksDone: tasksDoneWeek,
    focusSessions: focusSessionsWeek,
    lessonsDone: lessonsDoneWeek,
    hobbiesDone: hobbiesDoneWeek,
  }
  const points = pointsFromCounts(counts)
  return {
    points,
    weeklyPoints: pointsFromCounts(weeklyCounts),
    level: levelFromPoints(points),
    counts,
    weeklyCounts,
  }
}

export interface LeaderboardEntry {
  id: number
  user_id: string
  name: string
  emoji: string | null
  points: number
  created_at: string
  updated_at: string
}

export async function listLeaderboardEntries(
  userId: string,
): Promise<LeaderboardEntry[]> {
  const client = requireClient()
  const { data, error } = await client
    .from('leaderboard_entries')
    .select('*')
    .eq('user_id', userId)
    .order('points', { ascending: false })
  if (error) throw error
  return (data ?? []) as LeaderboardEntry[]
}

export async function createLeaderboardEntry(
  userId: string,
  name: string,
  emoji: string | null,
  points: number,
): Promise<LeaderboardEntry> {
  const client = requireClient()
  const { data, error } = await client
    .from('leaderboard_entries')
    .insert({
      user_id: userId,
      name: name.trim(),
      emoji: emoji?.trim() || null,
      points: Math.max(0, Math.floor(points)),
    })
    .select()
    .single()
  if (error) throw error
  return data as LeaderboardEntry
}

export async function updateLeaderboardEntry(
  id: number,
  patch: { name?: string; emoji?: string | null; points?: number },
): Promise<LeaderboardEntry> {
  const client = requireClient()
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.emoji !== undefined) row.emoji = patch.emoji?.trim() || null
  if (patch.points !== undefined) row.points = Math.max(0, Math.floor(patch.points))
  const { data, error } = await client
    .from('leaderboard_entries')
    .update(row)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as LeaderboardEntry
}

export async function deleteLeaderboardEntry(id: number): Promise<void> {
  const client = requireClient()
  const { error } = await client.from('leaderboard_entries').delete().eq('id', id)
  if (error) throw error
}

/** One row of the public leaderboard: every real Timora user with their
 *  live points, computed server-side by `get_leaderboard()` (same formula
 *  as getOwnerPoints). Only safe public columns are returned. */
export interface PublicBoardRow {
  user_id: string
  display_name: string
  username: string | null
  avatar_path: string | null
  is_creator: boolean
  is_verified: boolean
  points: number
  weekly_points: number
  level: number
}

export async function listPublicLeaderboard(): Promise<PublicBoardRow[]> {
  const client = requireClient()
  const { data, error } = await client.rpc('get_leaderboard')
  if (error) throw error
  return (data ?? []) as PublicBoardRow[]
}