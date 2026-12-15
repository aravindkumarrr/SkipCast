import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Activity,
  ExternalLink,
  Pause,
  Play,
  RotateCw,
  Scissors,
  X,
} from 'lucide-react'
import { Player, type PlayerCommands } from './components/Player/Player'
import { categoryName } from './components/Player/ProgressBar'
import { SegmentEditor } from './components/Player/SegmentEditor'
import { Queue } from './components/Queue/Queue'
import { Transcript } from './components/Transcript/Transcript'
import {
  Budget,
  UsageMeter,
  useUsage,
} from './components/SettingsPopover/Budget'
import { SettingsPopover } from './components/SettingsPopover/SettingsPopover'
import { Shortcuts } from './components/Shell/Shortcuts'
import { TheaterOverlay } from './components/Shell/TheaterOverlay'
import { Landing, TopBar } from './components/Shell/TopBar'
import { useAnalysisSession } from './components/Shell/useAnalysisSession'
import { UserPage } from './components/UserPage/UserPage'
import { actions, type Action } from './lib/actions'
import { api } from './lib/api'
import { cloudTranscript } from './lib/cloudTranscript'
import { hosted } from './lib/runtime'
import { actionTitle, bindings, normalizeKey } from './lib/shortcuts'
import { useLibrary } from './state/library'
import { useQueue } from './state/queue'
import { profileDefaults, useSettings } from './state/settings'
import type {
  Category,
  HistoryItem,
  Override,
  QueueItem,
  Segment,
  Settings,
  VideoMeta,
} from './types'

type Playback = {
  video: VideoMeta
  initial: number
  autoplay: boolean
  queueId?: string
  key: number
}
type Layer = 'queue' | 'settings' | 'account' | 'shortcuts' | null
const categories = Object.keys(categoryName) as Category[]

