import type { Segment } from '../../types'

export class SkipEngine {
  private suppressed: Segment[] = []
  private lastTime = 0
  private graceUntil = 0

  userSeek(from: number, to: number, segments: Segment[], now: number) {
    this.graceUntil = now + 1200
    this.lastTime = to
    this.suppressed =
      to < from ? segments.filter((s) => s.start <= to && to < s.end) : []
  }

  dismiss(segment: Segment) {
    this.suppressed.push(segment)
  }

  inspect(time: number, segments: Segment[], now: number) {
    if (now < this.graceUntil) return undefined
    this.suppressed = this.suppressed.filter(
      (s) => time >= s.start - 0.5 && time < s.end + 0.25,
    )
    const from = this.lastTime
    this.lastTime = time
    return segments.find(
      (s) =>
        time < s.end - 0.12 &&
        time >= s.start &&
        from <= time + 0.5 &&
        !this.suppressed.some(
          (blocked) => blocked.start <= time && time < blocked.end,
        ),
    )
  }

  landing(segment: Segment, segments: Segment[]) {
    let end = segment.end
    for (const other of [...segments].sort((a, b) => a.start - b.start)) {
      if (other.start <= end + 0.15 && other.end > end) end = other.end
    }
    this.suppressed.push({ ...segment, end })
    return end + 0.05
  }
}
