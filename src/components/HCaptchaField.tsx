import { forwardRef, useImperativeHandle, useRef } from 'react'
import HCaptcha from '@hcaptcha/react-hcaptcha'

// hCaptcha widget for Timora auth forms.
// Uses the PUBLIC sitekey only — the secret key lives in Supabase and is
// never in the app. The one-time token is handed to the parent and must be
// sent to Supabase Auth as `captchaToken`; the challenge resets after
// every auth call.

export const HCAPTCHA_SITEKEY = '965e8c72-4356-41b0-b212-e0c4894ccb4e'

export interface HCaptchaFieldHandle {
  reset: () => void
}

interface HCaptchaFieldProps {
  onToken: (token: string | null) => void
  theme?: 'light' | 'dark'
  language?: string
}

type HCaptchaInstance = { resetCaptcha: () => void }

const HCaptchaField = forwardRef<HCaptchaFieldHandle, HCaptchaFieldProps>(
  function HCaptchaField({ onToken, theme = 'light', language = 'en' }, ref) {
    const innerRef = useRef<HCaptchaInstance | null>(null)

    useImperativeHandle(ref, () => ({
      reset: () => {
        innerRef.current?.resetCaptcha()
        onToken(null)
      },
    }))

    return (
      <HCaptcha
        sitekey={HCAPTCHA_SITEKEY}
        onVerify={(token: string) => onToken(token)}
        onExpire={() => onToken(null)}
        onError={() => onToken(null)}
        theme={theme}
        languageOverride={language}
        ref={(el: unknown) => {
          innerRef.current = el as HCaptchaInstance | null
        }}
      />
    )
  },
)

export default HCaptchaField