export function App() {
  const [playback, setPlayback] = useState<Playback>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [layer, setLayer] = useState<Layer>(null)
  const [theater, setTheater] = useState(false)
  const [editing, setEditing] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const mediaDuration = useRef(0)
  const captureDuration = useCallback((value: number) => {
    mediaDuration.current = value
    setDuration(value)
  }, [])
  const playerLayout = useRef<HTMLDivElement>(null)
  const previousLayout = useRef<DOMRect | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const commands = useRef<PlayerCommands>(null)
  const playhead = useRef(0)
  const watched = useRef(false)
  const serial = useRef(0)
  const lookup = useRef<AbortController | null>(null)
  const lastRecorded = useRef(-1)
  const overrideWrites = useRef<{
    id: string
    rows: Override[]
    pending: Promise<void>
    count: number
  } | null>(null)
  const settings = useSettings((s) => s.settings)
  const queue = useQueue((s) => s.items)
  const history = useLibrary((s) => s.history)
  const video = playback?.video
  const session = useAnalysisSession(video?.id ?? '', playhead)
  const { data } = session
  const visible = useMemo(
    () =>
      data.segments.filter((s) => settings.behavior[s.category] !== 'ignore'),
    [data.segments, settings.behavior],
  )
  const auto = useMemo(
    () => visible.filter((s) => settings.behavior[s.category] === 'skip'),
    [visible, settings.behavior],
  )
  const usage = useUsage(
    settings.model,
    !hosted && !!video && ['llm', 'budget', 'paused', 'done'].includes(data.stage),
  )
  const capture = useCallback((value: number) => {
    playhead.current = value
    setTime(value)
  }, [])
  const seek = useCallback((value: number) => commands.current?.seek(value), [])
  const onPlaying = useCallback((value: boolean) => {
    if (value) watched.current = true
  }, [])
  const title = (name: Action) => actionTitle(settings, name)
  const report = (err: unknown) =>
    setError(err instanceof Error ? err.message : String(err))
  useEffect(() => {
    void Promise.allSettled([
      useSettings.getState().load(),
      useQueue.getState().load(),
      useLibrary.getState().load(),
    ]).then((results) => {
      const failure = results.find((result) => result.status === 'rejected')
      if (failure?.status === 'rejected') report(failure.reason)
    })
  }, [])
  useEffect(() => {
    if (!video) return
    const record = () => {
      const position = playhead.current
      if (!watched.current || Math.abs(lastRecorded.current - position) < 0.7)
        return
      lastRecorded.current = position
      void useLibrary
        .getState()
        .record({
          video: {
            ...video,
            duration: mediaDuration.current || video.duration,
          },
          position,
          watched_at: 0,
        })
        .catch(() => {
          lastRecorded.current = -1
        })
    }
    const timer = setInterval(record, 5000)
    const keep = () => {
      if (
        !watched.current ||
        Math.abs(lastRecorded.current - playhead.current) < 0.7
      )
        return
      void fetch('/api/history', {
        method: 'PUT',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video: {
            ...video,
            duration: mediaDuration.current || video.duration,
          },
          position: playhead.current,
          watched_at: 0,
        }),
      }).catch(() => {})
    }
    window.addEventListener('pagehide', keep)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', keep)
    }
  }, [video])
  function remember() {
    if (!video || !watched.current) return
    void useLibrary
      .getState()
      .record({
        video: { ...video, duration: mediaDuration.current || video.duration },
        position: playhead.current,
        watched_at: 0,
      })
      .catch(report)
  }
  function play(
    meta: VideoMeta,
    initial = 0,
    autoplay = false,
    queueId?: string,
  ) {
    remember()
    playhead.current = initial
    lastRecorded.current = -1
    watched.current = false
    setTime(initial)
    captureDuration(meta.duration ?? 0)
    setPlayback({
      video: meta,
      initial,
      autoplay,
      queueId,
      key: ++serial.current,
    })
    setLayer(null)
    setEditing(false)
    setError('')
  }
  async function resolve(url: string) {
    lookup.current?.abort()
    const request = new AbortController()
    lookup.current = request
    setBusy(true)
    setError('')
    try {
      const meta = await api<VideoMeta>(
        '/video?url=' + encodeURIComponent(url),
        'GET',
        undefined,
        request.signal,
      )
      if (request.signal.aborted) return
      const prior = useLibrary
        .getState()
        .history.find((item) => item.video.id === meta.id)
      play(meta, prior?.position ?? 0)
    } catch (err) {
      if (!request.signal.aborted) report(err)
    } finally {
      if (lookup.current === request) setBusy(false)
    }
  }
  function openHistory(item: HistoryItem) {
    play(item.video, item.position)
  }
  function pick(item: QueueItem) {
    play(item.video, 0, true, item.id)
  }
  function moveQueue(direction: number) {
    const index = playback?.queueId
      ? queue.findIndex((item) => item.id === playback.queueId)
      : queue.findIndex((item) => item.video.id === video?.id)
    const item = queue[index + direction]
    if (item) pick(item)
  }
  useLayoutEffect(() => {
    const node = playerLayout.current
    const from = previousLayout.current
    previousLayout.current = null
    if (
      !node ||
      !from ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const to = node.getBoundingClientRect()
    if (!to.width || !to.height) return
    node.animate(
      [
        {
          translate: from.left - to.left + 'px ' + (from.top - to.top) + 'px',
          scale: from.width / to.width + ' ' + from.height / to.height,
          transformOrigin: 'top left',
        },
        { translate: '0 0', scale: '1 1', transformOrigin: 'top left' },
      ],
      { duration: 300, easing: 'ease' },
    )
  }, [theater])
  function focusPlayer(value: boolean) {
    previousLayout.current =
      playerLayout.current?.getBoundingClientRect() ?? null
    setTheater(value)
  }
  function toggle(name: Layer) {
    setLayer((current) => (current === name ? null : name))
  }
  async function saveSettings(next: Settings) {
    await useSettings.getState().save(next)
    if (video && hosted) await session.mutate('/analysis', 'GET')
    else if (video && next.language !== settings.language)
      await session.mutate('/analysis?refresh=true', 'POST')
  }
  function dispatch(name: Action) {
    if (commands.current?.act(name)) return
    switch (name) {
      case 'search':
        search.current?.focus()
        break
      case 'account':
        if (layer !== 'account') void useLibrary.getState().load().catch(report)
        toggle('account')
        break
      case 'shortcuts':
        toggle('shortcuts')
        break
      case 'toggleQueue':
        toggle('queue')
        break
      case 'toggleTheater':
        if (video) {
          setLayer(null)
          focusPlayer(!theater)
        }
        break
      case 'settings':
        if (video) toggle('settings')
        break
      case 'editSegments':
        if (video) setEditing((value) => !value)
        break
      case 'toggleCaptions':
        void saveSettings({ ...settings, captions: !settings.captions }).catch(
          report,
        )
        break
      case 'next':
        moveQueue(1)
        break
      case 'previous':
        moveQueue(-1)
        break
    }
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (layer) setLayer(null)
        else if (theater) focusPlayer(false)
        else if (editing) setEditing(false)
        return
      }
      const target = e.target instanceof HTMLElement ? e.target : null
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.isComposing ||
        e.defaultPrevented ||
        target?.closest(
          'input, textarea, select, [contenteditable=true], [aria-roledescription=sortable]',
        )
      )
        return
      if (
        (e.key === ' ' || e.key === 'Enter') &&
        target?.closest('button,a,summary')
      )
        return
      const key = normalizeKey(e.key)
      const action = (Object.keys(actions) as Action[]).find((a) =>
        bindings(settings, a).includes(key),
      )
      if (action) {
        e.preventDefault()
        dispatch(action)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  function saveOverrides(update: (rows: Override[]) => Override[]) {
    if (!video) return
    if (overrideWrites.current?.id !== video.id) {
      overrideWrites.current = {
        id: video.id,
        rows: data.overrides,
        pending: Promise.resolve(),
        count: 0,
      }
    }
    const batch = overrideWrites.current
    const next = update(batch.count ? batch.rows : data.overrides)
    batch.rows = next
    batch.count++
    batch.pending = batch.pending
      .then(() => session.mutate('/overrides', 'PUT', next))
      .catch(report)
      .finally(() => batch.count--)
  }
  function changeSegment(segment: Segment, target?: string) {
    saveOverrides((rows) => {
      const existing = rows.find((row) => row.segment?.id === segment.id)
      const replacement: Override = {
        target: existing?.target ?? target ?? null,
        segment: {
          ...segment,
          confidence: 1,
          source: 'manual',
          reason: 'Manually edited segment',
        },
      }
      return [
        ...rows.filter(
          (row) => row !== existing && (!target || row.target !== target),
        ),
        replacement,
      ]
    })
  }
  function hideSegment(segment: Segment) {
    saveOverrides((rows) => {
      const existing = rows.find((row) => row.segment?.id === segment.id)
      const target =
        existing?.target ?? (segment.source === 'manual' ? null : segment.id)
      return [
        ...rows.filter(
          (row) => row !== existing && (!target || row.target !== target),
        ),
        ...(target ? [{ target, segment: null }] : []),
      ]
    })
  }
  function resize(segment: Segment, edge: 'start' | 'end', value: number) {
    const next =
      edge === 'start'
        ? Math.max(0, Math.min(segment.end - 0.2, value))
        : Math.max(segment.start + 0.2, Math.min(value, duration || Infinity))
    changeSegment(
      { ...segment, [edge]: next },
      segment.source === 'manual' ? undefined : segment.id,
    )
  }
  return (
    <div className={video ? 'app-shell watching' : 'app-shell'}>
      <TopBar
        watching={!!video}
        search={search}
        submit={(url) => void resolve(url)}
        busy={busy}
        home={() => {
          lookup.current?.abort()
          setBusy(false)
          remember()
          setPlayback(undefined)
          setTheater(false)
          setLayer(null)
          setError('')
        }}
        account={() => dispatch('account')}
        help={() => dispatch('shortcuts')}
        accountTitle={title('account')}
        helpTitle={title('shortcuts')}
        searchTitle={title('search')}
      />
      {!playback ? (
        <Landing
          search={search}
          submit={(url) => void resolve(url)}
          busy={busy}
          error={error}
          recent={history[0]?.video}
          openRecent={() => history[0] && openHistory(history[0])}
        />
      ) : (
        <main className="watch-view">
          <TheaterOverlay active={theater} close={() => focusPlayer(false)} />
          <div
            ref={playerLayout}
            className={'player-layout ' + (theater ? 'focused' : '')}
          >
            <Player
              key={playback.key}
              commands={commands}
              video={playback.video}
              initial={playback.initial}
              autoplay={playback.autoplay}
              settings={settings}
              segments={visible}
              skip={auto}
              lines={data.transcript}
              action={dispatch}
              onEnd={() => moveQueue(1)}
              onTime={capture}
              onDuration={captureDuration}
              onPlaying={onPlaying}
              theater={theater}
              editing={editing}
              resize={resize}
              settingsPanel={
                layer === 'settings' ? (
                  <SettingsPopover
                    settings={settings}
                    save={saveSettings}
                    budget={hosted ? undefined : (draft, change) => (
                      <Budget draft={draft} change={change} />
                    )}
                  />
                ) : undefined
              }
            />
          </div>
          <div className="watch-details">
            <div className="legend">
              <div>
                {categories
                  .filter((c) => settings.behavior[c] !== 'ignore')
                  .map((category) => (
                    <span key={category}>
                      <i className={'category-dot ' + category} />
                      {categoryName[category]}
                    </span>
                  ))}
              </div>
              <button
                className="text-button"
                title={title('editSegments')}
                onClick={() => dispatch('editSegments')}
              >
                <Scissors size={15} />
                {editing ? 'Done editing' : 'Edit segments'}
              </button>
            </div>
            {error && (
              <div className="message banner" role="alert">
                {error}
                <button
                  className="icon"
                  aria-label="Dismiss error"
                  title="Dismiss error"
                  onClick={() => setError('')}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            {playback.video.notice && (
              <p className="message" role="status">
                {playback.video.notice}
              </p>
            )}
            <section className="video-info">
              <div className="video-heading">
                <div>
                  <h1>{playback.video.title}</h1>
                  <p>{playback.video.channel}</p>
                </div>
                <a
                  className="icon"
                  href={'https://www.youtube.com/watch?v=' + playback.video.id}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open on YouTube"
                  title="Open on YouTube"
                >
                  <ExternalLink size={19} />
                </a>
              </div>
              {playback.video.description && (
                <details className="description">
                  <summary>Description</summary>
                  <p>{playback.video.description}</p>
                </details>
              )}
            </section>
            <section className="analysis-bar" aria-label="Analysis">
              <div className="analysis-text">
                <Activity size={17} />
                <span role="status">
                  {data.message || 'Preparing analysis…'}
                </span>
              </div>
              {usage && (
                <UsageMeter
                  usage={usage}
                  profile={settings.profiles[settings.model] ?? profileDefaults}
                  compact
                />
              )}
              <div className="analysis-actions">
                {!hosted && <button
                  className="text-button"
                  onClick={() => void session.pause().catch(report)}
                  disabled={data.stage === 'done' || data.stage === 'idle'}
                >
                  {session.paused || data.stage === 'paused' ? (
                    <Play size={14} />
                  ) : (
                    <Pause size={14} />
                  )}{' '}
                  {session.paused || data.stage === 'paused'
                    ? 'Resume analysis'
                    : 'Pause analysis'}
                </button>}
                <button
                  className="text-button"
                  onClick={() =>
                    void session
                      .mutate('/analysis?refresh=true', 'POST')
                      .catch(report)
                  }
                >
                  <RotateCw size={14} /> {hosted ? 'Refresh markers' : 'Re-analyze'}
                </button>
                {!hosted && <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={data.skip_llm}
                    onChange={(e) =>
                      void session
                        .mutate('/skip-llm', 'PUT', e.target.checked)
                        .catch(report)
                    }
                  />{' '}
                  Skip LLM for this video
                </label>}
              </div>
            </section>
            {editing && (
              <SegmentEditor
                segments={data.segments}
                time={time}
                duration={duration}
                change={changeSegment}
                hide={hideSegment}
                removed={data.overrides.flatMap((row) =>
                  row.target && !row.segment ? [row.target] : [],
                )}
                restore={(id) =>
                  saveOverrides((rows) =>
                    rows.filter((row) => row.target !== id),
                  )
                }
              />
            )}
            <Transcript
              lines={data.transcript}
              error={data.transcript_error}
              time={time}
              segments={visible}
              seek={seek}
              paste={async (text) =>
                session.mutate('/transcript', 'PUT', hosted ? cloudTranscript(text) : { text })
              }
            />
          </div>
        </main>
      )}
      {layer === 'queue' && (
        <Queue
          items={queue}
          current={video}
          activeId={playback?.queueId}
          select={pick}
          save={useQueue.getState().save}
          close={() => setLayer(null)}
        />
      )}
      {layer === 'shortcuts' && (
        <Shortcuts settings={settings} close={() => setLayer(null)} />
      )}
      {layer === 'account' && (
        <UserPage
          history={history}
          close={() => setLayer(null)}
          open={openHistory}
          remove={useLibrary.getState().remove}
        />
      )}
    </div>
  )
}
