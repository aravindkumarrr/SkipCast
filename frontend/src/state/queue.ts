import { create } from 'zustand'
import { api } from '../lib/api'
import type { QueueItem } from '../types'

let pending = Promise.resolve()
export const useQueue = create<{
  items: QueueItem[]
  load: () => Promise<void>
  save: (items: QueueItem[]) => Promise<void>
}>((set) => ({
  items: [],
  load: async () => set({ items: await api('/queue') }),
  save: (items) => {
    const task = pending.then(async () => {
      set({ items: await api('/queue', 'PUT', items) })
    })
    pending = task.catch(() => {})
    return task
  },
}))
