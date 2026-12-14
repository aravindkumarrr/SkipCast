import { useEffect, useImperativeHandle, useState, type Ref } from 'react'
import {
  Captions,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  ExternalLink,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  Timer,
  VideoOff,
  Volume2,
  VolumeX,
  WandSparkles,
} from 'lucide-react'
import type { Action } from '../../lib/actions'
import { clock } from '../../lib/api'
import { actionTitle } from '../../lib/shortcuts'
import type { Segment, Settings, TranscriptLine, VideoMeta } from '../../types'
import { activeLine } from '../Transcript/Transcript'
import { categoryName, ProgressBar } from './ProgressBar'
import { SleepTimer } from './SleepTimer'
import { usePlayer } from './usePlayer'
import { useSkip } from './useSkip'
import { useSleep } from './useSleep'

export interface PlayerCommands {
  act: (action: Action) => boolean
  seek: (time: number) => void
}
interface PlayerProps {
  commands: Ref<PlayerCommands>
  video: VideoMeta
  initial: number
  autoplay: boolean
  settings: Settings
  segments: Segment[]
  skip: Segment[]
  lines: TranscriptLine[]
  action: (action: Action) => void
  onEnd: () => void
  onTime: (time: number) => void
  onDuration: (duration: number) => void
  onPlaying: (playing: boolean) => void
  theater: boolean
  editing: boolean
  resize: (segment: Segment, edge: 'start' | 'end', value: number) => void
  settingsPanel?: React.ReactNode
}

