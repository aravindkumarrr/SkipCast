import type { Category, Segment, VideoMeta } from '../../frontend/src/types.ts'

const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])
const videoIdPattern = /^[A-Za-z0-9_-]{11}$/
const sponsorCategories: Readonly<Record<string, Category>> = {
  sponsor: 'sponsor', selfpromo: 'self_promo_cta', interaction: 'self_promo_cta',
  intro: 'intro_outro_filler', outro: 'intro_outro_filler',
}

export function validVideoId(value: unknown): value is string {
  return typeof value === 'string' && videoIdPattern.test(value)
}

export function videoId(value: string) {
  const raw = value.trim()
  if (videoIdPattern.test(raw)) return raw
  try {
    const url = new URL(raw.includes('://') ? raw : 'https://' + raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    const path = url.pathname.split('/').filter(Boolean)
    let id: string | null = null
    if (url.hostname === 'youtu.be' && path.length === 1) id = path[0]
    if (youtubeHosts.has(url.hostname)) {
      if (path.length === 1 && path[0] === 'watch') id = url.searchParams.get('v')
      if (path.length === 2 && ['shorts', 'live', 'embed'].includes(path[0])) id = path[1]
    }
    return validVideoId(id) ? id : null
  } catch {
    return null
  }
}

export function defaultThumbnail(id: string) {
  return 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'
}

export function thumbnail(value: unknown, id: string) {
  if (typeof value === 'string') {
    try {
      const url = new URL(value)
      if (url.protocol === 'https:' && ['i.ytimg.com', 'i9.ytimg.com', 'img.youtube.com'].includes(url.hostname)) return url.toString()
    } catch { /* Use the standard thumbnail below. */ }
  }
  return defaultThumbnail(id)
}

async function fetchJson<T>(url: URL): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw Error('Provider unavailable.')
  return await response.json() as T
}

export async function metadata(id: string, key?: string): Promise<VideoMeta> {
  const fallback: VideoMeta = {
    id, title: 'YouTube video ' + id, channel: '', description: '',
    thumbnail: defaultThumbnail(id), duration: null,
  }
  if (key) {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos')
    url.search = new URLSearchParams({ part: 'snippet,contentDetails', id, key }).toString()
    try {
      const { items } = await fetchJson<{ items?: Array<{
        snippet?: { title?: string; channelTitle?: string; description?: string; thumbnails?: Record<string, { url?: string }> }
        contentDetails?: { duration?: string }
      }> }>(url)
      const item = items?.[0]
      const details = item?.snippet
      if (details?.title) {
        const duration = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(item?.contentDetails?.duration ?? '')
        const chosen = ['maxres', 'standard', 'high', 'medium', 'default'].find((size) => details.thumbnails?.[size]?.url)
        return {
          id, title: details.title, channel: details.channelTitle ?? '', description: details.description ?? '',
          duration: duration ? Number(duration[1] ?? 0) * 3600 + Number(duration[2] ?? 0) * 60 + Number(duration[3] ?? 0) : null,
          thumbnail: thumbnail(chosen && details.thumbnails?.[chosen]?.url, id),
        }
      }
    } catch { fallback.notice = 'YouTube Data API unavailable. Using public metadata.' }
  }
  const publicUrl = new URL('https://www.youtube.com/oembed')
  publicUrl.search = new URLSearchParams({ url: 'https://www.youtube.com/watch?v=' + id, format: 'json' }).toString()
  try {
    const result = await fetchJson<{ title?: string; author_name?: string; thumbnail_url?: string }>(publicUrl)
    return {
      ...fallback, title: result.title ?? fallback.title, channel: result.author_name ?? '',
      thumbnail: thumbnail(result.thumbnail_url, id),
    }
  } catch {
    return { ...fallback, notice: 'Video metadata unavailable. You can still try playback.' }
  }
}

export async function sponsorBlock(id: string): Promise<Segment[]> {
  const url = new URL('https://sponsor.ajay.app/api/skipSegments')
  url.search = new URLSearchParams({
    videoID: id, categories: JSON.stringify(Object.keys(sponsorCategories)), actionTypes: '["skip"]',
  }).toString()
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (response.status === 404) return []
  if (!response.ok) throw Error('SponsorBlock unavailable.')
  const rows: unknown = await response.json()
  if (!Array.isArray(rows)) throw Error('Unexpected SponsorBlock reply.')
  const markers: Segment[] = []
  for (const row of rows.slice(0, 500)) {
    if (!row || typeof row !== 'object' || !Object.hasOwn(sponsorCategories, row.category) || !Array.isArray(row.segment)) continue
    const [start, end] = row.segment
    if (typeof start !== 'number' || !Number.isFinite(start) || typeof end !== 'number' || !Number.isFinite(end) || start < 0 || end <= start) continue
    markers.push({
      id: typeof row.UUID === 'string' && /^[A-Za-z0-9_-]{1,130}$/.test(row.UUID) ? row.UUID : 'sponsorblock-' + row.category + '-' + start,
      start, end, source: 'sponsorblock', category: sponsorCategories[row.category],
      confidence: 0.95, reason: 'SponsorBlock community marker (' + row.category + ').',
    })
  }
  return markers
}
