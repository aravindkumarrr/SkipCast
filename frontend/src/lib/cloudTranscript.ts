import type { Category, Segment, TranscriptLine } from '../types'

export const maxTranscriptCharacters = 200_000
export const maxTranscriptLines = 5_000

type Cue = { category: Category; score: number; pattern: RegExp; reason: string }
const rules: Cue[] = [
  { category: 'sponsor', score: 5, pattern: /\b(?:sponsored by|brought to you by|thanks? to .{1,60} for sponsoring)\b/i, reason: 'Explicit sponsor introduction' },
  { category: 'sponsor', score: 4, pattern: /\b(?:use (?:my |our |the )?(?:promo |discount )?code|promo code|discount code)\b/i, reason: 'Promo code' },
  { category: 'sponsor', score: 3, pattern: /\b\d+\s*(?:%|percent)\s*(?:off|discount)\b/i, reason: 'Percentage discount' },
  { category: 'segue', score: 5, pattern: /\b(?:but first[, ]+a word from|back to (?:the show|our conversation|the episode)|before we get back|quick word from)\b/i, reason: 'Sponsor transition' },
  { category: 'self_promo_cta', score: 5, pattern: /\b(?:like and subscribe|please subscribe|hit (?:the |that )?(?:like button|bell|subscribe button)|ring (?:the |that )?bell|join (?:our |my |the )?(?:patreon|discord))\b/i, reason: 'Channel call to action' },
  { category: 'intro_outro_filler', score: 4, pattern: /\b(?:welcome (?:back )?to (?:the|another) (?:show|podcast|episode)|thank(?:s| you) (?:so much )?for (?:watching|listening))\b/i, reason: 'Episode greeting or sign-off' },
]

const timedLine = /^\[?(?:(\d+):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\]?\s*[-–]?\s*(.*)$/
const sentenceEnd = /[.!?]["'”’]?$/

export function cloudTranscript(raw: string): { lines: TranscriptLine[]; segments: Segment[] } {
  if (raw.length > maxTranscriptCharacters)
    throw Error('The hosted version accepts up to 200,000 transcript characters.')

  const found: Array<{ text: string; start: number }> = []
  let start = -5
  for (const row of raw.split(/\r?\n/)) {
    const text = row.trim()
    if (!text) continue
    const match = timedLine.exec(text)
    if (match) {
      start = Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number('0.' + (match[4] || '0'))
      if (Number.isFinite(start)) found.push({ text: match[5], start })
    } else {
      const previous = found.at(-1)
      if (previous && !previous.text) previous.text = text
      else {
        start += 5
        found.push({ text, start })
      }
    }
  }
  const sorted = found.filter((line) => line.text).sort((a, b) => a.start - b.start)
  if (!sorted.length || sorted.length > maxTranscriptLines)
    throw Error('Paste between 1 and 5,000 caption lines for the hosted scan.')

  const lines = sorted.map((line, index) => ({
    ...line, duration: Math.max(0.2, (sorted[index + 1]?.start ?? (line.start + 5)) - line.start),
  }))
  const segments: Segment[] = []
  const endOfTranscript = lines.at(-1)!.start + lines.at(-1)!.duration

  for (const [index, line] of lines.entries()) {
    const previous = lines[index - 1]
    const canJoin = previous && line.start - previous.start - previous.duration <= 1.5 && !sentenceEnd.test(previous.text)
    const prefix = canJoin ? previous.text.slice(-100) + ' ' : ''
    const window = prefix + line.text

    for (const rule of rules) {
      if (rule.category === 'intro_outro_filler' && line.start > 45 && line.start < endOfTranscript - 45) continue
      const hit = rule.pattern.exec(window)
      if (!hit || hit.index + hit[0].length <= prefix.length) continue
      const segmentStart = canJoin && hit.index < prefix.length ? previous.start : line.start
      segments.push({
        id: 'heuristic-' + rule.category + '-' + segmentStart.toFixed(1),
        category: rule.category, source: 'heuristic', reason: rule.reason,
        start: segmentStart, end: line.start + line.duration,
        confidence: Math.min(0.94, 0.48 + rule.score * 0.08),
      })
    }
  }
  return { lines, segments }
}
