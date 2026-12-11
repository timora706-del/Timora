import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase, supabaseConfigured } from './supabase'
import {
  createDefaultSettings,
  createProfileRow,
  loadProfile,
  loadSettings,
  type Profile,
  type ProfileType,
  type UserSettings,
} from './profile'

// Auth state + operations for Timora.
// Auth is Supabase Auth, email + 6-digit OTP codes — never email links.
// hCaptcha token is passed as `captchaToken` on sign-up, sign-in,
// password reset, code resend and the change-password check.

export interface SignUpInput {
  email: string
  password: string
  displayName: string
  username: string
  profileType: ProfileType
  captchaToken?: string
}

export interface SignInInput {
  email: string
  password: string
  captchaToken?: string
}

export interface AuthResult {
  ok: boolean
  errorKey?: string
}

interface PendingSignup {
  email: string
  displayName: string
  username: string
  profileType: ProfileType
}

const PENDING_KEY = 'timora-pending-signup'

function readPending(): PendingSignup | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    return raw ? (JSON.parse(raw) as PendingSignup) : null
  } catch {
    return null
  }
}

function writePending(p: PendingSignup | null): void {
  try {
    if (p) sessionStorage.setItem(PENDING_KEY, JSON.stringify(p))
    else sessionStorage.removeItem(PENDING_KEY)
  } catch {
    /* storage unavailable — pending data stays in memory only */
  }
}

function mapError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  if (/expired/i.test(msg)) return 'auth.codeExpired'
  if (/otp|one-time|token/i.test(msg) && /invalid|incorrect|wrong|expired/i.test(msg))
    return 'auth.invalidCode'
  if (/already registered|user already exists/i.test(msg)) return 'auth.emailTaken'
  if (/invalid login|invalid email or password/i.test(msg)) return 'auth.invalidCredentials'
  if (/password/i.test(msg) && /weak|short|least|characters|uppercase|lowercase|digit|symbol/i.test(msg))
    return 'auth.weakPassword'
  if (/username/i.test(msg) && /duplicate|unique|taken|exists/i.test(msg))
    return 'auth.usernameTaken'
  if (/network|fetch failed|failed to fetch/i.test(msg)) return 'auth.networkError'
  return 'auth.somethingWrong'
}

interface AuthContextValue {
  configured: boolean
  ready: boolean
  user: User | null
  session: Session | null
  profile: Profile | null
  settings: UserSettings | null
  signUp: (input: SignUpInput) => Promise<AuthResult>
  verifySignupCode: (email: string, code: string) => Promise<AuthResult>
  signIn: (input: SignInInput) => Promise<AuthResult>
  requestPasswordReset: (email: string, captchaToken?: string) => Promise<AuthResult>
  verifyRecoveryCode: (email: string, code: string) => Promise<AuthResult>
  setNewPassword: (password: string) => Promise<AuthResult>
  resendSignupCode: (email: string, captchaToken?: string) => Promise<AuthResult>
  resendRecoveryCode: (email: string, captchaToken?: string) => Promise<AuthResult>
  changePassword: (
    currentPassword: string,
    newPassword: string,
    captchaToken?: string,
  ) => Promise<AuthResult>
  changeEmail: (
    newEmail: string,
    currentPassword: string,
  ) => Promise<AuthResult>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>.')
  return ctx
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [ready, setReady] = useState(false)

  const loadUserData = useCallback(async (u: User) => {
    try {
      const [p, s] = await Promise.all([loadProfile(u.id), loadSettings(u.id)])
      setProfile(p)
      setSettings(s)
      if (!p) {
        // Signed in but no profile row yet (e.g. verification completed
        // before the profile was created): create it now.
        const pending = readPending()
        const created = await createProfileRow({
          id: u.id,
          display_name:
            pending?.displayName ??
            (u.user_metadata?.display_name as string | undefined) ??
            u.email?.split('@')[0] ??
            'Timora',
          email: u.email ?? pending?.email ?? '',
          username:
            pending?.username ?? `user_${u.id.replace(/-/g, '').slice(0, 8)}`,
          profile_type: pending?.profileType ?? 'student',
        })
        setProfile(created)
        writePending(null)
        const ds = await createDefaultSettings(u.id)
        setSettings(ds)
      } else if (!s) {
        const ds = await createDefaultSettings(u.id)
        setSettings(ds)
      }
    } catch {
      // Profile/settings load is best-effort here; the app shell still
      // renders and the account screen surfaces the error.
    }
  }, [])

