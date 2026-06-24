import { create } from 'zustand'
import { getDevice } from './core/devices'
import { getModifierDef } from './core/modifiers'
import type { ModifierInstance } from './core/types'
import type { Lang } from './i18n'

let idCounter = 0
const nextId = () => `m${++idCounter}`

export type Region = 'ntsc' | 'pal'
export type Theme = 'dark' | 'light'
export type Tool =
  | 'none'
  | 'pencil'
  | 'eyedropper'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'fill'
  | 'select'

type EditMap = Record<string, number>

const HISTORY_LIMIT = 100
/** edits + undo/redo stacks reset together (per image / per platform) */
const FRESH_EDITS = { edits: {} as EditMap, editPast: [] as EditMap[], editFuture: [] as EditMap[] }

/** dimensions of the device's working image for the given opts */
function resKey(deviceId: string, opts: Record<string, number>): string {
  const { width, height } = getDevice(deviceId).resolution(opts)
  return `${width}x${height}`
}

interface AppState {
  deviceId: string
  opts: Record<string, number>
  modifiers: ModifierInstance[]
  source: HTMLImageElement | null
  baseName: string
  region: Region
  lang: Lang
  theme: Theme

  tool: Tool
  /** current paint colour, packed 0xRRGGBB */
  paintColor: number
  /** manual per-pixel edits, keyed `"x,y"`, value packed 0xRRGGBB */
  edits: EditMap
  /** undo/redo snapshots of `edits` (scoped to the current image + platform) */
  editPast: EditMap[]
  editFuture: EditMap[]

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

  setTool: (tool: Tool) => void
  setPaintColor: (rgb: number) => void
  /** snapshot the current edits onto the undo stack — call once per edit gesture */
  beginEdit: () => void
  /** merge a batch of per-pixel overrides (one colour-slot of a знакоместо) */
  applyEdits: (entries: Record<string, number>) => void
  clearEdits: () => void
  undo: () => void
  redo: () => void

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

  tool: 'none',
  paintColor: 0xffffff,
  edits: {},
  editPast: [],
  editFuture: [],

  setLang: (lang) => set({ lang }),

  toggleLang: () => set((s) => ({ lang: s.lang === 'ru' ? 'en' : 'ru' })),

  toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),

  setSource: (img, name) => set({ source: img, baseName: name }),

  setDevice: (id) =>
    // palette and cell grid differ per device — manual edits no longer apply
    set({ deviceId: id, opts: { ...getDevice(id).defaults }, ...FRESH_EDITS }),

  setOpt: (key, value) =>
    set((s) => {
      const opts = { ...s.opts, [key]: value }
      // a resolution change invalidates the pixel coordinates of existing edits
      return resKey(s.deviceId, opts) === resKey(s.deviceId, s.opts)
        ? { opts }
        : { opts, ...FRESH_EDITS }
    }),

  setOpts: (partial) =>
    set((s) => {
      const opts = { ...s.opts, ...partial }
      return resKey(s.deviceId, opts) === resKey(s.deviceId, s.opts)
        ? { opts }
        : { opts, ...FRESH_EDITS }
    }),

  resetOpts: () => set((s) => ({ opts: { ...getDevice(s.deviceId).defaults }, ...FRESH_EDITS })),

  setRegion: (region) =>
    set((s) => {
      const d = getDevice(s.deviceId)
      // re-apply the fullscreen preset for the newly chosen region
      const preset = region === 'pal' && d.fullscreenPal ? d.fullscreenPal : d.fullscreen
      return { region, opts: { ...s.opts, ...preset }, ...FRESH_EDITS }
    }),

  setFullscreen: () =>
    set((s) => {
      const d = getDevice(s.deviceId)
      const preset = s.region === 'pal' && d.fullscreenPal ? d.fullscreenPal : d.fullscreen
      return { opts: { ...s.opts, ...preset }, ...FRESH_EDITS }
    }),

  setTool: (tool) => set({ tool }),

  setPaintColor: (paintColor) => set({ paintColor }),

  beginEdit: () =>
    set((s) => ({
      editPast: [...s.editPast, s.edits].slice(-HISTORY_LIMIT),
      editFuture: [],
    })),

  applyEdits: (entries) => set((s) => ({ edits: { ...s.edits, ...entries } })),

  clearEdits: () => set((s) => ({ editPast: [...s.editPast, s.edits].slice(-HISTORY_LIMIT), editFuture: [], edits: {} })),

  undo: () =>
    set((s) => {
      if (!s.editPast.length) return s
      const prev = s.editPast[s.editPast.length - 1]
      return {
        edits: prev,
        editPast: s.editPast.slice(0, -1),
        editFuture: [s.edits, ...s.editFuture],
      }
    }),

  redo: () =>
    set((s) => {
      if (!s.editFuture.length) return s
      const next = s.editFuture[0]
      return {
        edits: next,
        editPast: [...s.editPast, s.edits].slice(-HISTORY_LIMIT),
        editFuture: s.editFuture.slice(1),
      }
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
