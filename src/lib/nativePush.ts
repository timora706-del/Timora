// Native Android push (FCM) for the Capacitor app — the counterpart of
// lib/push.ts (Web Push). Web Push cannot work inside the Android
// WebView, so the APK registers with Firebase Cloud Messaging instead:
// permission → FCM token → stored in Supabase (device_tokens) → the
// timora-push Edge Function sends to it with sound, even when the app
// is closed. On the web every function here is a no-op.

import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from './supabase'
import { saveSettings } from './profile'
import { deviceTimezone } from './push'
import { playNotificationChime } from './chime'

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

const OFF_KEY = 'timora-native-push-off'
const TOKEN_KEY = 'timora-native-push-token'
const ERROR_KEY = 'timora-native-push-error'

let currentUserId: string | null = null
let remindersOn = true
let listenersInstalled = false
let tokenWaiter: ((token: string | null) => void) | null = null

function storeError(message: string): void {
  try {
    localStorage.setItem(ERROR_KEY, message)
  } catch {
    /* storage unavailable */
  }
}

/** Last native-push registration error, shown in Settings → Reminders. */
export function nativePushError(): string {
  try {
    return localStorage.getItem(ERROR_KEY) ?? ''
  } catch {
    return ''
  }
}

function clearError(): void {
  try {
    localStorage.removeItem(ERROR_KEY)
  } catch {
    /* storage unavailable */
  }
}

async function saveToken(userId: string, token: string): Promise<boolean> {
  if (!supabase) return false
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    /* storage unavailable */
  }
  const { error } = await supabase.rpc('register_device_token', {
    p_token: token,
  })
  if (error) {
    console.error('native push: could not save device token', error)
    storeError(error.message)
    return false
  }
  clearError()
  // Same as Web Push: the server needs the local timezone for reminders.
  void saveSettings(userId, { timezone: deviceTimezone() }).catch(() => {})
  return true
}

function installListeners(): void {
  if (listenersInstalled) return
  listenersInstalled = true
  void PushNotifications.addListener('registration', (token) => {
    if (currentUserId) void saveToken(currentUserId, token.value)
    if (tokenWaiter) {
      tokenWaiter(token.value)
      tokenWaiter = null
    }
  })
  void PushNotifications.addListener('registrationError', (err) => {
    console.error('native push: registration error', err)
    storeError(err?.error ?? 'Push registration failed')
    if (tokenWaiter) {
      tokenWaiter(null)
      tokenWaiter = null
    }
  })
  // A push arriving while the app is in the foreground is not shown in
  // the tray by Android, so at least make the sound.
  void PushNotifications.addListener('pushNotificationReceived', () => {
    if (remindersOn) playNotificationChime()
  })
}

/** The "timora" channel: high importance, default sound, vibration.
 *  Android keeps the first-created channel settings; creating it again
 *  with the same id is a no-op. */
async function ensureChannel(): Promise<void> {
  try {
    await PushNotifications.createChannel({
      id: 'timora',
      name: 'Timora',
      description: 'Task reminders and Social notifications',
      importance: 5,
      visibility: 1,
      vibration: true,
    })
  } catch (e) {
    console.error('native push: could not create channel', e)
  }
}

export type NativePushPermission = 'granted' | 'denied' | 'default'

export async function nativePushPermission(): Promise<NativePushPermission> {
  if (!isNativeApp()) return 'denied'
  try {
    const status = await PushNotifications.checkPermissions()
    if (status.receive === 'granted') return 'granted'
    if (status.receive === 'denied') return 'denied'
    return 'default'
  } catch {
    return 'denied'
  }
}

/** Whether this device's token is stored for the user (best-effort). */
export async function nativePushSubscribed(userId: string): Promise<boolean> {
  if (!isNativeApp() || !supabase) return false
  if ((await nativePushPermission()) !== 'granted') return false
  try {
    if (localStorage.getItem(OFF_KEY) === '1') return false
  } catch {
    /* storage unavailable */
  }
  const { data, error } = await supabase
    .from('device_tokens')
    .select('id')
    .eq('user_id', userId)
    .limit(1)
  if (error) return false
  return (data ?? []).length > 0
}

