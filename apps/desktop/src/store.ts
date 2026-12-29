import { create } from 'zustand'
import type { Template, Layer } from './types'
export const emptyTemplate = (): Template => ({ layers: [], mode: 'main', format: 'jpg', size: 500 })
type Store = {
  template: Template; selected: string | null; history: Template[]; future: Template[]; dirty: boolean
  setDirty: (dirty: boolean) => void
  update: (next: Template, record?: boolean) => void
  select: (id: string | null) => void
  patch: (id: string, change: Partial<Layer>) => void
  undo: () => void; redo: () => void
}
export const useEditor = create<Store>((set, get) => ({
  template: emptyTemplate(), selected: null, history: [], future: [], dirty: false,
  setDirty: dirty => set({ dirty }),
  update: (next, record = true) => set(s => ({ template: next, dirty: record, ...(record ? { history: [...s.history.slice(-49), s.template], future: [] } : { history: [], future: [] }) })),
  select: selected => set({ selected }),
  patch: (id, change) => { const t = get().template; get().update({ ...t, layers: t.layers.map(l => l.id === id ? { ...l, ...change } : l) }) },
  undo: () => { const s = get(); if (s.history.length) set({ dirty: true, template: s.history.at(-1)!, history: s.history.slice(0,-1), future: [...s.future,s.template] }) },
  redo: () => { const s = get(); if (s.future.length) set({ dirty: true, template: s.future.at(-1)!, future: s.future.slice(0,-1), history: [...s.history,s.template] }) },
}))
