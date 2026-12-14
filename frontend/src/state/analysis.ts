import { create } from 'zustand'
import type { Analysis } from '../types'

export const emptyAnalysis: Analysis = {
  stage: 'idle',
  message: '',
  segments: [],
  transcript: [],
  transcript_error: '',
  overrides: [],
  skip_llm: false,
  reset_at: null,
}
export const useAnalysis = create<{
  video: string
  data: Analysis
  paused: boolean
  select: (id: string) => void
  update: (id: string, data: Analysis) => void
  pause: (paused: boolean) => void
}>((set) => ({
  video: '',
  data: emptyAnalysis,
  paused: false,
  select: (video) => set({ video, data: emptyAnalysis, paused: false }),
  update: (id, data) =>
    set((current) => {
      if (id !== current.video) return current
      const previous = current.data
      const segments =
        JSON.stringify(previous.segments) === JSON.stringify(data.segments)
          ? previous.segments
          : data.segments
      const transcript =
        JSON.stringify(previous.transcript) === JSON.stringify(data.transcript)
          ? previous.transcript
          : data.transcript
      const unchanged =
        previous.stage === data.stage &&
        previous.message === data.message &&
        previous.reset_at === data.reset_at &&
        previous.skip_llm === data.skip_llm &&
        previous.transcript_error === data.transcript_error &&
        segments === previous.segments &&
        transcript === previous.transcript &&
        JSON.stringify(previous.overrides) === JSON.stringify(data.overrides)
      return unchanged ? current : { data: { ...data, segments, transcript } }
    }),
  pause: (paused) => set({ paused }),
}))
