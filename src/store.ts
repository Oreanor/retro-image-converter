import { create } from 'zustand'
import { getDevice } from './core/devices'
import { getModifierDef } from './core/modifiers'
import type { ModifierInstance } from './core/types'
import type { Lang } from './i18n'

let idCounter = 0
const nextId = () => `m${++idCounter}`

export type Region = 'ntsc' | 'pal'
export type Theme = 'dark' | 'light'

interface AppState {
  deviceId: string
  opts: Record<string, number>
  modifiers: ModifierInstance[]
  source: HTMLImageElement | null
  baseName: string
  region: Region
  lang: Lang
  theme: Theme

  setLang: (lang: Lang) => void
  toggleLang: () => void
  toggleTheme: () => void
  setSource: (img: HTMLImageElement, name: string) => void
  setDevice: (id: string) => void
  setOpt: (key: string, value: number) => void
  setOpts: (partial: Record<string, number>) => void
  resetOpts: () => void
  setRegion: (region: Region) => void
  setFullscreen: () => void

  addModifier: (type: string) => void
  removeModifier: (id: string) => void
  moveModifier: (id: string, dir: -1 | 1) => void
  toggleModifier: (id: string) => void
  toggleChannel: (id: string, ch: 'r' | 'g' | 'b') => void
  setParam: (id: string, key: string, value: number) => void
}

export const useStore = create<AppState>((set) => ({
  deviceId: 'zx',
  opts: { ...getDevice('zx').defaults },
  modifiers: [],
  source: null,
  baseName: 'image',
  region: 'ntsc',
  lang: 'ru',
  theme: 'dark',

  setLang: (lang) => set({ lang }),

  toggleLang: () => set((s) => ({ lang: s.lang === 'ru' ? 'en' : 'ru' })),

  toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),

  setSource: (img, name) => set({ source: img, baseName: name }),

  setDevice: (id) => set({ deviceId: id, opts: { ...getDevice(id).defaults } }),

  setOpt: (key, value) => set((s) => ({ opts: { ...s.opts, [key]: value } })),

  setOpts: (partial) => set((s) => ({ opts: { ...s.opts, ...partial } })),

  resetOpts: () => set((s) => ({ opts: { ...getDevice(s.deviceId).defaults } })),

  setRegion: (region) =>
    set((s) => {
      const d = getDevice(s.deviceId)
      // re-apply the fullscreen preset for the newly chosen region
      const preset = region === 'pal' && d.fullscreenPal ? d.fullscreenPal : d.fullscreen
      return { region, opts: { ...s.opts, ...preset } }
    }),

  setFullscreen: () =>
    set((s) => {
      const d = getDevice(s.deviceId)
      const preset = s.region === 'pal' && d.fullscreenPal ? d.fullscreenPal : d.fullscreen
      return { opts: { ...s.opts, ...preset } }
    }),

  addModifier: (type) =>
    set((s) => {
      const def = getModifierDef(type)
      if (!def) return s
      const inst: ModifierInstance = {
        id: nextId(),
        type,
        enabled: true,
        ch: { r: true, g: true, b: true },
        params: { ...def.defaults },
      }
      return { modifiers: [...s.modifiers, inst] }
    }),

  removeModifier: (id) => set((s) => ({ modifiers: s.modifiers.filter((m) => m.id !== id) })),

  moveModifier: (id, dir) =>
    set((s) => {
      const i = s.modifiers.findIndex((m) => m.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= s.modifiers.length) return s
      const next = s.modifiers.slice()
      ;[next[i], next[j]] = [next[j], next[i]]
      return { modifiers: next }
    }),

  toggleModifier: (id) =>
    set((s) => ({
      modifiers: s.modifiers.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m)),
    })),

  toggleChannel: (id, ch) =>
    set((s) => ({
      modifiers: s.modifiers.map((m) =>
        m.id === id ? { ...m, ch: { ...m.ch, [ch]: !m.ch[ch] } } : m,
      ),
    })),

  setParam: (id, key, value) =>
    set((s) => ({
      modifiers: s.modifiers.map((m) =>
        m.id === id ? { ...m, params: { ...m.params, [key]: value } } : m,
      ),
    })),
}))