export function Player({
  commands,
  video,
  initial,
  autoplay,
  settings,
  segments,
  skip: candidates,
  lines,
  action,
  onEnd,
  onTime,
  onDuration,
  onPlaying,
  theater,
  editing,
  resize,
  settingsPanel,
}: PlayerProps) {
  const [hidden, setHidden] = useState(false)
  const [sleepOpen, setSleepOpen] = useState(false)
  const [actualSpeed, setActualSpeed] = useState(settings.speed)
  const p = usePlayer(video.id, initial, ended, autoplay)
  const duration = p.duration || video.duration || 0
  const timer = useSleep(
    p.player,
    p.volume,
    p.time,
    duration,
    p.state === 1,
    actualSpeed,
  )
  const skip = useSkip(p.time, p.state === 1, candidates, settings.mode, p.seek)
  const title = (a: Action) => actionTitle(settings, a)
  function ended() {
    if (!timer.videoEnded()) onEnd()
  }
  function setRate(rate: number) {
    p.player.current?.setPlaybackRate(rate)
    setActualSpeed(rate)
  }
  function adjustRate(direction: number) {
    const rates = p.player.current?.getAvailablePlaybackRates() ?? []
    const target =
      direction === 1
        ? rates.find((rate) => rate > actualSpeed)
        : [...rates].reverse().find((rate) => rate < actualSpeed)
    if (target !== undefined) setRate(target)
  }
  useEffect(() => {
    onTime(p.time)
  }, [p.time, onTime])
  useEffect(() => {
    onDuration(duration)
  }, [duration, onDuration])
  useEffect(() => {
    onPlaying(p.state === 1)
  }, [p.state, onPlaying])
  useEffect(() => {
    if (p.ready) setRate(settings.speed)
  }, [p.ready, settings.speed])
  useEffect(() => {
    if (settings.quality !== 'default')
      p.player.current?.setPlaybackQuality?.(settings.quality)
  }, [p.ready, settings.quality])

  useImperativeHandle(commands, () => ({
    seek: skip.manualSeek,
    act(a) {
      switch (a) {
        case 'togglePlay':
          p.togglePlay()
          break
        case 'seekBack':
          skip.manualSeek(p.time - settings.step)
          break
        case 'seekForward':
          skip.manualSeek(p.time + settings.step)
          break
        case 'toggleMute':
          p.setMuted((muted) => !muted)
          break
        case 'toggleVideo':
          setHidden((hidden) => !hidden)
          break
        case 'toggleSleep':
          setSleepOpen((open) => !open)
          break
        case 'speedDown':
          adjustRate(-1)
          break
        case 'speedUp':
          adjustRate(1)
          break
        case 'skipCurrent': {
          const segment = segments.find(
            (s) => s.start <= p.time && p.time < s.end,
          )
          if (segment) skip.skip(segment)
          break
        }
        default:
          return false
      }
      return true
    },
  }))
  const caption = settings.captions
    ? lines[activeLine(lines, p.time)]
    : undefined
  function button(a: Action, icon: React.ReactNode, pressed?: boolean) {
    return (
      <button
        className={'icon ' + (pressed ? 'active' : '')}
        type="button"
        aria-label={title(a)}
        aria-pressed={pressed}
        title={title(a)}
        onClick={() => action(a)}
      >
        {icon}
      </button>
    )
  }
  return (
    <section className="player-card" aria-label="YouTube player">
      <div className="screen">
        {!p.ready && !p.error && (
          <div className="screen-placeholder">
            <Clapperboard size={29} />
            <span>Loading player…</span>
          </div>
        )}
        <div className="iframe-mount" ref={p.mount} />
        {hidden && (
          <div className="audio-cover">
            <img src={video.thumbnail} alt="" />
            <span>
              <VideoOff size={15} /> Audio only
            </span>
          </div>
        )}
        {caption && (
          <div className="caption-overlay">
            <span
              style={{
                fontSize: settings.caption_size,
                background: 'rgb(0 0 0 / ' + settings.caption_background + ')',
              }}
            >
              {caption.text}
            </span>
          </div>
        )}
        {p.error && (
          <div className="player-error">
            <Clapperboard size={30} />
            <p>{p.error}</p>
            <a
              className="button"
              href={'https://www.youtube.com/watch?v=' + video.id}
              target="_blank"
              rel="noreferrer"
            >
              Open on YouTube <ExternalLink size={15} />
            </a>
          </div>
        )}
        {skip.offer && (
          <div className="skip-toast" role="status">
            <span>
              Skip {categoryName[skip.offer.category].toLowerCase()}?{' '}
              <small>{skip.countdown}s</small>
            </span>
            <button
              className="button primary"
              onClick={() => skip.offer && skip.skip(skip.offer)}
            >
              Skip
            </button>
            <button className="text-button" onClick={skip.dismiss}>
              Dismiss
            </button>
          </div>
        )}
        {!skip.offer && skip.skipped && (
          <div className="skip-toast" role="status">
            <WandSparkles size={16} />
            <span>
              Skipped {categoryName[skip.skipped.category].toLowerCase()}
            </span>
            <button
              className="text-button"
              onClick={() =>
                skip.skipped && skip.manualSeek(skip.skipped.start)
              }
            >
              Undo
            </button>
          </div>
        )}
      </div>
      <div className="player-controls">
        <ProgressBar
          time={p.time}
          duration={duration}
          buffered={p.buffered}
          segments={segments}
          seek={skip.manualSeek}
          resize={editing ? resize : undefined}
        />
        <div className="control-row">
          <div className="transport">
            {button(
              'togglePlay',
              p.state === 1 ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              ),
            )}
            {button('seekBack', <RotateCcw />)}
            {button('seekForward', <RotateCw />)}
            <span className="timecode">
              {clock(p.time)} <span>/ {clock(duration)}</span>
            </span>
            <div className="volume">
              {button('toggleMute', p.muted ? <VolumeX /> : <Volume2 />)}
              <input
                type="range"
                min="0"
                max="100"
                aria-label="Volume"
                title="Volume (arrow keys)"
                value={p.muted ? 0 : p.volume}
                onChange={(e) => {
                  p.setVolume(+e.target.value)
                  p.setMuted(false)
                }}
              />
            </div>
          </div>
          <div className="tools">
            {button('previous', <ChevronLeft />)}
            {button('next', <ChevronRight />)}
            {button('toggleVideo', <VideoOff />, hidden)}
            {button('toggleCaptions', <Captions />, settings.captions)}
            <div className="popover-anchor">
              {button(
                'toggleSleep',
                <Timer />,
                sleepOpen || timer.end !== null,
              )}
              {sleepOpen && <SleepTimer timer={timer} />}
            </div>
            {timer.end !== null && timer.remaining !== null && (
              <span className="timer-count">{clock(timer.remaining)}</span>
            )}
            {button('toggleQueue', <ListVideo />)}
            {button('shortcuts', <CircleHelp />)}
            {button(
              'toggleTheater',
              theater ? <Minimize /> : <Maximize />,
              theater,
            )}
            <div className="popover-anchor">
              {button('settings', <Settings2 />, !!settingsPanel)}
              {settingsPanel}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
