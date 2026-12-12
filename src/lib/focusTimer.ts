// Focus Mode timer — module-level store so a running session keeps
// counting (and chimes when it ends) even while the user is on another
// tab. Tabs unmount on switch, so component state would lose the
// session. The chime respects the reminders_enabled setting, fed in
// from the Shell via setFocusRemindersEnabled.

import { createFocusSession } from './data'
import { playNotificationChime } from './chime'

export type FocusPhase = 'idle' | 'running' | 'paused' | 'finished'

export interface FocusTimerState {
  phase: FocusPhase
  durationMinutes: number
  remainingSeconds: number
  sessionMinutes: number
  saved: boolean
  saveError: boolean
}

let state: FocusTimerState = {
  phase: 'idle',
  durationMinutes: 25,
  remainingSeconds: 25 * 60,
  sessionMinutes: 25,
  saved: false,
  saveError: false,
}

let userId: string | null = null
let remindersEnabled = true
let intervalId: number | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

function setState(patch: Partial<FocusTimerState>): void {
  state = { ...state, ...patch }
  emit()
}

export function subscribeFocusTimer(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getFocusTimerState(): FocusTimerState {
  return state
}

export function setFocusRemindersEnabled(enabled: boolean): void {
  remindersEnabled = enabled
}

function stopInterval(): void {
  if (intervalId !== null) {
    window.clearInterval(intervalId)
    intervalId = null
  }
}

function finish(): void {
  stopInterval()
  setState({ phase: 'finished', remainingSeconds: 0 })
  // Every notification has sound: the session ending is one.
  if (remindersEnabled) playNotificationChime()
  if (userId) {
    createFocusSession(userId, state.sessionMinutes, null)
      .then(() => setState({ saved: true }))
      .catch(() => setState({ saveError: true }))
  }
}

function startInterval(): void {
  stopInterval()
  intervalId = window.setInterval(() => {
    const next = Math.max(0, state.remainingSeconds - 1)
    if (next === 0) {
      finish()
    } else {
      setState({ remainingSeconds: next })
    }
  }, 1000)
}

export function applyFocusDuration(minutes: number): void {
  if (state.phase === 'idle' || state.phase === 'finished') {
    setState({ durationMinutes: minutes, remainingSeconds: minutes * 60 })
  } else {
    setState({ durationMinutes: minutes })
  }
}

export function startFocus(nextUserId: string): void {
  userId = nextUserId
  setState({
    phase: 'running',
    sessionMinutes: state.durationMinutes,
    remainingSeconds: state.durationMinutes * 60,
    saved: false,
    saveError: false,
  })
  startInterval()
}

export function pauseFocus(): void {
  if (state.phase !== 'running') return
  stopInterval()
  setState({ phase: 'paused' })
}

export function resumeFocus(): void {
  if (state.phase !== 'paused') return
  setState({ phase: 'running' })
  startInterval()
}

export function stopFocus(): void {
  stopInterval()
  setState({
    phase: 'idle',
    remainingSeconds: state.durationMinutes * 60,
    saved: false,
    saveError: false,
  })
}
