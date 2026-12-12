// In-app notification chime — a short, soft two-note sound played with
// WebAudio when a notification appears while Timora is open (a task
// reminder coming due, a new follow request, a push arriving in the
// foreground). No audio file: two sine notes with a gentle envelope.
// Browsers/WebViews only allow audio after a user gesture, so the
// context is unlocked on the first tap/keypress; before that, playing
// is a silent no-op.

let ctx: AudioContext | null = null
let unlockInstalled = false

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  if (!AC) return null
  if (!ctx) ctx = new AC()
  return ctx
}

function installUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return
  unlockInstalled = true
  const unlock = () => {
    const c = audioContext()
    if (c && c.state === 'suspended') void c.resume().catch(() => {})
  }
  window.addEventListener('pointerdown', unlock, { passive: true })
  window.addEventListener('keydown', unlock)
}

installUnlock()

function note(
  c: AudioContext,
  freq: number,
  startAt: number,
  duration: number,
  peak: number,
): void {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0, startAt)
  gain.gain.linearRampToValueAtTime(peak, startAt + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration)
  osc.connect(gain).connect(c.destination)
  osc.start(startAt)
  osc.stop(startAt + duration + 0.05)
}

/** Play the notification chime. Safe to call anywhere; never throws. */
export function playNotificationChime(): void {
  try {
    const c = audioContext()
    if (!c) return
    if (c.state === 'suspended') {
      // No user gesture yet — try to resume; if it stays suspended the
      // notes below simply won't be heard this time.
      void c.resume().catch(() => {})
    }
    const t0 = c.currentTime + 0.01
    note(c, 1318.5, t0, 0.35, 0.12) // E6
    note(c, 1760, t0 + 0.14, 0.5, 0.12) // A6
  } catch {
    /* sound is best-effort */
  }
}
