import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/lang'
import { LANGUAGES, type Language } from '../lib/i18n'
import { getTheme, THEMES, type ThemeId } from '../lib/themes'
import { assistantNameOf, avatarUrl, AVATAR_MAX_BYTES, DEFAULT_ASSISTANT_NAME, deleteAvatar, genderLabel, saveProfile, saveSettings, uploadAvatar, type Gender, type ProfileType } from '../lib/profile'
import {
  countRemainingToday,
  listSnoozes,
  listTasksForDay,
  nowTimeStr,
  reminderTimeOf,
  timeToMinutes,
  todayStr,
  type Task,
} from '../lib/data'
import { setFocusRemindersEnabled } from '../lib/focusTimer'
import {
  approveRequest,
  declineRequest,
  getMyVerificationRequest,
  getPublicProfiles,
  listIncomingRequests,
  listVerificationRequests,
  requestVerification,
  reviewVerificationRequest,
  searchProfiles,
  type FollowRequestRow,
  type PublicProfile,
  type VerificationRequest,
  type VerificationRequestAdmin,
} from '../lib/social'
import {
  deviceTimezone,
  getPushSubscription,
  isPushSupported,
  pushPermission,
  sendTestPush,
  subscribePush,
  unsubscribePush,
} from '../lib/push'
import {
  disableNativePush,
  enableNativePush,
  initNativePush,
  isNativeApp,
  nativePushError,
  nativePushPermission,
  nativePushSubscribed,
} from '../lib/nativePush'
import { playNotificationChime } from '../lib/chime'
import TodayTab from './TodayTab'
import WeekTab from './WeekTab'
import StudyTab from './StudyTab'
import LeaderboardTab from './LeaderboardTab'
import AiChatTab from './AiChatTab'
import SocialTab from './SocialTab'
import RoutinePanel from './RoutinePanel'
import HCaptchaField, { type HCaptchaFieldHandle } from './HCaptchaField'
import DownloadAppButton from './DownloadAppButton'

// App shell: fixed header (logo, bell, avatar), bottom-dock navigation,
// tab placeholders for phase 1, Settings (language / appearance / themes)
// and the dedicated Account screen (profile, Student/Worker toggle,
// change password, log out). Tab content (Today, Week, Study, AI Chat,
// Leaderboard, Social) arrives in later phases.

export type TabId =
  | 'today'
  | 'week'
  | 'study'
  | 'aiChat'
  | 'leaderboard'
  | 'social'
  | 'settings'

interface ShellProps {
  night: boolean
  onNight: (n: boolean) => void
  themeId: ThemeId
  onThemeId: (id: ThemeId) => void
}