/**
 * Ask permission, register with FCM and store the token for this user.
 * Mirrors subscribePush's result shape for the Reminders screen.
 */
export async function enableNativePush(
  userId: string,
): Promise<{ ok: true } | { ok: false; reason: 'denied' | 'unsupported' | 'failed' }> {
  if (!isNativeApp() || !supabase) return { ok: false, reason: 'unsupported' }
  currentUserId = userId
  installListeners()
  try {
    const status = await PushNotifications.requestPermissions()
    if (status.receive !== 'granted') return { ok: false, reason: 'denied' }
    try {
      localStorage.removeItem(OFF_KEY)
    } catch {
      /* storage unavailable */
    }
    await ensureChannel()
    const token = await new Promise<string | null>((resolve) => {
      tokenWaiter = resolve
      window.setTimeout(() => {
        if (tokenWaiter === resolve) {
          tokenWaiter = null
          resolve(null)
        }
      }, 15000)
      void PushNotifications.register().catch((e) => {
        console.error('native push: register failed', e)
        storeError(e instanceof Error ? e.message : 'Push registration failed')
        if (tokenWaiter === resolve) {
          tokenWaiter = null
          resolve(null)
        }
      })
    })
    if (!token) return { ok: false, reason: 'failed' }
    const saved = await saveToken(userId, token)
    return saved ? { ok: true } : { ok: false, reason: 'failed' }
  } catch (e) {
    console.error('native push: enable failed', e)
    storeError(e instanceof Error ? e.message : 'Push registration failed')
    return { ok: false, reason: 'failed' }
  }
}

/** Stop native push on this device: delete the stored token server-side
 *  and unregister from FCM. The off-flag stops sign-in auto-register
 *  from turning it back on. */
export async function disableNativePush(userId: string): Promise<void> {
  if (!isNativeApp()) return
  try {
    localStorage.setItem(OFF_KEY, '1')
  } catch {
    /* storage unavailable */
  }
  if (supabase) {
    let token: string | null = null
    try {
      token = localStorage.getItem(TOKEN_KEY)
    } catch {
      /* storage unavailable */
    }
    try {
      if (token) {
        await supabase
          .from('device_tokens')
          .delete()
          .eq('user_id', userId)
          .eq('token', token)
      } else {
        await supabase.from('device_tokens').delete().eq('user_id', userId)
      }
    } catch (e) {
      console.error('native push: could not delete device token', e)
    }
  }
  try {
    await PushNotifications.unregister()
  } catch {
    /* best-effort */
  }
}

/**
 * Called after sign-in (and when the reminders setting changes): keep
 * the FCM token fresh and stored for the current account. If the
 * permission was never asked, ask once here so notifications work
 * without a trip to Settings; if the user turned phone notifications
 * off in Settings, stay off.
 */
export async function initNativePush(
  userId: string,
  remindersEnabled: boolean,
): Promise<void> {
  if (!isNativeApp()) return
  currentUserId = userId
  remindersOn = remindersEnabled
  installListeners()
  try {
    if (localStorage.getItem(OFF_KEY) === '1') return
  } catch {
    /* storage unavailable */
  }
  const permission = await nativePushPermission()
  if (permission === 'denied') return
  if (permission === 'default') {
    // First run: ask now. Denial is remembered by Android; the user can
    // still enable later from Settings → Reminders.
    const res = await enableNativePush(userId)
    if (!res.ok && res.reason !== 'denied') {
      console.error('native push: auto-enable failed', res.reason)
    }
    return
  }
  await ensureChannel()
  try {
    await PushNotifications.register()
  } catch (e) {
    console.error('native push: register failed', e)
    storeError(e instanceof Error ? e.message : 'Push registration failed')
  }
}
