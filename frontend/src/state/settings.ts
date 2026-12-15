import { create } from 'zustand'
import { api } from '../lib/api'
import type { Settings } from '../types'
import { defaults } from '../lib/settingsDefaults'

export { profileDefaults } from '../lib/settingsDefaults'

export const useSettings = create<{
  settings: Settings
  load: () => Promise<void>
  save: (settings: Settings) => Promise<void>
}>((set) => ({
  settings: defaults,
  load: async () => set({ settings: await api('/settings') }),
  save: async (settings) =>
    set({ settings: await api('/settings', 'PUT', settings) }),
}))