export default function Shell({ night, onNight, themeId, onThemeId }: ShellProps) {
  const { t } = useLang()
  const { profile, user, settings } = useAuth()
  const assistantName = assistantNameOf(settings)
  const [tab, setTab] = useState<TabId>('today')
  const [accountOpen, setAccountOpen] = useState(false)
  // AI Chat is full-screen (no header, dock shown): remember where to go back.
  const [chatReturnTab, setChatReturnTab] = useState<TabId>('today')
  const [routineRefreshKey, setRoutineRefreshKey] = useState(0)
  const [remainingToday, setRemainingToday] = useState(0)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifTasks, setNotifTasks] = useState<Task[]>([])
  const [pendingRequests, setPendingRequests] = useState<FollowRequestRow[]>([])
  const [requestProfiles, setRequestProfiles] = useState<Map<string, PublicProfile>>(
    new Map(),
  )
  // Incremented when a follow-request notification is tapped: the Social
  // tab opens its Requests list.
  const [socialRequestsNonce, setSocialRequestsNonce] = useState(0)

  // Header bell: today's remaining (undone) tasks + pending follow
  // requests, refreshed every 30 s and whenever the tab or the routine
  // changes.
  useEffect(() => {
    if (!user) {
      setRemainingToday(0)
      setPendingRequests([])
      return
    }
    let mounted = true
    const refresh = () => {
      void countRemainingToday(user.id, todayStr())
        .then((n) => {
          if (mounted) setRemainingToday(n)
        })
        .catch(() => {
          /* bell count is best-effort */
        })
      void listIncomingRequests(user.id)
        .then(async (rows) => {
          if (!mounted) return
          setPendingRequests(rows)
          if (rows.length > 0) {
            const profiles = await getPublicProfiles(
              rows.map((r) => r.follower_id),
            ).catch(() => [] as PublicProfile[])
            if (mounted) {
              setRequestProfiles(new Map(profiles.map((p) => [p.id, p])))
            }
          } else if (mounted) {
            setRequestProfiles(new Map())
          }
        })
        .catch(() => {
          /* bell count is best-effort */
        })
    }
    refresh()
    const id = window.setInterval(refresh, 30000)
    return () => {
      mounted = false
      window.clearInterval(id)
    }
  }, [user, tab, routineRefreshKey])

  // Native Android app: register for FCM push after sign-in (asks the
  // system permission once if never asked) and keep the token stored
  // for this account. No-op on the web.
  const remindersEnabled = settings?.reminders_enabled ?? true
  useEffect(() => {
    if (!user) return
    void initNativePush(user.id, remindersEnabled)
  }, [user?.id, remindersEnabled])

  // Focus Mode end-of-session chime follows the same setting.
  useEffect(() => {
    setFocusRemindersEnabled(remindersEnabled)
  }, [remindersEnabled])

  // In-app sound: chime when a task reminder newly comes due while the
  // app is open, whichever tab is showing (the alarm banner itself
  // lives in Today). Snooze expiry counts too: the task becomes due
  // again. Tasks already due at sign-in don't chime. Checked on the
  // same 30 s poll as the header bell.
  const prevDueIds = useRef<Set<number> | null>(null)
  const remindersEnabledRef = useRef(remindersEnabled)
  remindersEnabledRef.current = remindersEnabled
  useEffect(() => {
    if (!user) {
      prevDueIds.current = null
      return
    }
    let mounted = true
    const checkDue = () => {
      void Promise.all([
        listTasksForDay(user.id, todayStr()),
        listSnoozes(user.id).catch(() => []),
      ])
        .then(([tasks, snoozes]) => {
          if (!mounted) return
          const snoozed = new Set(
            snoozes
              .filter((s) => new Date(s.snoozed_until).getTime() > Date.now())
              .map((s) => s.task_id),
          )
          const nowMin = timeToMinutes(nowTimeStr())
          const ids = new Set(
            tasks
              .filter((x) => {
                const rt = reminderTimeOf(x)
                return (
                  !x.done &&
                  rt !== null &&
                  timeToMinutes(rt) <= nowMin &&
                  !snoozed.has(x.id)
                )
              })
              .map((x) => x.id),
          )
          if (prevDueIds.current !== null && remindersEnabledRef.current) {
            for (const id of ids) {
              if (!prevDueIds.current.has(id)) {
                playNotificationChime()
                break
              }
            }
          }
          prevDueIds.current = ids
        })
        .catch(() => {
          /* due check is best-effort */
        })
    }
    checkDue()
    const id = window.setInterval(checkDue, 30000)
    return () => {
      mounted = false
      window.clearInterval(id)
    }
  }, [user])

  // In-app sound: chime when a NEW follow request arrives while the app
  // is open (not for requests that were already waiting at sign-in).
  const prevRequestCount = useRef<number | null>(null)
  useEffect(() => {
    const count = pendingRequests.length
    if (prevRequestCount.current !== null && count > prevRequestCount.current) {
      if (remindersEnabled) playNotificationChime()
    }
    prevRequestCount.current = count
  }, [pendingRequests.length, remindersEnabled])

  const openNotifications = () => {
    if (!user) return
    void listTasksForDay(user.id, todayStr())
      .then((tasks) => {
        setNotifTasks(tasks.filter((tk) => !tk.done))
        setNotifOpen(true)
      })
      .catch(() => {
        setNotifTasks([])
        setNotifOpen(true)
      })
  }

  const bellCount = remainingToday + pendingRequests.length

  const isWorker = profile?.profile_type === 'worker'
  const initials = (profile?.display_name ?? user?.email ?? 'T')
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const tabs: { id: TabId; icon: string; label: string }[] = [
    { id: 'today', icon: '📅', label: t('tabs.today') },
    { id: 'week', icon: '🗓️', label: t('tabs.week') },
    { id: 'study', icon: isWorker ? '💼' : '📚', label: t(isWorker ? 'tabs.work' : 'tabs.study') },
    { id: 'aiChat', icon: '✨', label: assistantName },
    { id: 'leaderboard', icon: '🏆', label: t('tabs.leaderboard') },
    { id: 'social', icon: '👥', label: t('tabs.social') },
    { id: 'settings', icon: '⚙️', label: t('tabs.settings') },
  ]

  // The bottom dock (Today, Week, Study/Work, AI, Leaderboard, Social,
  // Settings) — identical everywhere, including under the AI chat.
  const dock = (
    <nav className="bottom-dock" aria-label="Tabs">
      {tabs.map((tb) => (
        <button
          key={tb.id}
          type="button"
          className={`dock-btn ${tab === tb.id && !accountOpen ? 'active' : ''}`}
          onClick={() => {
            setAccountOpen(false)
            if (tb.id === 'aiChat') setChatReturnTab(tab)
            setTab(tb.id)
          }}
        >
          <span className="dock-icon">{tb.icon}</span>
          <span className="dock-label">{tb.label}</span>
        </button>
      ))}
    </nav>
  )

  // AI Chat takes the whole app screen except the bottom dock: header
  // hidden, writing box pinned at the bottom above the dock; Back returns
  // to the previous tab.
  if (tab === 'aiChat' && user) {
    return (
      <>
        <AiChatTab
          userId={user.id}
          onBack={() => setTab(chatReturnTab)}
          withDock
        />
        {dock}
      </>
    )
  }

  return (
    <>
      <header className="app-header">
        <img className="logo-mark" src="/timora-logo.svg" alt="Timora" />
        <div className="app-title">
          {t('app.name')}
          {(profile?.is_creator || profile?.is_verified) && <span className="verified-check">✓</span>}
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('notif.title')}
          onClick={openNotifications}
        >
          🔔
          {bellCount > 0 && <span className="badge">{bellCount}</span>}
        </button>
        <button
          type="button"
          className="avatar-btn"
          onClick={() => setAccountOpen(true)}
          aria-label={t('settings.myAccount')}
        >
          {profile?.avatar_path && avatarUrl(profile.avatar_path) ? (
            <img className="avatar-img" src={avatarUrl(profile.avatar_path) ?? ''} alt="" />
          ) : (
            initials
          )}
        </button>
      </header>

      <main className="app-main">
        {accountOpen ? (
          <AccountScreen onBack={() => setAccountOpen(false)} />
        ) : tab === 'settings' ? (
          <SettingsScreen
            night={night}
            onNight={onNight}
            themeId={themeId}
            onThemeId={onThemeId}
          />
        ) : tab === 'today' && user ? (
          <>
            <TodayTab userId={user.id} refreshKey={routineRefreshKey} />
            <RoutinePanel
              userId={user.id}
              date={todayStr()}
              onApplied={() => setRoutineRefreshKey((k) => k + 1)}
            />
          </>
        ) : tab === 'week' && user ? (
          <WeekTab userId={user.id} />
        ) : tab === 'study' && user ? (
          <StudyTab userId={user.id} profileType={profile?.profile_type ?? 'student'} />
        ) : tab === 'leaderboard' && user ? (
          <LeaderboardTab userId={user.id} />
        ) : tab === 'social' && user ? (
          <SocialTab userId={user.id} requestsNonce={socialRequestsNonce} remindersOn={remindersEnabled} />
        ) : (
          <TabPlaceholder tab={tab} />
        )}
      </main>

      {notifOpen && (
        <NotificationsSheet
          tasks={notifTasks}
          remaining={remainingToday}
          requests={pendingRequests}
          requestProfiles={requestProfiles}
          onClose={() => setNotifOpen(false)}
          onOpenToday={() => {
            setNotifOpen(false)
            setAccountOpen(false)
            setTab('today')
          }}
          onOpenRequests={() => {
            setNotifOpen(false)
            setAccountOpen(false)
            setSocialRequestsNonce((n) => n + 1)
            setTab('social')
          }}
          onRequestAction={async (requestId, approve) => {
            if (!user) return
            try {
              if (approve) await approveRequest(requestId, user.id)
              else await declineRequest(requestId, user.id)
              const rows = await listIncomingRequests(user.id)
              setPendingRequests(rows)
            } catch {
              /* best-effort */
            }
          }}
        />
      )}

      {dock}
    </>
  )
}

