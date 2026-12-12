import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useLang } from '../lib/lang'
import type { Language } from '../lib/i18n'
import type { ProfileType } from '../lib/profile'
import HCaptchaField, { type HCaptchaFieldHandle } from './HCaptchaField'
import OtpCode from './OtpCode'
import DownloadAppButton from './DownloadAppButton'

// Auth screens for Timora: sign-in, sign-up (with @username + Student/Worker
// choice), forgot password, 6-box OTP code, new password.
// All auth calls send the hCaptcha token as `captchaToken`; the challenge
// resets after every call (the token is one-time).

export type AuthView =
  | 'signin'
  | 'signup'
  | 'forgot'
  | 'otp-signup'
  | 'otp-recovery'
  | 'new-password'

interface AuthScreensProps {
  view: AuthView
  onView: (v: AuthView) => void
  email: string
  onEmail: (e: string) => void
  night: boolean
  lang: Language
}

function useCaptcha() {
  const [token, setToken] = useState<string | null>(null)
  const ref = useRef<HCaptchaFieldHandle | null>(null)
  const reset = () => ref.current?.reset()
  return { token, setToken, ref, reset }
}

const USERNAME_RE = /^[a-z0-9_]{3,20}$/

export default function AuthScreens({
  view,
  onView,
  email,
  onEmail,
  night,
  lang,
}: AuthScreensProps) {
  const { t } = useLang()
  const { configured } = useAuth()

  return (
    <div className="auth-screen">
      <div className="auth-inner">
        <img className="auth-logo" src="/timora-logo.svg" alt="Timora" />
        {!configured && <div className="info-box">{t('auth.notConfigured')}</div>}
        {view === 'signin' && (
          <SignInScreen onView={onView} onEmail={onEmail} night={night} lang={lang} />
        )}
        {view === 'signup' && (
          <SignUpScreen
            onView={onView}
            email={email}
            onEmail={onEmail}
            night={night}
            lang={lang}
          />
        )}
        {view === 'forgot' && (
          <ForgotScreen onView={onView} onEmail={onEmail} night={night} lang={lang} />
        )}
        {view === 'otp-signup' && (
          <OtpScreen
            mode="signup"
            email={email}
            onView={onView}
            night={night}
            lang={lang}
          />
        )}
        {view === 'otp-recovery' && (
          <OtpScreen
            mode="recovery"
            email={email}
            onView={onView}
            night={night}
            lang={lang}
          />
        )}
        {view === 'new-password' && <NewPasswordScreen onView={onView} />}
      </div>
    </div>
  )
}

function ErrorBox({ errorKey }: { errorKey: string | null }) {
  const { t } = useLang()
  if (!errorKey) return null
  return <div className="error-box">{t(errorKey)}</div>
}

function SignInScreen({
  onView,
  onEmail,
  night,
  lang,
}: {
  onView: (v: AuthView) => void
  onEmail: (e: string) => void
  night: boolean
  lang: Language
}) {
  const { t } = useLang()
  const { signIn, configured } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const captcha = useCaptcha()

  const submit = async () => {
    if (!captcha.token) {
      setErrorKey('auth.fillCaptcha')
      return
    }
    setBusy(true)
    setErrorKey(null)
    const res = await signIn({ email: email.trim(), password, captchaToken: captcha.token })
    captcha.reset()
    setBusy(false)
    if (!res.ok) setErrorKey(res.errorKey ?? 'auth.somethingWrong')
    // On success the session listener in AuthProvider signs the user in.
  }

  return (
    <>
      <h1>{t('app.welcome')}</h1>
      <p className="subtitle">{t('app.slogan')}</p>
      <ErrorBox errorKey={errorKey} />
      <div className="field">
        <label htmlFor="signin-email">{t('auth.email')}</label>
        <input
          id="signin-email"
          className="text-input"
          type="email"
          autoComplete="email"
          placeholder={t('auth.emailPlaceholder')}
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="signin-password">{t('auth.password')}</label>
        <input
          id="signin-password"
          className="text-input"
          type="password"
          autoComplete="current-password"
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <HCaptchaField
        ref={captcha.ref}
        onToken={captcha.setToken}
        theme={night ? 'dark' : 'light'}
        language={lang}
      />
      <button
        type="button"
        className="btn mt-8"
        disabled={busy || !configured || !email.trim() || !password}
        onClick={submit}
      >
        {t('auth.signIn')}
      </button>
      <div className="center">
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            onEmail(email.trim())
            onView('forgot')
          }}
        >
          {t('auth.forgotPassword')}
        </button>
      </div>
      <div className="auth-switch">
        {t('auth.noAccount')}{' '}
        <button type="button" className="link-btn" onClick={() => onView('signup')}>
          {t('auth.signUp')}
        </button>
      </div>
      <DownloadAppButton variant="auth" />
    </>
  )
}

