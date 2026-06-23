import { useStore } from '../store'
import { translate } from './index'

/** Hook returning a translate function bound to the current language. */
export function useT() {
  const lang = useStore((s) => s.lang)
  return (key: string) => translate(lang, key)
}
