// Points, levels and badges — formula confirmed with the owner 2026-12-10:
// task done 10, focus session 15, lesson/revision done 10, hobby done 5;
// 8 levels, one level per 100 points. Badges are milestones on the same
// real counts. This file is pure (no DB access) so the data layer can
// import it without a cycle.

export const POINTS_TASK_DONE = 10
export const POINTS_FOCUS_SESSION = 15
export const POINTS_LESSON_DONE = 10
export const POINTS_HOBBY_DONE = 5
export const POINTS_PER_LEVEL = 100
export const MAX_LEVEL = 8

export function levelFromPoints(points: number): number {
  return Math.min(
    MAX_LEVEL,
    Math.floor(Math.max(0, points) / POINTS_PER_LEVEL) + 1,
  )
}

/** Points earned inside the current level (0–99). */
export function pointsIntoLevel(points: number): number {
  return Math.max(0, points) % POINTS_PER_LEVEL
}

/** Points still needed for the next level, or null at the top level. */
export function pointsToNextLevel(points: number): number | null {
  if (levelFromPoints(points) >= MAX_LEVEL) return null
  return POINTS_PER_LEVEL - pointsIntoLevel(points)
}

export interface OwnerCounts {
  tasksDone: number
  focusSessions: number
  lessonsDone: number
  hobbiesDone: number
}

export function pointsFromCounts(c: OwnerCounts): number {
  return (
    c.tasksDone * POINTS_TASK_DONE +
    c.focusSessions * POINTS_FOCUS_SESSION +
    c.lessonsDone * POINTS_LESSON_DONE +
    c.hobbiesDone * POINTS_HOBBY_DONE
  )
}

export type BadgeKind = 'tasks' | 'focus' | 'lessons' | 'hobbies' | 'points' | 'level'

export interface BadgeDef {
  id: string
  kind: BadgeKind
  threshold: number
}

// 13 badges: milestones on real accomplishments.
export const BADGES: BadgeDef[] = [
  { id: 'first-task', kind: 'tasks', threshold: 1 },
  { id: 'tasks-10', kind: 'tasks', threshold: 10 },
  { id: 'tasks-50', kind: 'tasks', threshold: 50 },
  { id: 'first-focus', kind: 'focus', threshold: 1 },
  { id: 'focus-10', kind: 'focus', threshold: 10 },
  { id: 'focus-25', kind: 'focus', threshold: 25 },
  { id: 'first-hobby', kind: 'hobbies', threshold: 1 },
  { id: 'hobbies-10', kind: 'hobbies', threshold: 10 },
  { id: 'first-lesson', kind: 'lessons', threshold: 1 },
  { id: 'lessons-10', kind: 'lessons', threshold: 10 },
  { id: 'points-100', kind: 'points', threshold: 100 },
  { id: 'points-500', kind: 'points', threshold: 500 },
  { id: 'level-8', kind: 'level', threshold: 8 },
]

export function badgeValue(
  b: BadgeDef,
  counts: OwnerCounts,
  points: number,
  level: number,
): number {
  switch (b.kind) {
    case 'tasks':
      return counts.tasksDone
    case 'focus':
      return counts.focusSessions
    case 'lessons':
      return counts.lessonsDone
    case 'hobbies':
      return counts.hobbiesDone
    case 'points':
      return points
    case 'level':
      return level
  }
}

export function isBadgeUnlocked(
  b: BadgeDef,
  counts: OwnerCounts,
  points: number,
  level: number,
): boolean {
  return badgeValue(b, counts, points, level) >= b.threshold
}
