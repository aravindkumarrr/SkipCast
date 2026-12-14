import { useEffect, useState } from 'react'
import type { YouTubePlayer } from '../../lib/youtube'
import type { RefObject } from 'react'
import { create } from 'zustand'

const useTimer = create<{
  end: number | 'video' | null
  setEnd: (end: number | 'video' | null) => void
}>((set) => ({ end: null, setEnd: (end) => set({ end }) }))

export function useSleep(
  player: RefObject<YouTubePlayer | null>,
  volume: number,
  time: number,
  duration: number,
  playing: boolean,
  speed: number,
) {
  const { end, setEnd } = useTimer()
  const [now, setNow] = useState(Date.now())
  const [expired, setExpired] = useState(false)
  const remaining =
    end === 'video'
      ? duration
        ? (duration - time) / speed
        : null
      : end === null
        ? null
        : Math.max(0, (end - now) / 1000)
  useEffect(() => {
    if (typeof end !== 'number') return
    const interval = setInterval(() => setNow(Date.now()), 160)
    return () => clearInterval(interval)
  }, [end])
  useEffect(() => {
    const target = player.current
    if (!target) return
    if (
      remaining === null ||
      remaining >= 10 ||
      (end === 'video' && !playing)
    ) {
      target.setVolume(volume)
      return
    }
    target.setVolume(Math.round((volume * remaining) / 10))
    if (remaining <= 0.05 && end !== 'video') {
      target.pauseVideo()
      setEnd(null)
      setExpired(true)
    }
  }, [remaining, end, volume, player, playing])
  function start(minutes: number | 'video') {
    const stamp = Date.now()
    setExpired(false)
    setNow(stamp)
    setEnd(minutes === 'video' ? minutes : stamp + minutes * 60000)
  }
  return {
    end,
    remaining,
    expired,
    start,
    extend(minutes: number) {
      if (typeof end === 'number') setEnd(end + minutes * 60000)
      else start(minutes)
    },
    cancel() {
      setEnd(null)
      setExpired(false)
      player.current?.setVolume(volume)
    },
    videoEnded() {
      if (end !== 'video') return false
      setEnd(null)
      setExpired(true)
      player.current?.setVolume(volume)
      return true
    },
  }
}
