import { defaults } from '../../frontend/src/lib/settingsDefaults.ts'
import type { Override, Segment, Settings, VideoMeta } from '../../frontend/src/types.ts'
import { categories } from './segments.ts'
import { thumbnail, validVideoId } from './video.ts'

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function invalid(): never { throw new HttpError(422, 'Check the submitted fields and try again.') }

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}

export function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) return invalid()
  return value
}

function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || value.length > limit) return invalid()
  return value
}

export function seconds(value: unknown, min = 0, max = 604_800): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return invalid()
  return value
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]{1,150}$/.test(value)) return invalid()
  return value
}

export async function readJson(request: Request, limit = 1_800_000): Promise<unknown> {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? ''))
    throw new HttpError(415, 'A JSON request body is required.')
  if (!request.body) return invalid()
  if (Number(request.headers.get('content-length')) > limit)
    throw new HttpError(413, 'Request is too large for the hosted app.')
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  const parts: string[] = []
  let bytes = 0
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    bytes += chunk.value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      throw new HttpError(413, 'Request is too large for the hosted app.')
    }
    parts.push(decoder.decode(chunk.value, { stream: true }))
  }
  parts.push(decoder.decode())
  try { return JSON.parse(parts.join('')) } catch { return invalid() }
}

export function video(value: unknown): VideoMeta {
  const fields = object(value)
  if (!validVideoId(fields.id)) return invalid()
  return {
    id: fields.id, title: text(fields.title, 512), channel: text(fields.channel, 512),
    description: text(fields.description, 6000), thumbnail: thumbnail(fields.thumbnail, fields.id),
    duration: fields.duration == null ? null : seconds(fields.duration),
  }
}

export function queue(value: unknown) {
  return list(value, 150).map((row) => {
    const entry = object(row)
    return { id: identifier(entry.id), video: video(entry.video) }
  })
}

export function history(value: unknown) {
  const entry = object(value)
  return { video: video(entry.video), position: seconds(entry.position), watched_at: Date.now() / 1000 }
}

export function videoIds(value: unknown) {
  return list(value, 500).map((item) => validVideoId(item) ? item : invalid())
}

export function settings(value: unknown): Settings {
  const fields = object(value)
  const behavior = object(fields.behavior)
  for (const category of categories)
    if (!['skip', 'show', 'ignore'].includes(String(behavior[category]))) return invalid()
  const modes = ['auto', 'prompt']
  if (!modes.includes(String(fields.mode)) || typeof fields.captions !== 'boolean') return invalid()
  const shortcuts = Object.fromEntries(Object.entries(object(fields.shortcuts)).map(([name, bindings]) =>
    [identifier(name), list(bindings, 10).map((binding) => text(binding, 20))],
  ))
  return {
    ...defaults,
    behavior: behavior as Settings['behavior'],
    mode: fields.mode as Settings['mode'],
    confidence: seconds(fields.confidence, 0, 1),
    padding: seconds(fields.padding, -10, 10),
    step: seconds(fields.step, 0.1, 600),
    speed: seconds(fields.speed, 0.25, 2),
    quality: text(fields.quality, 24),
    captions: fields.captions,
    language: text(fields.language, 16),
    caption_size: seconds(fields.caption_size, 12, 60),
    caption_background: seconds(fields.caption_background, 0, 1),
    shortcuts,
  }
}

function segment(value: unknown, source: 'heuristic' | 'manual'): Segment {
  const item = object(value)
  const category = categories.find((candidate) => candidate === item.category)
  const start = seconds(item.start)
  const end = seconds(item.end)
  if (!category || end <= start) return invalid()
  return {
    id: identifier(item.id), category, start, end, source,
    confidence: source === 'manual' ? 1 : seconds(item.confidence, 0, 1),
    reason: text(item.reason, 300),
  }
}

export function overrides(value: unknown): Override[] {
  return list(value, 512).map((entry) => {
    const item = object(entry)
    const target = item.target === null ? null : identifier(item.target)
    if (item.segment === null && !target) return invalid()
    return { target, segment: item.segment === null ? null : segment(item.segment, 'manual') }
  })
}

export function transcript(value: unknown) {
  const fields = object(value)
  const lines = list(fields.lines, 5_000).map((line) => {
    const item = object(line)
    return { text: text(item.text, 200_000), start: seconds(item.start), duration: seconds(item.duration) }
  }).sort((a, b) => a.start - b.start)
  if (!lines.length || lines.reduce((sum, line) => sum + line.text.length, 0) > 200_000)
    throw new HttpError(422, 'Paste up to 200,000 caption characters.')
  return { lines, segments: list(fields.segments, 1_500).map((item) => segment(item, 'heuristic')) }
}
