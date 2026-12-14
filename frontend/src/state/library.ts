import { create } from 'zustand'
import { api } from '../lib/api'
import type { HistoryItem } from '../types'

export const useLibrary = create<{
  history: HistoryItem[]
  load: () => Promise<void>
  record: (item: HistoryItem) => Promise<void>
  remove: (ids: string[]) => Promise<void>
}>((set) => ({
  history: [],
  load: async () => set({ history: await api('/history') }),
  record: async (item) => {
    const entry = await api<HistoryItem>('/history', 'PUT', item)
    set((current) => {
      const existing = current.history.find(
        (row) => row.video.id === entry.video.id,
      )
      return existing && existing.watched_at > entry.watched_at
        ? current
        : {
            history: [
              entry,
              ...current.history.filter(
                (row) => row.video.id !== entry.video.id,
              ),
            ],
          }
    })
  },
  remove: async (ids) =>
    set({ history: await api('/history/delete', 'POST', ids) }),
}))
