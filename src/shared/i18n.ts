import ar from './locales/ar.json'
import en from './locales/en.json'

export type Locale = 'en' | 'ar'

export const LOCALES: Locale[] = ['en', 'ar']

const DICTIONARIES: Record<Locale, Record<string, string>> = { en, ar }

export function dirFor(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr'
}

/**
 * Translates a semantic key. Falls back to English, then to the key itself,
 * so a missing translation degrades to readable text instead of crashing.
 * `{name}` placeholders are filled from `params`.
 *
 * Lives in `shared/` so both the renderer and the main process (native menu)
 * read the same dictionaries.
 */
export function translate(locale: Locale, key: string, params?: Record<string, string | number>): string {
  const template = DICTIONARIES[locale][key] ?? DICTIONARIES.en[key] ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match))
}
