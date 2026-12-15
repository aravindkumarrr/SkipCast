import type { Category, Override, Segment, Settings } from '../../frontend/src/types.ts'

export const categories: Category[] = ['sponsor', 'segue', 'self_promo_cta', 'intro_outro_filler']

export function mergeSegments(raw: Segment[], edits: Override[], settings: Settings, duration: number | null): Segment[] {
  const markers: Segment[] = []
  for (const category of categories) {
    const sorted = raw.filter((item) => item.category === category).sort((a, b) => a.start - b.start)
    let group: Segment[] = []
    let end = 0
    function emit() {
      if (!group.length) return
      const sponsor = group.find((item) => item.source === 'sponsorblock')
      const anchor = sponsor ?? group[0]
      const combined = Boolean(sponsor && group.some((item) => item.source !== 'sponsorblock'))
      const confidence = Math.min(1, Math.max(...group.map((item) => item.confidence)) + (combined ? 0.06 : 0))
      const start = Math.max(0, group[0].start - settings.padding)
      const paddedEnd = Math.min(duration ?? Infinity, end + settings.padding)
      if ((!sponsor && end - group[0].start < 3) || confidence < settings.confidence || paddedEnd <= start) return
      const reason = [...new Set(group.map((item) => item.reason))].join(' · ')
      markers.push({ ...anchor, start, end: paddedEnd, confidence, reason })
    }
    for (const marker of sorted) {
      const gap = group[0]?.source === 'heuristic' && marker.source === 'heuristic' ? 1.5 : 0
      if (group.length && marker.start > end + gap) {
        emit()
        group = []
        end = 0
      }
      group.push(marker)
      end = Math.max(end, marker.end)
    }
    emit()
  }

  const removed = new Set(edits.flatMap((edit) => edit.target ? [edit.target] : []))
  return markers.filter((marker) => !removed.has(marker.id))
    .concat(edits.flatMap((edit) => edit.segment ? [edit.segment] : []))
    .sort((a, b) => a.start - b.start)
}