function TabPlaceholder({ tab }: { tab: TabId }) {
  const { t } = useLang()
  const titles: Record<TabId, string> = {
    today: t('tabs.today'),
    week: t('tabs.week'),
    study: t('tabs.study'),
    aiChat: t('tabs.aiChat'),
    leaderboard: t('tabs.leaderboard'),
    social: t('tabs.social'),
    settings: t('tabs.settings'),
  }
  return (
    <div className="card">
      <h2>{titles[tab]}</h2>
      <p>{t('shell.comingSoon')}</p>
    </div>
  )
}

function NotificationsSheet({
  tasks,
  remaining,
  requests,
  requestProfiles,
  onClose,
  onOpenToday,
  onOpenRequests,
  onRequestAction,
}: {
  tasks: Task[]
  remaining: number
  requests: FollowRequestRow[]
  requestProfiles: Map<string, PublicProfile>
  onClose: () => void
  onOpenToday: () => void
  onOpenRequests: () => void
  onRequestAction: (requestId: number, approve: boolean) => Promise<void>
}) {
  const { t } = useLang()
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="drag-handle" />
        <div className="row-between">
          <h2 style={{ margin: 0 }}>{t('notif.title')}</h2>
          <button type="button" className="mini-btn" onClick={onClose} aria-label={t('common.close')}>
            ✕
          </button>
        </div>
        {requests.length > 0 && (
          <>
            <p className="muted">
              {requests.length === 1
                ? t('social.requestBannerOne').replace(
                    '{name}',
                    requestProfiles.get(requests[0].follower_id)?.display_name ??
                      requests[0].follower_id,
                  )
                : t('social.requestBannerMany').replace(
                    '{count}',
                    String(requests.length),
                  )}
            </p>
            {requests.map((r) => {
              const p = requestProfiles.get(r.follower_id)
              return (
                <div key={r.id} className="person-row">
                  <button
                    type="button"
                    className="person-info"
                    onClick={onOpenRequests}
                  >
                    <span className="person-name">
                      {p?.display_name ?? r.follower_id}
                      {(p?.is_creator || p?.is_verified) && <span className="verified-check">✓</span>}
                    </span>
                    {p?.username && (
                      <span className="person-handle">@{p.username}</span>
                    )}
                  </button>
                  <span className="row-actions">
                    <button
                      type="button"
                      className="btn"
                      style={{ width: 'auto', padding: '10px 14px' }}
                      onClick={() => void onRequestAction(r.id, true)}
                    >
                      {t('social.approve')}
                    </button>{' '}
                    <button
                      type="button"
                      className="btn secondary"
                      style={{ width: 'auto', padding: '10px 14px' }}
                      onClick={() => void onRequestAction(r.id, false)}
                    >
                      {t('social.decline')}
                    </button>
                  </span>
                </div>
              )
            })}
          </>
        )}
        <p className="muted">
          {remaining} {t('notif.remainingToday')}
        </p>
        {tasks.length === 0 ? (
          <p className="muted">{t('notif.none')}</p>
        ) : (
          tasks.map((task) => (
            <button
              key={task.id}
              type="button"
              className="settings-bar"
              style={{ marginBottom: 8 }}
              onClick={onOpenToday}
            >
              <span className={`cat-dot cat-${task.category}`} />
              <span className="bar-text">
                <span className="bar-title">{task.title}</span>
                {reminderTimeOf(task) && (
                  <span className="bar-value" style={{ display: 'block' }}>
                    {reminderTimeOf(task)}
                  </span>
                )}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}

type SettingsView = 'menu' | 'language' | 'appearance' | 'themes' | 'reminders' | 'assistant' | 'account' | 'verification'

function SettingsScreen({
  night,
  onNight,
  themeId,
  onThemeId,
}: {
  night: boolean
  onNight: (n: boolean) => void
  themeId: ThemeId
  onThemeId: (id: ThemeId) => void
}) {
  const { t, lang, setLang } = useLang()
  const { user, profile, settings } = useAuth()
  const [view, setView] = useState<SettingsView>('menu')

  const persist = async (patch: Parameters<typeof saveSettings>[1]) => {
    if (user) {
      try {
        await saveSettings(user.id, patch)
      } catch {
        /* settings save is best-effort in phase 1 */
      }
    }
  }

  const changeLang = (l: Language) => {
    setLang(l)
    void persist({ language: l })
  }
  const changeNight = (n: boolean) => {
    onNight(n)
    void persist({ appearance: n ? 'night' : 'day' })
  }
  const changeTheme = (id: ThemeId) => {
    onThemeId(id)
    void persist({ theme_id: id })
  }

  const chevron = lang === 'ar' ? '‹' : '›'

  if (view === 'language') {
    return (
      <div>
        <button type="button" className="link-btn" onClick={() => setView('menu')}>
          {chevron === '›' ? '‹' : '›'} {t('common.back')}
        </button>
        <div className="card">
          <h2>{t('settings.language')}</h2>
          <div className="segmented" style={{ flexDirection: 'column' }}>
            {LANGUAGES.map((l) => (
              <button
                key={l.id}
                type="button"
                className={lang === l.id ? 'selected' : ''}
                onClick={() => changeLang(l.id)}
              >
                {l.native}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (view === 'appearance') {
    return (
      <div>
        <button type="button" className="link-btn" onClick={() => setView('menu')}>
          {chevron === '›' ? '‹' : '›'} {t('common.back')}
        </button>
        <div className="card">
          <h2>{t('settings.appearance')}</h2>
          <div className="segmented">
            <button
              type="button"
              className={!night ? 'selected' : ''}
              onClick={() => changeNight(false)}
            >
              ☀️ {t('settings.day')}
            </button>
            <button
              type="button"
              className={night ? 'selected' : ''}
              onClick={() => changeNight(true)}
            >
              🌙 {t('settings.night')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (view === 'themes') {
    return (
      <div>
        <button type="button" className="link-btn" onClick={() => setView('menu')}>
          {chevron === '›' ? '‹' : '›'} {t('common.back')}
        </button>
        <div className="card">
          <h2>{t('settings.colourThemes')}</h2>
          <div className="theme-grid">
            {THEMES.map((th) => (
              <button
                key={th.id}
                type="button"
                className={`theme-card ${themeId === th.id ? 'selected' : ''}`}
                onClick={() => changeTheme(th.id)}
              >
                <span className="swatches">
                  <span style={{ background: th.roles.deep }} />
                  <span style={{ background: th.roles.main }} />
                  <span style={{ background: th.roles.vivid }} />
                  <span style={{ background: th.roles.pale }} />
                </span>
                <span className="theme-name">
                  {t(`themes.${th.id}`)}
                  {themeId === th.id ? ' ✓' : ''}
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn secondary mt-16"
            onClick={() => changeTheme('midnight-ocean')}
          >
            {t('settings.resetTheme')}
          </button>
        </div>
      </div>
    )
  }

  if (view === 'reminders') {
    return <RemindersScreen onBack={() => setView('menu')} />
  }

  if (view === 'assistant') {
    return <AssistantNameScreen onBack={() => setView('menu')} />
  }

  if (view === 'account') {
    return <AccountScreen onBack={() => setView('menu')} startInEdit />
  }

  if (view === 'verification') {
    return <VerificationRequestsScreen onBack={() => setView('menu')} />
  }

  const theme = getTheme(themeId)
  const bars: { view: SettingsView; icon: string; title: string; value: string }[] = [
    {
      view: 'account',
      icon: '👤',
      title: t('settings.myAccount'),
      value: profile?.display_name ?? user?.email ?? '',
    },
    {
      view: 'language',
      icon: '🌐',
      title: t('settings.language'),
      value: LANGUAGES.find((l) => l.id === lang)?.native ?? lang,
    },
    {
      view: 'appearance',
      icon: night ? '🌙' : '☀️',
      title: t('settings.appearance'),
      value: night ? t('settings.night') : t('settings.day'),
    },
    {
      view: 'themes',
      icon: '🎨',
      title: t('settings.colourThemes'),
      value: t(`themes.${theme.id}`),
    },
    {
      view: 'reminders',
      icon: '🔔',
      title: t('settings.reminders'),
      value: (settings?.reminders_enabled ?? true)
        ? t('settings.on')
        : t('settings.off'),
    },
    {
      view: 'assistant',
      icon: '✨',
      title: t('settings.assistantName'),
      value: assistantNameOf(settings),
    },
  ]
  // Creator only: review account-verification requests.
  if (profile?.is_creator) {
    bars.push({
      view: 'verification',
      icon: '🛡️',
      title: t('verification.requestsTitle'),
      value: '',
    })
  }

  return (
    <div>
      <h2 style={{ margin: '4px 0 14px' }}>{t('tabs.settings')}</h2>
      <div className="settings-list">
        {bars.map((b) => (
          <button
            key={b.view}
            type="button"
            className="settings-bar"
            onClick={() => setView(b.view)}
          >
            <span className="bar-icon">{b.icon}</span>
            <span className="bar-text">
              <span className="bar-title">{b.title}</span>
              {b.value && <span className="bar-value" style={{ display: 'block' }}>{b.value}</span>}
            </span>
            <span className="bar-chevron">{chevron}</span>
          </button>
        ))}
        <DownloadAppButton variant="settings" />
      </div>
    </div>
  )
}

// Reminders: in-app reminders on/off + real phone notifications.
// Web: Web Push subscription. Native Android app: FCM registration
// (lib/nativePush) — Web Push cannot work in the WebView. Either way
// the test button asks the timora-push Edge Function to send one
// notification to this user's devices. Phone notifications also arrive
// when Timora is closed; in-app reminders only work while it is open.
function RemindersScreen({ onBack }: { onBack: () => void }) {
  const { t, lang } = useLang()
  const { user, settings, refreshProfile } = useAuth()
  const native = isNativeApp()
  const [remindersOn, setRemindersOn] = useState(settings?.reminders_enabled ?? true)
  const [supported] = useState(native || isPushSupported())
  const [permission, setPermission] = useState<string>(
    native ? 'default' : pushPermission(),
  )
  const [subscribed, setSubscribed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const chevron = lang === 'ar' ? '‹' : '›'

  // Check the current subscription state, and save the device timezone so
  // the server can compute reminder times in local time.
  useEffect(() => {
    let cancelled = false
    if (native) {
      void nativePushPermission().then((p) => {
        if (!cancelled) setPermission(p)
      })
      if (user) {
        void nativePushSubscribed(user.id).then((on) => {
          if (!cancelled) setSubscribed(on)
        })
      }
      const lastError = nativePushError()
      if (lastError) setError(`${t('settings.pushEnableFailed')} (${lastError})`)
    } else {
      void getPushSubscription().then((sub) => {
        if (!cancelled) setSubscribed(Boolean(sub))
      })
    }
    if (user) {
      const tz = deviceTimezone()
      if (tz && settings?.timezone !== tz) {
        void saveSettings(user.id, { timezone: tz }).catch(() => {})
      }
    }
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  async function toggleReminders(on: boolean): Promise<void> {
    setRemindersOn(on)
    if (!user) return
    try {
      await saveSettings(user.id, { reminders_enabled: on })
      await refreshProfile()
    } catch {
      setRemindersOn(!on)
    }
  }

  async function handleEnable(): Promise<void> {
    if (!user) return
    setBusy(true)
    setNote('')
    setError('')
    const res = native
      ? await enableNativePush(user.id)
      : await subscribePush(user.id)
    setPermission(native ? await nativePushPermission() : pushPermission())
    if (res.ok) {
      setSubscribed(true)
      setNote(t('settings.pushEnabledNote'))
    } else if (res.reason === 'denied') {
      setError(t(native ? 'settings.pushDeniedNative' : 'settings.pushDenied'))
    } else if (res.reason === 'unsupported') {
      setError(t('settings.pushUnsupported'))
    } else {
      const detail = native ? nativePushError() : ''
      setError(
        detail
          ? `${t('settings.pushEnableFailed')} (${detail})`
          : t('settings.pushEnableFailed'),
      )
    }
    setBusy(false)
  }

  async function handleDisable(): Promise<void> {
    if (!user) return
    setBusy(true)
    if (native) await disableNativePush(user.id)
    else await unsubscribePush(user.id)
    setSubscribed(false)
    setPermission(native ? await nativePushPermission() : pushPermission())
    setNote('')
    setBusy(false)
  }

  async function handleTest(): Promise<void> {
    setBusy(true)
    setNote('')
    setError('')
    const res = await sendTestPush(t('settings.testTitle'), t('settings.testBody'))
    if (res.ok) {
      setNote(t('settings.testNotificationSent'))
    } else {
      setError(res.error || t('settings.testNotificationFailed'))
    }
    setBusy(false)
  }

  return (
    <div>
      <button type="button" className="link-btn" onClick={onBack}>
        {chevron === '›' ? '‹' : '›'} {t('common.back')}
      </button>
      <div className="card">
        <h2>{t('settings.reminders')}</h2>
        <div className="segmented">
          <button
            type="button"
            className={remindersOn ? 'selected' : ''}
            onClick={() => void toggleReminders(true)}
          >
            {t('settings.on')}
          </button>
          <button
            type="button"
            className={!remindersOn ? 'selected' : ''}
            onClick={() => void toggleReminders(false)}
          >
            {t('settings.off')}
          </button>
        </div>
        <p className="muted">{t('settings.remindersHint')}</p>
      </div>
      <div className="card">
        <h2>{t('settings.phoneNotifications')}</h2>
        <p className="muted">{t('settings.phoneNotificationsHint')}</p>
        {!supported && <div className="error-box">{t('settings.pushUnsupported')}</div>}
        {supported && permission === 'denied' && !subscribed && (
          <div className="error-box">
            {t(native ? 'settings.pushDeniedNative' : 'settings.pushDenied')}
          </div>
        )}
        {supported && subscribed && (
          <p>{t('settings.pushOn')}</p>
        )}
        {supported && !subscribed && permission !== 'denied' && (
          <p className="muted">{t('settings.pushOff')}</p>
        )}
        {note && <div className="card" style={{ margin: '8px 0' }}>{note}</div>}
        {error && <div className="error-box">{error}</div>}
        {supported && !subscribed && permission !== 'denied' && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void handleEnable()}
          >
            {t('settings.enablePhoneNotifications')}
          </button>
        )}
        {supported && subscribed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handleTest()}
            >
              {t('settings.sendTestNotification')}
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => void handleDisable()}
            >
              {t('settings.disablePhoneNotifications')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// Rename the AI companion. The name is saved in user_settings and the
// chat, the dock and the AI itself use it; empty resets to Timora.
function AssistantNameScreen({ onBack }: { onBack: () => void }) {
  const { t, lang } = useLang()
  const { user, settings, refreshProfile } = useAuth()
  const [name, setName] = useState(assistantNameOf(settings))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const chevron = lang === 'ar' ? '‹' : '›'

  async function handleSave(): Promise<void> {
    if (!user) return
    const value = name.trim() || DEFAULT_ASSISTANT_NAME
    setBusy(true)
    setError(false)
    try {
      await saveSettings(user.id, { assistant_name: value })
      await refreshProfile()
      onBack()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button type="button" className="link-btn" onClick={onBack}>
        {chevron === '›' ? '‹' : '›'} {t('common.back')}
      </button>
      <div className="card">
        <h2>{t('settings.assistantName')}</h2>
        <p>{t('settings.assistantNameHint')}</p>
        {error && <div className="error-box">{t('common.saveError')}</div>}
        <div className="field">
          <input
            className="text-input"
            type="text"
            value={name}
            maxLength={20}
            placeholder={t('settings.assistantNamePlaceholder')}
            aria-label={t('settings.assistantNamePlaceholder')}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn"
          disabled={busy || !name.trim()}
          onClick={() => void handleSave()}
        >
          {t('common.save')}
        </button>
      </div>
    </div>
  )
}

const USERNAME_RE = /^[a-z0-9_]{3,20}$/

function AccountScreen({
  onBack,
  startInEdit = false,
}: {
  onBack: () => void
  /** Open directly on the edit form (only the account's own info:
   *  photo, name, @username, phone, email). Used by Settings. */
  startInEdit?: boolean
}) {
  const { t, lang } = useLang()
  const { profile, user, signOut, changePassword, changeEmail, refreshProfile } = useAuth()
  const initials = (profile?.display_name ?? user?.email ?? 'T')
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
  const [profileType, setProfileType] = useState<ProfileType>(
    profile?.profile_type ?? 'student',
  )
  const [showChangePw, setShowChangePw] = useState(false)
  const [currentPw, setCurrentPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [pwDone, setPwDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [showEdit, setShowEdit] = useState(startInEdit)
  const [editName, setEditName] = useState(profile?.display_name ?? '')
  const [editUsername, setEditUsername] = useState(profile?.username ?? '')
  const [editBio, setEditBio] = useState(profile?.bio ?? '')
  const [editGender, setEditGender] = useState<Gender | ''>(
    profile?.gender ?? '',
  )
  const [editPhone, setEditPhone] = useState(profile?.phone ?? '')
  const [editEmail, setEditEmail] = useState(user?.email ?? '')
  const [editPw, setEditPw] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [editErrorKey, setEditErrorKey] = useState<string | null>(null)
  const [editDone, setEditDone] = useState(false)
  const [emailSent, setEmailSent] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoErrorKey, setPhotoErrorKey] = useState<string | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const captchaRef = useRef<HCaptchaFieldHandle | null>(null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)

  const openEdit = () => {
    setEditName(profile?.display_name ?? '')
    setEditUsername(profile?.username ?? '')
    setEditBio(profile?.bio ?? '')
    setEditGender(profile?.gender ?? '')
    setEditPhone(profile?.phone ?? '')
    setEditEmail(user?.email ?? '')
    setEditPw('')
    setEditErrorKey(null)
    setEditDone(false)
    setEmailSent(false)
    setShowEdit(true)
  }

  // Leaving the edit form: back to the account view, or straight back to
  // the Settings menu when the form was opened directly from Settings.
  const exitEdit = () => {
    if (startInEdit) onBack()
    else setShowEdit(false)
  }

  const submitEdit = async () => {
    if (!user) return
    const name = editName.trim()
    const cleanUsername = editUsername.trim().toLowerCase()
    const email = editEmail.trim()
    if (!name) {
      setEditErrorKey('common.saveError')
      return
    }
    if (!USERNAME_RE.test(cleanUsername)) {
      setEditErrorKey('auth.usernameInvalid')
      return
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setEditErrorKey('account.invalidEmail')
      return
    }
    const emailChanged = email !== user.email
    if (emailChanged && !editPw) {
      setEditErrorKey('account.passwordRequired')
      return
    }
    setEditBusy(true)
    setEditErrorKey(null)
    try {
      // Is the new @username free? searchProfiles only returns other
      // users' safe columns, so an exact match there means taken.
      if (cleanUsername !== profile?.username) {
        const matches = await searchProfiles(user.id, cleanUsername)
        if (matches.some((p) => (p.username ?? '').toLowerCase() === cleanUsername)) {
          setEditErrorKey('auth.usernameTaken')
          setEditBusy(false)
          return
        }
      }
      await saveProfile(user.id, {
        display_name: name,
        username: cleanUsername,
        bio: editBio.trim() || null,
        gender: editGender || null,
        phone: editPhone.trim() || null,
      })
      if (emailChanged) {
        const res = await changeEmail(email, editPw)
        if (!res.ok) {
          setEditErrorKey(res.errorKey ?? 'common.saveError')
          setEditBusy(false)
          return
        }
        setEmailSent(true)
      }
      await refreshProfile()
      setEditDone(true)
    } catch {
      setEditErrorKey('common.saveError')
    } finally {
      setEditBusy(false)
    }
  }

  const handlePhotoFile = async (file: File | undefined) => {
    if (!file || !user) return
    if (!file.type.startsWith('image/')) {
      setPhotoErrorKey('account.photoNotImage')
      return
    }
    if (file.size > AVATAR_MAX_BYTES) {
      setPhotoErrorKey('account.photoTooBig')
      return
    }
    setPhotoBusy(true)
    setPhotoErrorKey(null)
    try {
      const oldPath = profile?.avatar_path
      const path = await uploadAvatar(user.id, file)
      await saveProfile(user.id, { avatar_path: path })
      await refreshProfile()
      if (oldPath) void deleteAvatar(oldPath)
    } catch {
      setPhotoErrorKey('common.saveError')
    } finally {
      setPhotoBusy(false)
    }
  }

  const handleRemovePhoto = async () => {
    if (!user || !profile?.avatar_path) return
    const oldPath = profile.avatar_path
    setPhotoBusy(true)
    setPhotoErrorKey(null)
    try {
      await saveProfile(user.id, { avatar_path: null })
      await refreshProfile()
      void deleteAvatar(oldPath)
    } catch {
      setPhotoErrorKey('common.saveError')
    } finally {
      setPhotoBusy(false)
    }
  }

  const switchType = async (pt: ProfileType) => {
    setProfileType(pt)
    if (!user) return
    try {
      await saveProfile(user.id, { profile_type: pt })
      await refreshProfile()
    } catch {
      /* best-effort in phase 1 */
    }
  }

  const submitChangePw = async () => {
    if (newPw !== confirmPw) {
      setErrorKey('auth.passwordsDontMatch')
      return
    }
    if (newPw.length < 12) {
      setErrorKey('auth.weakPassword')
      return
    }
    if (!captchaToken) {
      setErrorKey('auth.fillCaptcha')
      return
    }
    setBusy(true)
    setErrorKey(null)
    const res = await changePassword(currentPw, newPw, captchaToken)
    captchaRef.current?.reset()
    setBusy(false)
    if (!res.ok) {
      setErrorKey(res.errorKey ?? 'auth.somethingWrong')
      return
    }
    setPwDone(true)
    setCurrentPw('')
    setNewPw('')
    setConfirmPw('')
  }

  if (showEdit) {
    const emailChanged = editEmail.trim() !== (user?.email ?? '')
    return (
      <div>
        <button
          type="button"
          className="link-btn"
          onClick={() => exitEdit()}
        >
          {lang === 'ar' ? '›' : '‹'} {t('common.back')}
        </button>
        <div className="card">
          <h2>{t('account.editDetails')}</h2>
          {editDone ? (
            <div className="success-box">
              {t('account.saved')}
              {emailSent && (
                <>
                  <br />
                  {t('account.emailChangeSent')}
                </>
              )}
            </div>
          ) : (
            <>
              {editErrorKey && <div className="error-box">{t(editErrorKey)}</div>}
              <div className="field">
                {photoErrorKey && <div className="error-box">{t(photoErrorKey)}</div>}
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => void handlePhotoFile(e.target.files?.[0])}
                />
                {/* The photo itself is the change control: tap it to pick
                    a new one. Without a photo it shows your initials. */}
                <button
                  type="button"
                  className="photo-picker"
                  disabled={photoBusy}
                  onClick={() => photoInputRef.current?.click()}
                  aria-label={t('account.changePhoto')}
                >
                  {profile?.avatar_path && avatarUrl(profile.avatar_path) ? (
                    <img className="account-photo" src={avatarUrl(profile.avatar_path) ?? ''} alt="" />
                  ) : (
                    <span className="account-photo-placeholder">{initials}</span>
                  )}
                  <span className="photo-picker-badge">📷</span>
                </button>
                {profile?.avatar_path && (
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={photoBusy}
                    onClick={() => void handleRemovePhoto()}
                  >
                    {t('account.removePhoto')}
                  </button>
                )}
              </div>
              <div className="field">
                <label htmlFor="edit-display-name">{t('auth.displayName')}</label>
                <input
                  id="edit-display-name"
                  className="text-input"
                  type="text"
                  value={editName}
                  disabled={editBusy}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-username">{t('auth.username')}</label>
                <input
                  id="edit-username"
                  className="text-input"
                  type="text"
                  autoComplete="username"
                  value={editUsername}
                  disabled={editBusy}
                  onChange={(e) => setEditUsername(e.target.value)}
                />
                <div className="hint">{t('auth.usernameHint')}</div>
              </div>
              <div className="field">
                <label htmlFor="edit-bio">{t('account.bio')}</label>
                <textarea
                  id="edit-bio"
                  className="text-input"
                  rows={3}
                  maxLength={150}
                  placeholder={t('account.bioPlaceholder')}
                  value={editBio}
                  disabled={editBusy}
                  onChange={(e) => setEditBio(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-gender">{t('account.gender')}</label>
                <select
                  id="edit-gender"
                  className="text-input"
                  value={editGender}
                  disabled={editBusy}
                  onChange={(e) =>
                    setEditGender(e.target.value as Gender | '')
                  }
                >
                  <option value="">{t('account.genderNotSet')}</option>
                  <option value="female">{t('account.genderFemale')}</option>
                  <option value="male">{t('account.genderMale')}</option>
                  <option value="other">{t('account.genderOther')}</option>
                  <option value="prefer_not_to_say">
                    {t('account.genderPreferNotToSay')}
                  </option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="edit-phone">{t('account.phone')}</label>
                <input
                  id="edit-phone"
                  className="text-input"
                  type="tel"
                  autoComplete="tel"
                  value={editPhone}
                  disabled={editBusy}
                  onChange={(e) => setEditPhone(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-email">{t('auth.email')}</label>
                <input
                  id="edit-email"
                  className="text-input"
                  type="email"
                  autoComplete="email"
                  value={editEmail}
                  disabled={editBusy}
                  onChange={(e) => setEditEmail(e.target.value)}
                />
              </div>
              {emailChanged && (
                <div className="field">
                  <label htmlFor="edit-password">{t('auth.currentPassword')}</label>
                  <input
                    id="edit-password"
                    className="text-input"
                    type="password"
                    autoComplete="current-password"
                    value={editPw}
                    disabled={editBusy}
                    onChange={(e) => setEditPw(e.target.value)}
                  />
                </div>
              )}
              <button
                type="button"
                className="btn mt-8"
                disabled={editBusy || !editName.trim() || !editUsername.trim() || !editEmail.trim()}
                onClick={() => void submitEdit()}
              >
                {t('common.save')}
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => exitEdit()}
              >
                {t('common.cancel')}
              </button>
            </>
          )}
        </div>
        <VerificationCard />
      </div>
    )
  }

  return (
    <div>
      <button type="button" className="link-btn" onClick={onBack}>
        {lang === 'ar' ? '›' : '‹'} {t('common.back')}
      </button>
      <div className="card">
        {profile?.avatar_path && avatarUrl(profile.avatar_path) ? (
          <img className="account-photo" src={avatarUrl(profile.avatar_path) ?? ''} alt="" />
        ) : (
          <span className="account-photo-placeholder">{initials}</span>
        )}
        <h2>
          {profile?.display_name ?? user?.email}
          {(profile?.is_creator || profile?.is_verified) && <span className="verified-check">✓</span>}
        </h2>
        {profile?.username && <p>@{profile.username}</p>}
        {profile?.bio && <p>{profile.bio}</p>}
        {genderLabel(t, profile?.gender) && (
          <p>
            {t('account.gender')}: {genderLabel(t, profile?.gender)}
          </p>
        )}
        <p>{user?.email}</p>
        {profile?.phone && <p>{profile.phone}</p>}
        {profile?.is_creator && (
          <p>
            <span className="badge-creator">★ {t('creator.badge')}</span>{' '}
            <span className="badge-professional">{t('creator.professional')}</span>
          </p>
        )}
        <p className="muted">{t('auth.signedIn')}</p>
        <button type="button" className="btn secondary mt-8" onClick={openEdit}>
          {t('account.editDetails')}
        </button>
      </div>

      <VerificationCard />

      <div className="card">
        <h2>{t('auth.profileType')}</h2>
        <div className="segmented">
          <button
            type="button"
            className={profileType === 'student' ? 'selected' : ''}
            onClick={() => void switchType('student')}
          >
            {t('auth.student')}
          </button>
          <button
            type="button"
            className={profileType === 'worker' ? 'selected' : ''}
            onClick={() => void switchType('worker')}
          >
            {t('auth.worker')}
          </button>
        </div>
      </div>

      <div className="card">
        <h2>{t('auth.changePassword')}</h2>
        {pwDone ? (
          <div className="success-box">{t('auth.passwordUpdated')}</div>
        ) : showChangePw ? (
          <>
            {errorKey && <div className="error-box">{t(errorKey)}</div>}
            <div className="field">
              <label htmlFor="acc-current-pw">{t('auth.currentPassword')}</label>
              <input
                id="acc-current-pw"
                className="text-input"
                type="password"
                autoComplete="current-password"
                value={currentPw}
                disabled={busy}
                onChange={(e) => setCurrentPw(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="acc-new-pw">{t('auth.newPassword')}</label>
              <input
                id="acc-new-pw"
                className="text-input"
                type="password"
                autoComplete="new-password"
                value={newPw}
                disabled={busy}
                onChange={(e) => setNewPw(e.target.value)}
              />
              <div className="hint">{t('auth.passwordHint')}</div>
            </div>
            <div className="field">
              <label htmlFor="acc-confirm-pw">{t('auth.confirmPassword')}</label>
              <input
                id="acc-confirm-pw"
                className="text-input"
                type="password"
                autoComplete="new-password"
                value={confirmPw}
                disabled={busy}
                onChange={(e) => setConfirmPw(e.target.value)}
              />
            </div>
            <HCaptchaField
              ref={captchaRef}
              onToken={setCaptchaToken}
              language={lang}
            />
            <button
              type="button"
              className="btn mt-8"
              disabled={busy || !currentPw || !newPw || !confirmPw}
              onClick={() => void submitChangePw()}
            >
              {t('common.save')}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setShowChangePw(false)
                setErrorKey(null)
              }}
            >
              {t('common.cancel')}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn secondary"
            onClick={() => setShowChangePw(true)}
          >
            {t('auth.changePassword')}
          </button>
        )}
      </div>

      <button
        type="button"
        className="btn danger"
        onClick={() => {
          if (confirmLogout) void signOut()
          else {
            setConfirmLogout(true)
            window.setTimeout(() => setConfirmLogout(false), 4000)
          }
        }}
      >
        {confirmLogout ? t('account.logOutConfirm') : t('auth.signOut')}
      </button>
    </div>
  )
}

// Account verification (Settings → My account): anyone can ask for the
// gold check. Verified (or creator) accounts see their verified state;
// a pending request shows "under review"; otherwise a button opens the
// request form. A rejected request can be sent again.
function VerificationCard() {
  const { t } = useLang()
  const { user, profile } = useAuth()
  const [request, setRequest] = useState<VerificationRequest | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [sendError, setSendError] = useState(false)

  const verified = Boolean(profile?.is_creator || profile?.is_verified)

  const load = async () => {
    if (!user) return
    setLoading(true)
    setLoadError(false)
    try {
      setRequest(await getMyVerificationRequest(user.id))
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!verified) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, verified])

  const send = async () => {
    if (!user || !message.trim()) return
    setBusy(true)
    setSendError(false)
    try {
      const created = await requestVerification(user.id, message)
      setRequest(created)
      setShowForm(false)
      setMessage('')
    } catch {
      setSendError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <h2>{t('verification.title')}</h2>
      {verified ? (
        <p>
          <span className="verified-check">✓</span> {t('verification.verified')}
        </p>
      ) : loading ? (
        <p className="muted">{t('common.loading')}</p>
      ) : loadError ? (
        <>
          <div className="error-box">{t('common.loadError')}</div>
          <button type="button" className="btn secondary" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </>
      ) : request?.status === 'pending' ? (
        <p className="muted">{t('verification.pending')}</p>
      ) : showForm ? (
        <>
          {sendError && <div className="error-box">{t('common.saveError')}</div>}
          <div className="field">
            <label htmlFor="verification-message">{t('verification.hint')}</label>
            <textarea
              id="verification-message"
              className="text-input"
              rows={4}
              maxLength={500}
              placeholder={t('verification.placeholder')}
              value={message}
              disabled={busy}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn mt-8"
            disabled={busy || !message.trim()}
            onClick={() => void send()}
          >
            {t('verification.send')}
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => {
              setShowForm(false)
              setSendError(false)
            }}
          >
            {t('common.cancel')}
          </button>
        </>
      ) : (
        <>
          {request?.status === 'rejected' && (
            <p className="muted">{t('verification.rejected')}</p>
          )}
          <button
            type="button"
            className="btn secondary"
            onClick={() => setShowForm(true)}
          >
            {t('verification.request')}
          </button>
        </>
      )}
    </div>
  )
}

// Creator only (Settings → Verification requests): every request with
// Approve / Reject on the pending ones. The RPCs refuse non-creators,
// so this screen is also hidden from everyone else.
function VerificationRequestsScreen({ onBack }: { onBack: () => void }) {
  const { t, lang } = useLang()
  const [rows, setRows] = useState<VerificationRequestAdmin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState(false)

  const load = async () => {
    setLoading(true)
    setError(false)
    try {
      setRows(await listVerificationRequests())
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const review = async (id: number, approve: boolean) => {
    setBusyId(id)
    setActionError(false)
    try {
      await reviewVerificationRequest(id, approve)
      await load()
    } catch {
      setActionError(true)
    } finally {
      setBusyId(null)
    }
  }

  const statusLabel = (status: VerificationRequestAdmin['status']) =>
    status === 'pending'
      ? t('verification.statusPending')
      : status === 'approved'
        ? t('verification.statusApproved')
        : t('verification.statusRejected')

  return (
    <div>
      <button type="button" className="link-btn" onClick={onBack}>
        {lang === 'ar' ? '›' : '‹'} {t('common.back')}
      </button>
      <div className="card">
        <h2>{t('verification.requestsTitle')}</h2>
        {actionError && <div className="error-box">{t('common.saveError')}</div>}
        {loading ? (
          <p className="muted">{t('common.loading')}</p>
        ) : error ? (
          <>
            <div className="error-box">{t('common.loadError')}</div>
            <button type="button" className="btn secondary" onClick={() => void load()}>
              {t('common.retry')}
            </button>
          </>
        ) : rows.length === 0 ? (
          <p className="muted">{t('verification.none')}</p>
        ) : (
          rows.map((r) => {
            const initials = r.display_name
              .split(' ')
              .map((w) => w[0])
              .filter(Boolean)
              .slice(0, 2)
              .join('')
              .toUpperCase()
            return (
              <div key={r.id} className="person-row" style={{ alignItems: 'flex-start' }}>
                {r.avatar_path && avatarUrl(r.avatar_path) ? (
                  <img
                    className="lb-row-avatar"
                    src={avatarUrl(r.avatar_path) as string}
                    alt=""
                  />
                ) : (
                  <span className="lb-row-emoji">{initials}</span>
                )}
                <span className="person-info" style={{ cursor: 'default' }}>
                  <span className="person-name">{r.display_name}</span>
                  {r.username && (
                    <span className="person-handle">@{r.username}</span>
                  )}
                  <span>{r.message}</span>
                  <span className="person-handle">
                    {new Date(r.created_at).toLocaleDateString(
                      lang === 'ar' ? 'ar' : lang === 'fr' ? 'fr' : 'en',
                    )}{' '}
                    · <span className="chip">{statusLabel(r.status)}</span>
                  </span>
                  {r.status === 'pending' && (
                    <span className="row-actions" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ width: 'auto', padding: '10px 14px' }}
                        disabled={busyId === r.id}
                        onClick={() => void review(r.id, true)}
                      >
                        {t('social.approve')}
                      </button>
                      <button
                        type="button"
                        className="btn secondary"
                        style={{ width: 'auto', padding: '10px 14px' }}
                        disabled={busyId === r.id}
                        onClick={() => void review(r.id, false)}
                      >
                        {t('social.decline')}
                      </button>
                    </span>
                  )}
                </span>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