function SignUpScreen({
  onView,
  email,
  onEmail,
  night,
  lang,
}: {
  onView: (v: AuthView) => void
  email: string
  onEmail: (e: string) => void
  night: boolean
  lang: Language
}) {
  const { t } = useLang()
  const { signUp, configured } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const [username, setUsername] = useState('')
  const [emailValue, setEmailValue] = useState(email)
  const [password, setPassword] = useState('')
  const [profileType, setProfileType] = useState<ProfileType>('student')
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const captcha = useCaptcha()

  const submit = async () => {
    const cleanUsername = username.trim().toLowerCase()
    if (!USERNAME_RE.test(cleanUsername)) {
      setErrorKey('auth.usernameInvalid')
      return
    }
    if (password.length < 12) {
      setErrorKey('auth.weakPassword')
      return
    }
    if (!captcha.token) {
      setErrorKey('auth.fillCaptcha')
      return
    }
    setBusy(true)
    setErrorKey(null)
    const res = await signUp({
      email: emailValue.trim(),
      password,
      displayName: displayName.trim(),
      username: cleanUsername,
      profileType,
      captchaToken: captcha.token,
    })
    captcha.reset()
    setBusy(false)
    if (!res.ok) {
      setErrorKey(res.errorKey ?? 'auth.somethingWrong')
      return
    }
    onEmail(emailValue.trim())
    onView('otp-signup')
  }

  return (
    <>
      <h1>{t('app.createAccountTitle')}</h1>
      <p className="subtitle">{t('app.slogan')}</p>
      <ErrorBox errorKey={errorKey} />
      <div className="field">
        <label htmlFor="signup-name">{t('auth.displayName')}</label>
        <input
          id="signup-name"
          className="text-input"
          type="text"
          autoComplete="name"
          value={displayName}
          disabled={busy}
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="signup-username">{t('auth.username')}</label>
        <input
          id="signup-username"
          className="text-input"
          type="text"
          autoComplete="username"
          autoCapitalize="off"
          autoCorrect="off"
          value={username}
          disabled={busy}
          onChange={(e) => setUsername(e.target.value.toLowerCase())}
        />
        <div className="hint">{t('auth.usernameHint')}</div>
      </div>
      <div className="field">
        <label htmlFor="signup-email">{t('auth.email')}</label>
        <input
          id="signup-email"
          className="text-input"
          type="email"
          autoComplete="email"
          placeholder={t('auth.emailPlaceholder')}
          value={emailValue}
          disabled={busy}
          onChange={(e) => setEmailValue(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="signup-password">{t('auth.password')}</label>
        <input
          id="signup-password"
          className="text-input"
          type="password"
          autoComplete="new-password"
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="hint">{t('auth.passwordHint')}</div>
      </div>
      <div className="field">
        <label>{t('auth.profileType')}</label>
        <div className="segmented">
          <button
            type="button"
            className={profileType === 'student' ? 'selected' : ''}
            onClick={() => setProfileType('student')}
          >
            {t('auth.student')}
          </button>
          <button
            type="button"
            className={profileType === 'worker' ? 'selected' : ''}
            onClick={() => setProfileType('worker')}
          >
            {t('auth.worker')}
          </button>
        </div>
      </div>
      <HCaptchaField
        ref={captcha.ref}
        onToken={captcha.setToken}
        theme={night ? 'dark' : 'light'}
        language={lang}
      />
      <button
        type="button"
        className="btn mt-8"
        disabled={
          busy ||
          !configured ||
          !displayName.trim() ||
          !username.trim() ||
          !emailValue.trim() ||
          !password
        }
        onClick={submit}
      >
        {t('auth.createAccount')}
      </button>
      <div className="auth-switch">
        {t('auth.haveAccount')}{' '}
        <button type="button" className="link-btn" onClick={() => onView('signin')}>
          {t('auth.signIn')}
        </button>
      </div>
    </>
  )
}

function ForgotScreen({
  onView,
  onEmail,
  night,
  lang,
}: {
  onView: (v: AuthView) => void
  onEmail: (e: string) => void
  night: boolean
  lang: Language
}) {
  const { t } = useLang()
  const { requestPasswordReset, configured } = useAuth()
  const [emailValue, setEmailValue] = useState('')
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const captcha = useCaptcha()

  const submit = async () => {
    if (!captcha.token) {
      setErrorKey('auth.fillCaptcha')
      return
    }
    setBusy(true)
    setErrorKey(null)
    const res = await requestPasswordReset(emailValue.trim(), captcha.token)
    captcha.reset()
    setBusy(false)
    if (!res.ok) {
      setErrorKey(res.errorKey ?? 'auth.somethingWrong')
      return
    }
    onEmail(emailValue.trim())
    onView('otp-recovery')
  }

  return (
    <>
      <h1>{t('auth.resetPassword')}</h1>
      <p className="subtitle">{t('auth.checkEmail')}</p>
      <ErrorBox errorKey={errorKey} />
      <div className="field">
        <label htmlFor="forgot-email">{t('auth.email')}</label>
        <input
          id="forgot-email"
          className="text-input"
          type="email"
          autoComplete="email"
          placeholder={t('auth.emailPlaceholder')}
          value={emailValue}
          disabled={busy}
          onChange={(e) => setEmailValue(e.target.value)}
        />
      </div>
      <HCaptchaField
        ref={captcha.ref}
        onToken={captcha.setToken}
        theme={night ? 'dark' : 'light'}
        language={lang}
      />
      <button
        type="button"
        className="btn mt-8"
        disabled={busy || !configured || !emailValue.trim()}
        onClick={submit}
      >
        {t('auth.continue')}
      </button>
      <div className="center">
        <button type="button" className="link-btn" onClick={() => onView('signin')}>
          {t('auth.back')}
        </button>
      </div>
    </>
  )
}

function OtpScreen({
  mode,
  email,
  onView,
  night,
  lang,
}: {
  mode: 'signup' | 'recovery'
  email: string
  onView: (v: AuthView) => void
  night: boolean
  lang: Language
}) {
  const { t } = useLang()
  const { verifySignupCode, verifyRecoveryCode, resendSignupCode, resendRecoveryCode } =
    useAuth()
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(60)
  const [resent, setResent] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const captcha = useCaptcha()

  useEffect(() => {
    if (cooldown <= 0) return
    const id = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => window.clearInterval(id)
  }, [cooldown])

  const verify = async (code: string) => {
    setBusy(true)
    setErrorKey(null)
    const res =
      mode === 'signup'
        ? await verifySignupCode(email, code)
        : await verifyRecoveryCode(email, code)
    setBusy(false)
    if (!res.ok) {
      setErrorKey(res.errorKey ?? 'auth.somethingWrong')
      setAttempt((a) => a + 1) // clear the boxes so the user retypes
      return
    }
    if (mode === 'recovery') onView('new-password')
    // Signup: the session listener signs the user in automatically.
  }

  const resend = async () => {
    if (cooldown > 0) return
    if (!captcha.token) {
      setErrorKey('auth.fillCaptcha')
      return
    }
    setBusy(true)
    setErrorKey(null)
    const res =
      mode === 'signup'
        ? await resendSignupCode(email, captcha.token)
        : await resendRecoveryCode(email, captcha.token)
    captcha.reset()
    setBusy(false)
    if (!res.ok) {
      setErrorKey(res.errorKey ?? 'auth.somethingWrong')
      return
    }
    setResent(true)
    setCooldown(60)
  }

  return (
    <>
      <h1>{t('auth.enterCode')}</h1>
      <p className="subtitle">
        {t('auth.codeSentTo')} <strong>{email}</strong>
        <br />
        {t('auth.codeHint')}
      </p>
      <ErrorBox errorKey={errorKey} />
      {resent && <div className="success-box">{t('auth.checkEmail')}</div>}
      <OtpCode key={attempt} onComplete={verify} disabled={busy} />
      <HCaptchaField
        ref={captcha.ref}
        onToken={captcha.setToken}
        theme={night ? 'dark' : 'light'}
        language={lang}
      />
      <button
        type="button"
        className="btn secondary mt-8"
        disabled={busy || cooldown > 0}
        onClick={resend}
      >
        {cooldown > 0
          ? `${t('auth.resendIn')} ${cooldown}${t('auth.seconds')}`
          : t('auth.resendCode')}
      </button>
      <div className="center">
        <button
          type="button"
          className="link-btn"
          onClick={() => onView(mode === 'signup' ? 'signup' : 'forgot')}
        >
          {t('auth.back')}
        </button>
      </div>
    </>
  )
}

function NewPasswordScreen({ onView }: { onView: (v: AuthView) => void }) {
  const { t } = useLang()
  const { setNewPassword } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (password !== confirm) {
      setErrorKey('auth.passwordsDontMatch')
      return
    }
    if (password.length < 12) {
      setErrorKey('auth.weakPassword')
      return
    }
    setBusy(true)
    setErrorKey(null)
    const res = await setNewPassword(password)
    setBusy(false)
    if (!res.ok) {
      setErrorKey(res.errorKey ?? 'auth.somethingWrong')
      return
    }
    setDone(true)
  }

  return (
    <>
      <h1>{t('auth.resetPassword')}</h1>
      <ErrorBox errorKey={errorKey} />
      {done ? (
        <>
          <div className="success-box">{t('auth.passwordUpdated')}</div>
          <button type="button" className="btn" onClick={() => onView('signin')}>
            {t('auth.signIn')}
          </button>
        </>
      ) : (
        <>
          <div className="field">
            <label htmlFor="new-password">{t('auth.newPassword')}</label>
            <input
              id="new-password"
              className="text-input"
              type="password"
              autoComplete="new-password"
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="hint">{t('auth.passwordHint')}</div>
          </div>
          <div className="field">
            <label htmlFor="confirm-password">{t('auth.confirmPassword')}</label>
            <input
              id="confirm-password"
              className="text-input"
              type="password"
              autoComplete="new-password"
              value={confirm}
              disabled={busy}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn"
            disabled={busy || !password || !confirm}
            onClick={submit}
          >
            {t('auth.save')}
          </button>
        </>
      )}
    </>
  )
}
