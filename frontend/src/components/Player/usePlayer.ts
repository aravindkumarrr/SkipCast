import { useEffect, useRef, useState } from 'react'
import { youtube, type YouTubePlayer } from '../../lib/youtube'

export function usePlayer(
  id: string,
  initial: number,
  onEnd: () => void,
  autoplay = false,
) {
  const mount = useRef<HTMLDivElement>(null)
  const player = useRef<YouTubePlayer | null>(null)
  const readyEnd = useRef(onEnd)
  readyEnd.current = onEnd
  const [state, setState] = useState(0)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [duration, setDuration] = useState(0)
  const [time, setTime] = useState(initial)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(100)
  const [muted, setMuted] = useState(false)

  useEffect(() => {
    let cancelled = false
    let instance: YouTubePlayer | undefined
    let frame = 0
    let updated = 0
    const surface = document.createElement('div')
    mount.current?.append(surface)
    const sample = () => {
      const p = player.current
      if (!p) return
      setTime(p.getCurrentTime() || 0)
      setDuration(p.getDuration() || 0)
      setBuffered(p.getVideoLoadedFraction() || 0)
    }
    function tick(now: number) {
      if (now - updated >= 250) {
        sample()
        updated = now
      }
      frame = requestAnimationFrame(tick)
    }
    youtube()
      .then((YT) => {
        if (cancelled) return
        instance = new YT.Player(surface, {
          videoId: id,
          playerVars: {
            autoplay: autoplay ? 1 : 0,
            controls: 0,
            disablekb: 1,
            modestbranding: 1,
            rel: 0,
            playsinline: 1,
            origin: location.origin,
            start: Math.floor(initial),
          },
          events: {
            onReady: (e) => {
              if (cancelled) return
              player.current = e.target
              setReady(true)
              frame = requestAnimationFrame(tick)
            },
            onError: (e) =>
              setError(
                [101, 150].includes(e.data)
                  ? 'The creator has disabled embedded playback.'
                  : 'This video could not be played here (YouTube error ' +
                      e.data +
                      ').',
              ),
            onStateChange: (e) => {
              setState(e.data)
              sample()
              if (e.data === 0) readyEnd.current()
            },
          },
        })
      })
      .catch((e) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      player.current = null
      instance?.destroy()
      surface.remove()
    }
  }, [id, initial, autoplay])

  useEffect(() => {
    player.current?.setVolume(volume)
    if (muted) player.current?.mute()
    else player.current?.unMute()
  }, [ready, volume, muted])
  function seek(target: number) {
    const p = player.current
    if (!p) return
    const value = Math.max(0, Math.min(p.getDuration() || Infinity, target))
    p.seekTo(value, true)
    setTime(value)
  }
  function togglePlay() {
    const p = player.current
    if (p?.getPlayerState() === 1) p.pauseVideo()
    else p?.playVideo()
  }
  return {
    mount,
    player,
    state,
    error,
    ready,
    duration,
    time,
    buffered,
    volume,
    muted,
    setVolume,
    setMuted,
    seek,
    togglePlay,
  }
}
