import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'

// 6-box OTP code input: one digit per box, auto-advance on entry,
// backspace moves back, paste fills all boxes at once.

const LENGTH = 6

interface OtpCodeProps {
  onComplete: (code: string) => void
  disabled?: boolean
}

export default function OtpCode({ onComplete, disabled }: OtpCodeProps) {
  const [digits, setDigits] = useState<string[]>(Array(LENGTH).fill(''))
  const refs = useRef<(HTMLInputElement | null)[]>([])

  const emit = (next: string[]) => {
    const code = next.join('')
    if (code.length === LENGTH && /^\d{6}$/.test(code)) onComplete(code)
  }

  const setDigit = (index: number, value: string) => {
    const d = value.replace(/\D/g, '').slice(-1)
    setDigits((prev) => {
      const next = [...prev]
      next[index] = d
      emit(next)
      return next
    })
    if (d && index < LENGTH - 1) refs.current[index + 1]?.focus()
  }

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      e.preventDefault()
      refs.current[index - 1]?.focus()
      setDigits((prev) => {
        const next = [...prev]
        next[index - 1] = ''
        return next
      })
    }
  }

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, LENGTH)
    if (!text) return
    const next = Array(LENGTH).fill('')
    for (let i = 0; i < text.length; i++) next[i] = text[i]
    setDigits(next)
    emit(next)
    const focusIndex = Math.min(text.length, LENGTH - 1)
    refs.current[focusIndex]?.focus()
  }

  return (
    <div className="otp-row">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          className="otp-box"
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          value={d}
          disabled={disabled}
          onChange={(e) => setDigit(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          aria-label={`Digit ${i + 1}`}
        />
      ))}
    </div>
  )
}
