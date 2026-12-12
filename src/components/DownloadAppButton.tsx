import { Capacitor } from '@capacitor/core'
import { useLang } from '../lib/lang'

// Permanent download link for the Android APK (GitHub release asset).
export const ANDROID_APP_URL =
  'https://github.com/timora706-del/Timora/releases/download/v1.0/Timora.apk'

// "Download the Android app" link, shown on the sign-in page and in
// Settings so people can install Timora on their phone. Hidden inside
// the native Android app itself — there is nothing to download there.
export default function DownloadAppButton({
  variant,
}: {
  variant: 'auth' | 'settings'
}) {
  const { t } = useLang()
  if (Capacitor.isNativePlatform()) return null

  if (variant === 'settings') {
    return (
      <a className="settings-bar" href={ANDROID_APP_URL}>
        <span className="bar-icon">📱</span>
        <span className="bar-text">
          <span className="bar-title">{t('app.downloadAndroid')}</span>
          <span className="bar-value" style={{ display: 'block' }}>
            {t('app.downloadAndroidHint')}
          </span>
        </span>
        <span className="bar-chevron">⬇</span>
      </a>
    )
  }

  return (
    <a className="btn secondary mt-16" href={ANDROID_APP_URL}>
      📱 {t('app.downloadAndroid')}
    </a>
  )
}