  useEffect(() => {
    if (!supabase) {
      setReady(true)
      return
    }
    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setUser(data.session?.user ?? null)
      setReady(true)
      if (data.session?.user) void loadUserData(data.session.user)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!mounted) return
      setSession(s)
      setUser(s?.user ?? null)
      if (s?.user) void loadUserData(s.user)
      else {
        setProfile(null)
        setSettings(null)
      }
    })
    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [loadUserData])

  const refreshProfile = useCallback(async () => {
    if (user) await loadUserData(user)
  }, [user, loadUserData])

  const value = useMemo<AuthContextValue>(() => {
    const noClient = (): AuthResult => ({ ok: false, errorKey: 'auth.notConfigured' })

    async function signUp(input: SignUpInput): Promise<AuthResult> {
      if (!supabase) return noClient()
      const { error, data } = await supabase.auth.signUp({
        email: input.email,
        password: input.password,
        options: { captchaToken: input.captchaToken },
      })
      if (error) return { ok: false, errorKey: mapError(error) }
      writePending({
        email: input.email,
        displayName: input.displayName,
        username: input.username,
        profileType: input.profileType,
      })
      // If email confirmation were off, sign-up returns a session at once.
      if (data.session?.user) await loadUserData(data.session.user)
      return { ok: true }
    }

    async function verifySignupCode(email: string, code: string): Promise<AuthResult> {
      if (!supabase) return noClient()
      const { error, data } = await supabase.auth.verifyOtp({
        email,
        token: code,
        type: 'signup',
      })
      if (error) return { ok: false, errorKey: mapError(error) }
      if (data.session?.user) await loadUserData(data.session.user)
      return { ok: true }
    }

    async function signIn(input: SignInInput): Promise<AuthResult> {
      if (!supabase) return noClient()
      const { error } = await supabase.auth.signInWithPassword({
        email: input.email,
        password: input.password,
        options: { captchaToken: input.captchaToken },
      })
      if (error) return { ok: false, errorKey: mapError(error) }
      return { ok: true }
    }

    async function requestPasswordReset(
      email: string,
      captchaToken?: string,
    ): Promise<AuthResult> {
      if (!supabase) return noClient()
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        captchaToken,
      })
      if (error) return { ok: false, errorKey: mapError(error) }
      return { ok: true }
    }

    async function verifyRecoveryCode(email: string, code: string): Promise<AuthResult> {
      if (!supabase) return noClient()
      const { error } = await supabase.auth.verifyOtp({
        email,
        token: code,
        type: 'recovery',
      })
      if (error) return { ok: false, errorKey: mapError(error) }
      return { ok: true }
    }

    async function setNewPassword(password: string): Promise<AuthResult> {
      if (!supabase) return noClient()
      const { error } = await supabase.auth.updateUser({ password })
      if (error) return { ok: false, errorKey: mapError(error) }
      return { ok: true }
    }

    async function resendSignupCode(
      email: string,
      captchaToken?: string,
    ): Promise<AuthResult> {
      if (!supabase) return noClient()
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: { captchaToken },
      })
      if (error) return { ok: false, errorKey: mapError(error) }
      return { ok: true }
    }

    async function resendRecoveryCode(
      email: string,
      captchaToken?: string,
    ): Promise<AuthResult> {
      return requestPasswordReset(email, captchaToken)
    }

    async function changePassword(
      currentPassword: string,
      newPassword: string,
      captchaToken?: string,
    ): Promise<AuthResult> {
      if (!supabase) return noClient()
      const email = user?.email
      if (!email) return { ok: false, errorKey: 'auth.somethingWrong' }
      // Verify the current password first (spends the captcha token).
      const check = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
        options: { captchaToken },
      })
      if (check.error) {
        return {
          ok: false,
          errorKey: /captcha/i.test(check.error.message)
            ? 'auth.fillCaptcha'
            : 'auth.wrongCurrentPassword',
        }
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) return { ok: false, errorKey: mapError(error) }
      return { ok: true }
    }

    async function changeEmail(
      newEmail: string,
      currentPassword: string,
    ): Promise<AuthResult> {
      if (!supabase) return noClient()
      const email = user?.email
      if (!email) return { ok: false, errorKey: 'auth.somethingWrong' }
      // Verify the current password first: an email change must prove
      // the account owner asked for it. Supabase then sends a
      // confirmation email to the NEW address; the address only changes
      // once the user confirms it there.
      const check = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      })
      if (check.error) {
        return { ok: false, errorKey: 'auth.wrongCurrentPassword' }
      }
      const { error } = await supabase.auth.updateUser({ email: newEmail })
      if (error) return { ok: false, errorKey: mapError(error) }
      return { ok: true }
    }

    async function signOut(): Promise<void> {
      if (!supabase) return
      await supabase.auth.signOut()
      writePending(null)
    }

    return {
      configured: supabaseConfigured,
      ready,
      user,
      session,
      profile,
      settings,
      signUp,
      verifySignupCode,
      signIn,
      requestPasswordReset,
      verifyRecoveryCode,
      setNewPassword,
      resendSignupCode,
      resendRecoveryCode,
      changePassword,
      changeEmail,
      signOut,
      refreshProfile,
    }
  }, [ready, user, session, profile, settings, loadUserData, refreshProfile])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
