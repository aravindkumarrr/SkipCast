import { useEffect, useRef, useState } from 'react'
import type { Segment } from '../../types'
import { SkipEngine } from './skipEngine'

export function useSkip(
  time: number,
  playing: boolean,
  segments: Segment[],
  mode: 'auto' | 'prompt',
  seek: (n: number) => void,
) {
  const engine = useRef(new SkipEngine()).current
  const [offer, setOffer] = useState<{
    segment: Segment
    until: number
  } | null>(null)
  const [countdown, setCountdown] = useState(5)
  const [skipped, setSkipped] = useState<Segment>()
  function skip(segment: Segment) {
    seek(engine.landing(segment, segments))
    setOffer(null)
    setSkipped(segment)
  }
  useEffect(() => {
    if (!playing) return
    if (offer) {
      if (time < offer.segment.start - 0.25 || time >= offer.segment.end)
        setOffer(null)
      return
    }
    const target = engine.inspect(time, segments, performance.now())
    if (!target) return
    if (mode === 'auto') skip(target)
    else {
      setCountdown(5)
      setOffer({ segment: target, until: Date.now() + 5000 })
    }
  }, [time, playing, segments, mode, offer])
  useEffect(() => {
    if (!offer) return
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((offer.until - Date.now()) / 1000))
      setCountdown(seconds)
      if (!seconds) {
        engine.dismiss(offer.segment)
        setOffer(null)
      }
    }, 120)
    return () => clearInterval(timer)
  }, [offer, engine])
  useEffect(() => {
    if (!skipped) return
    const timer = setTimeout(() => setSkipped(undefined), 4200)
    return () => clearTimeout(timer)
  }, [skipped])
  return {
    offer: offer?.segment,
    countdown,
    skipped,
    skip,
    dismiss() {
      if (offer) engine.dismiss(offer.segment)
      setOffer(null)
    },
    manualSeek(target: number) {
      engine.userSeek(time, target, segments, performance.now())
      setOffer(null)
      seek(target)
    },
  }
}
