export type Category =
  | 'sponsor'
  | 'segue'
  | 'self_promo_cta'
  | 'intro_outro_filler'
export type Behavior = 'skip' | 'show' | 'ignore'
export interface Segment {
  id: string
  start: number
  end: number
  category: Category
  confidence: number
  source: 'sponsorblock' | 'heuristic' | 'llm' | 'manual'
  reason: string
}
export interface TranscriptLine {
  text: string
  start: number
  duration: number
}
export interface VideoMeta {
  id: string
  title: string
  channel: string
  description: string
  thumbnail: string
  duration: number | null
  notice?: string
}
export interface HistoryItem {
  video: VideoMeta
  position: number
  watched_at: number
}
export interface QueueItem {
  id: string
  video: VideoMeta
}
export interface LLMLimitsProfile {
  rpm: number | null
  rpd: number | null
  tpm: number | null
  tpd: number | null
  input_tpm: number | null
  output_tpm: number | null
  margin: number
  concurrency: number
  max_tokens: number
  chunk_tokens: number
  reset_utc: string
}
export interface Settings {
  behavior: Record<Category, Behavior>
  confidence: number
  padding: number
  mode: 'auto' | 'prompt'
  step: number
  speed: number
  quality: string
  captions: boolean
  language: string
  caption_size: number
  caption_background: number
  full_transcript: boolean
  model: string
  profiles: Record<string, LLMLimitsProfile>
  shortcuts: Record<string, string[]>
}
export interface Override {
  target: string | null
  segment: Segment | null
}
export interface Analysis {
  stage: string
  message: string
  segments: Segment[]
  transcript: TranscriptLine[]
  transcript_error: string
  overrides: Override[]
  skip_llm: boolean
  reset_at: number | null
}
export interface Usage {
  requests_min: number
  tokens_min: number
  tokens_day: number
  requests_day: number
  reset_at: number
}
