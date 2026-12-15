import { defaults } from '../../frontend/src/lib/settingsDefaults.ts'
import type { Analysis, HistoryItem, Override, QueueItem, Segment, Settings, TranscriptLine, VideoMeta } from '../../frontend/src/types.ts'
import { crossOrigin, owner, passwordEnabled, type AccessConfig } from './auth.ts'
import { history, HttpError, overrides, queue, readJson, settings, transcript, videoIds } from './input.ts'
import { mergeSegments } from './segments.ts'
import { Store } from './state.ts'
import { metadata, sponsorBlock, validVideoId, videoId } from './video.ts'

interface Env extends AccessConfig {
  DB: D1Database
  ASSETS: Fetcher
  YOUTUBE_API_KEY?: string
}
type CaptionData = { lines: TranscriptLine[]; segments: Segment[] }
type Markers = { segments: Segment[]; fetchedAt: number; unavailable?: boolean }

const day = 86_400_000

function json(value: unknown, status = 200) {
  return Response.json(value, {
    status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

async function analysis(store: Store, id: string): Promise<Analysis> {
  const [markerData, captions, edits, preferences, video] = await Promise.all([
    store.get<Markers>('markers', id),
    store.get<CaptionData>('transcript', id),
    store.get<Override[]>('overrides', id),
    store.get<Settings>('settings', 'main'),
    store.get<VideoMeta>('video', id),
  ])
  const source = markerData?.segments ?? []
  const merged = mergeSegments(
    [...source, ...(captions?.segments ?? [])], edits ?? [], preferences ?? defaults, video?.duration ?? null,
  )
  const remote = markerData?.unavailable ? 'SponsorBlock is temporarily unavailable.'
    : source.length ? 'SponsorBlock checked.' : 'SponsorBlock has no markers for this video.'
  return {
    stage: 'done',
    message: remote + (captions ? ' Pasted transcript scanned.' : ' Paste a transcript for additional detection.'),
    transcript: captions?.lines ?? [],
    transcript_error: captions ? '' : 'Paste timestamped captions to scan the video for additional segments.',
    segments: merged, overrides: edits ?? [], skip_llm: true, reset_at: null,
  }
}

async function refreshMarkers(store: Store, id: string, force: boolean) {
  const old = await store.get<Markers>('markers', id)
  const expiry = old?.unavailable ? 60_000 : day
  if (!force && old && Date.now() - old.fetchedAt < expiry) return
  let markerData: Markers
  try {
    markerData = { segments: await sponsorBlock(id), fetchedAt: Date.now() }
  } catch {
    markerData = { segments: old?.segments ?? [], fetchedAt: Date.now(), unavailable: true }
  }
  await store.set('markers', id, markerData)
}

async function route(request: Request, url: URL, env: Env, store: Store): Promise<Response> {
  const path = url.pathname
  const method = request.method
  const isGet = method === 'GET' || method === 'HEAD'
  if (!path.startsWith('/api/')) {
    if (!isGet) throw new HttpError(405, 'Method not allowed.')
    const response = await env.ASSETS.fetch(request)
    const copy = new Response(response.body, response)
    copy.headers.set('Cache-Control', 'private, no-store')
    return copy
  }
  if (crossOrigin(request)) throw new HttpError(403, 'Open SkipCast directly in your browser.')

  if (isGet && path === '/api/health') return json({ ok: true })
  if (path === '/api/settings') {
    if (isGet) return json(await store.get<Settings>('settings', 'main') ?? defaults)
    if (method === 'PUT') return json(await store.set('settings', 'main', settings(await readJson(request, 32_768))))
  }
  if (path === '/api/queue') {
    if (isGet) return json(await store.get<QueueItem[]>('queue', 'main') ?? [])
    if (method === 'PUT') return json(await store.set('queue', 'main', queue(await readJson(request))))
  }
  if (path === '/api/history') {
    if (isGet) return json(await store.all<HistoryItem>('history'))
    if (method === 'PUT') {
      const item = history(await readJson(request, 32_768))
      return json(await store.set('history', item.video.id, item))
    }
  }
  if (path === '/api/history/delete' && method === 'POST') {
    await store.delete('history', videoIds(await readJson(request, 32_768)))
    return json(await store.all<HistoryItem>('history'))
  }
  if (path === '/api/video' && isGet) {
    const id = videoId(url.searchParams.get('url') ?? '')
    if (id === null) throw new HttpError(422, 'Paste a YouTube link or an 11-character video ID.')
    const cached = await store.get<VideoMeta>('video', id)
    if (cached) return json(cached)
    const details = await metadata(id, env.YOUTUBE_API_KEY)
    if (!details.notice) await store.set('video', id, details)
    return json(details)
  }
  const videoPath = /^\/api\/video\/([^/]+)\/(analysis|overrides|transcript)$/.exec(path)
  if (videoPath) {
    const [, id, part] = videoPath
    if (!validVideoId(id)) throw new HttpError(422, 'The video ID is invalid.')
    if (part === 'analysis' && (isGet || method === 'POST')) {
      if (method === 'POST') await refreshMarkers(store, id, url.searchParams.get('refresh') === 'true')
      return json(await analysis(store, id))
    }
    if (part === 'transcript' && method === 'PUT') {
      await store.set('transcript', id, transcript(await readJson(request)))
      return json(await analysis(store, id))
    }
    if (part === 'overrides' && method === 'PUT') {
      await store.set('overrides', id, overrides(await readJson(request, 262_144)))
      return json(await analysis(store, id))
    }
  }
  throw new HttpError(404, 'This route is unavailable in hosted SkipCast.')
}

export default {
  async fetch(request: Request, env: Env) {
    const account = await owner(request, env)
    if (!account) {
      if (passwordEnabled(request, env)) {
        return new Response('Sign in to SkipCast.', {
          status: 401,
          headers: {
            'WWW-Authenticate': 'Basic realm="SkipCast", charset="UTF-8"',
            'Cache-Control': 'private, no-store',
            'Content-Type': 'text/plain; charset=utf-8',
          },
        })
      }
      return json({ detail: 'Access denied. Sign-in needs to be configured for this deployment.' }, 403)
    }
    try {
      return await route(request, new URL(request.url), env, new Store(env.DB, account))
    } catch (error) {
      if (error instanceof HttpError) return json({ detail: error.message }, error.status)
      return json({ detail: 'SkipCast could not complete the request. Check the D1 configuration and free-tier limits.' }, 503)
    }
  },
}
