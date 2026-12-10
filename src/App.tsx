import { useEffect, useMemo, useRef, useState } from 'react'
import { AuthProvider, useAuth } from './lib/auth'
import { LangContext } from './lib/lang'
import { isRTL, translate, type Language } from './lib/i18n'
import { getTheme, themeCssVars, type ThemeId } from './lib/themes'
import AuthScreens, { type AuthView } from './components/AuthScreens'
import Shell from './components/Shell'

// Timora public app — phase 1: shell + auth.
// Splash (700ms) → auth gate (sign-in / sign-up / OTP / forgot) → shell.
// Language, Day/Night and theme live in localStorage until the user signs
// in, then the saved user_settings win and are applied.

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function store(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable */
  }
}

function AppInner() {
  const { user, settings, ready, configured } = useAuth()
  const [lang, setLangState] = useState<Language>(() =>
    readStored<Language>('timora-lang', 'en'),
  )
  const [night, setNightState] = useState<boolean>(() =>
    readStored<boolean>('timora-night', false),
  )
  const [themeId, setThemeIdState] = useState<ThemeId>(() =>
    readStored<ThemeId>('timora-theme', 'midnight-ocean'),
  )
  const [view, setView] = useState<AuthView>('signin')
  const [email, setEmail] = useState('')
  const [splash, setSplash] = useState(true)
  const appliedSettingsFor = useRef<string | null>(null)

  // Splash: logo + name + slogan, 700ms.
  useEffect(() => {
    const id = window.setTimeout(() => setSplash(false), 700)
    return () => window.clearTimeout(id)
  }, [])

  // Saved user settings win once the user is signed in.
  useEffect(() => {
    if (!settings || !user) return
    if (appliedSettingsFor.current === user.id) return
    appliedSettingsFor.current = user.id
    setLangState(settings.language)
    setNightState(settings.appearance === 'night')
    setThemeIdState(settings.theme_id)
  }, [settings, user])

  // Reset the settings-applied marker on sign-out so the next sign-in
  // re-applies that account's settings.
  useEffect(() => {
    if (!user) appliedSettingsFor.current = null
  }, [user])

  const setLang = (l: Language) => {
    setLangState(l)
    store('timora-lang', l)
    document.documentElement.lang = l
  }
  const setNight = (n: boolean) => {
    setNightState(n)
    store('timora-night', n)
  }
  const setThemeId = (id: ThemeId) => {
    setThemeIdState(id)
    store('timora-theme', id)
  }

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const langValue = useMemo(
    () => ({ lang, t: (key: string) => translate(lang, key), setLang }),
    // setLang is stable enough via closure over setLangState; lang drives t.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang],
  )

  const theme = getTheme(themeId)
  const vars = themeCssVars(theme, night)
  const t = (key: string) => translate(lang, key)

  return (
    <LangContext.Provider value={langValue}>
      <div
        className="phone-shell"
        dir={isRTL(lang) ? 'rtl' : 'ltr'}
        style={vars as React.CSSProperties}
      >
        {splash || !ready ? (
          <div className="splash">
            <img className="logo-big" src="/timora-logo.svg" alt="Timora" />
            <h1>{t('app.name')}</h1>
            <p className="slogan">{t('app.slogan')}</p>
          </div>
        ) : !user ? (
          <AuthScreens
            view={view}
            onView={setView}
            email={email}
            onEmail={setEmail}
            night={night}
            lang={lang}
          />
        ) : (
          <Shell night={night} onNight={setNight} themeId={themeId} onThemeId={setThemeId} />
        )}
        {!configured && !user && !splash && (
          <div style={{ padding: '0 20px 20px' }}>
            <div className="info-box">{t('auth.notConfigured')}</div>
          </div>
        )}
      </div>
    </LangContext.Provider>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  )
}
