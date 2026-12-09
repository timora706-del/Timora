import { createContext, useContext } from 'react'
import { translate, type Language } from './i18n'

export interface LangValue {
  lang: Language
  t: (key: string) => string
  setLang: (l: Language) => void
}

export const LangContext = createContext<LangValue>({
  lang: 'en',
  t: (k: string) => translate('en', k),
  setLang: () => {},
})

export function useLang(): LangValue {
  return useContext(LangContext)
}
