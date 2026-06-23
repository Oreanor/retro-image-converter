import en from './en.json'
import ru from './ru.json'

export type Lang = 'ru' | 'en'

const dicts: Record<Lang, Record<string, string>> = { ru, en }

/** Translate a key; unknown keys fall back to the key itself (handy for
 *  literals that need no translation, e.g. "2x2" or "Floyd-Steinberg"). */
export function translate(lang: Lang, key: string): string {
  return dicts[lang][key] ?? key
}
