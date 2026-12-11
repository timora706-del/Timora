// Real Web Push for Timora — subscription + test call.
// The service worker (public/sw.js) shows the notifications; this module
// only registers it, creates the browser subscription and stores it in
// Supabase (push_subscriptions), and calls timora-push to send a test.
// The VAPID public key is public by design; the private key lives only in
// the Edge Function secrets (see hidden_files/timora-push/NOTES.md).

import { supabase, supabaseAnonKey, PUSH_FUNCTION_URL } from './supabase'
import { saveSettings } from './profile'

/** VAPID public key (P-256, base64url) — generated 2026-12-11. */
export const VAPID_PUBLIC_KEY =
  'BKFGhqOJj0anaO4z78MPRMgDjznCCv1SUnddf6kbCd5BpvqnTw-cRnuJtg55ilGJVLre46-J2XO1DWU9J_Et8_I'

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

/** Register the service worker once at app start. Safe to call repeatedly. */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null
  try {
    return await navigator.serviceWorker.register('/sw.js')
  } catch {
    return null
  }
}

export function pushPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported'
  return Notification.permission
}

export async function getPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null
  try {
    const reg = await navigator.serviceWorker.ready
    return await reg.pushManager.getSubscription()
  } catch {
    return null
  }
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = window
    .atob(base64.replace(/-/g, '+').replace(/_/g, '/') + padding)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** The device's IANA timezone, so the server knows the user's local time. */
export function deviceTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
  } catch {
    return null
  }
}

/**
 * Ask permission, create the browser push subscription and store it for
 * this user (one row per endpoint). Also saves the device timezone so the
 * server can compute reminder times in local time.
 */
export async function subscribePush(
  userId: string,
): Promise<{ ok: true } | { ok: false; reason: 'denied' | 'unsupported' | 'failed' }> {
  if (!isPushSupported() || !supabase) return { ok: false, reason: 'unsupported' }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return { ok: false, reason: 'denied' }
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration()) ??
      (await registerServiceWorker())
    if (!reg) return { ok: false, reason: 'failed' }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    })
    const json = sub.toJSON()
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { ok: false, reason: 'failed' }
    }
    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        user_agent: navigator.userAgent ?? null,
      },
      { onConflict: 'user_id,endpoint' },
    )
    if (error) return { ok: false, reason: 'failed' }
    // Keep the stored subscription in sync if the browser ever rotates keys.
    void saveSettings(userId, { timezone: deviceTimezone() }).catch(() => {})
    return { ok: true }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

/** Remove this browser's subscription, server-side and in the browser. */
export async function unsubscribePush(userId: string): Promise<void> {
  if (!supabase) return
  try {
    const sub = await getPushSubscription()
    if (sub) {
      const endpoint = sub.endpoint
      await sub.unsubscribe().catch(() => {})
      await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', userId)
        .eq('endpoint', endpoint)
    }
  } catch {
    /* best-effort */
  }
}

/**
 * Ask timora-push to send one test notification to this user's devices.
 * The function verifies the caller's JWT, so only the user's own
 * subscriptions receive it.
 */
export async function sendTestPush(
  title: string,
  body: string,
): Promise<{ ok: true; delivered: number } | { ok: false; error: string }> {
  if (!supabase || !PUSH_FUNCTION_URL) {
    return { ok: false, error: 'Push is not configured.' }
  }
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, error: 'Not signed in.' }
  try {
    const res = await fetch(PUSH_FUNCTION_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey ?? '',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'sendTest', payload: { title, body } }),
    })
    const out = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      error?: string
      result?: { delivered?: number }
    }
    if (!res.ok || !out.ok) {
      return { ok: false, error: out.error ?? `Push test failed (${res.status}).` }
    }
    return { ok: true, delivered: out.result?.delivered ?? 0 }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Push test failed.',
    }
  }
}
