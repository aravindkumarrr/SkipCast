import type { LLMLimitsProfile, Settings } from '../types'

export const profileDefaults: LLMLimitsProfile = {
  rpm: null,
  rpd: null,
  tpm: null,
  tpd: null,
  input_tpm: null,
  output_tpm: null,
  margin: 20,
  concurrency: 1,
  max_tokens: 400,
  chunk_tokens: 1800,
  reset_utc: '00:00',
}
export const defaults: Settings = {
  behavior: {
    sponsor: 'skip',
    segue: 'skip',
    self_promo_cta: 'skip',
    intro_outro_filler: 'ignore',
  },
  confidence: 0.63,
  padding: 0.5,
  mode: 'auto',
  step: 10,
  speed: 1,
  quality: 'default',
  captions: false,
  language: 'en',
  caption_size: 22,
  caption_background: 0.8,
  full_transcript: false,
  model: 'openai/gpt-oss-20b',
  profiles: {},
  shortcuts: {},
}
