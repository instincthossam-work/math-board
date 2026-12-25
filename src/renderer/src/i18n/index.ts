import { useSettings } from '../state/settings'
import { translate, type Locale } from '../../../shared/i18n'

export { dirFor, LOCALES, translate, type Locale } from '../../../shared/i18n'

export type TFunction = (key: string, params?: Record<string, string | number>) => string

export function useLocale(): Locale {
  return useSettings((s) => s.settings.language)
}

export function useT(): TFunction {
  const locale = useLocale()
  return (key, params) => translate(locale, key, params)
}

/** Non-hook variant for code outside React (toasts, commands). */
export function t(key: string, params?: Record<string, string | number>): string {
  return translate(useSettings.getState().settings.language, key, params)
}
