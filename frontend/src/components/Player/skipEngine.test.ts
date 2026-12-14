import { describe, expect, it } from 'vitest'
import type { Segment } from '../../types'
import { SkipEngine } from './skipEngine'

const sponsor: Segment = {
  id: 'ad',
  start: 10,
  end: 20,
  category: 'sponsor',
  confidence: 1,
  source: 'sponsorblock',
  reason: 'Sponsor read',
}
const segue: Segment = {
  ...sponsor,
  id: 'segue',
  start: 19,
  end: 23,
  category: 'segue',
}

describe('skip engine', () => {
  it('lands past touching or overlapping skippable segments', () => {
    const engine = new SkipEngine()
    expect(engine.inspect(10, [sponsor, segue], 0)).toBe(sponsor)
    expect(engine.landing(sponsor, [sponsor, segue])).toBeCloseTo(23.05)
    expect(engine.inspect(10.5, [sponsor, segue], 100)).toBeUndefined()
    expect(engine.inspect(22, [sponsor, segue], 250)).toBeUndefined()
    expect(engine.inspect(23.1, [sponsor, segue], 500)).toBeUndefined()
  })
  it('lets the user rewind into a segment and watches for future passes', () => {
    const engine = new SkipEngine()
    engine.userSeek(25, 15, [sponsor], 100)
    expect(engine.inspect(15.6, [sponsor], 1500)).toBeUndefined()
    expect(engine.inspect(20.5, [sponsor], 2000)).toBeUndefined()
    engine.userSeek(21, 8, [sponsor], 2001)
    expect(engine.inspect(9, [sponsor], 3300)).toBeUndefined()
    expect(engine.inspect(10.5, [sponsor], 3850)).toBe(sponsor)
  })
  it('honors dismissal until playback leaves the segment', () => {
    const engine = new SkipEngine()
    engine.dismiss(sponsor)
    expect(engine.inspect(14, [sponsor], 2000)).toBeUndefined()
    engine.inspect(21, [sponsor], 3000)
    engine.inspect(9, [sponsor], 4000)
    expect(engine.inspect(11, [sponsor], 4500)).toBe(sponsor)
  })
})
