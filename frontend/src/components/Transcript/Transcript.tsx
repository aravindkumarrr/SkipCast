import { useEffect, useMemo, useRef, useState } from 'react'
import { Captions, Search } from 'lucide-react'
import { clock } from '../../lib/api'
import type { Segment, TranscriptLine } from '../../types'

export function activeLine(lines: TranscriptLine[], time: number) {
  let low = 0
  let high = lines.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (lines[mid].start <= time) low = mid + 1
    else high = mid
  }
  const last = lines[low - 1]
  return last && time < last.start + last.duration ? low - 1 : -1
}
export function Transcript({
  lines,
  error,
  time,
  segments,
  seek,
  paste,
}: {
  lines: TranscriptLine[]
  error: string
  time: number
  segments: Segment[]
  seek: (time: number) => void
  paste: (text: string) => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [follow, setFollow] = useState(true)
  const [manual, setManual] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const chosen = activeLine(lines, time)
  const list = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const panel = list.current
    const row = current.current
    if (!follow || query || !panel || !row) return
    const bounds = panel.getBoundingClientRect()
    const active = row.getBoundingClientRect()
    if (active.top < bounds.top || active.bottom > bounds.bottom) {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
      panel.scrollTo({
        top: panel.scrollTop + active.top - bounds.top - bounds.height * 0.25,
        behavior: reduced ? 'instant' : 'smooth',
      })
    }
  }, [chosen, follow, query])
  const rows = useMemo(
    () =>
      lines.map((line, index) => {
        if (!line.text.toLowerCase().includes(query.toLowerCase())) return null
        const segment = segments.find(
          (s) => line.start < s.end && line.start + line.duration > s.start,
        )
        return (
          <button
            key={index}
            ref={chosen === index ? current : undefined}
            className={'transcript-line ' + (segment?.category ?? '')}
            aria-current={chosen === index ? 'true' : undefined}
            onClick={() => seek(line.start)}
          >
            <time>{clock(line.start)}</time>
            <span>{line.text}</span>
          </button>
        )
      }),
    [lines, query, segments, chosen, seek],
  )
  return (
    <section className="panel transcript-panel">
      <header className="section-heading">
        <div>
          <Captions size={19} />
          <h2>Transcript</h2>
        </div>
        {lines.length > 0 && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={follow}
              onChange={(e) => setFollow(e.target.checked)}
            />{' '}
            Follow playback
          </label>
        )}
      </header>
      {lines.length > 0 && (
        <>
          <label className="field transcript-search">
            <Search size={16} />
            <input
              aria-label="Search transcript"
              placeholder="Search transcript"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div ref={list} className="transcript-lines">
            {rows}
            {query &&
              !lines.some((line) =>
                line.text.toLowerCase().includes(query.toLowerCase()),
              ) && <p className="muted empty">No matches.</p>}
          </div>
        </>
      )}
      {!lines.length && (
        <p className="muted empty">
          {error || 'Caption lines will appear here when they’re available.'}
        </p>
      )}
      <details className="manual-transcript">
        <summary>Paste transcript manually</summary>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setSaving(true)
            setMessage('')
            try {
              await paste(manual)
              setManual('')
              setMessage('Transcript saved.')
            } catch (e) {
              setMessage(String(e))
            } finally {
              setSaving(false)
            }
          }}
        >
          <textarea
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder={
              '[00:00] Welcome to the show.\n[00:12] Today we’re talking about…'
            }
            aria-label="Manual transcript"
            required
          />
          <button className="button" disabled={saving}>
            Use transcript
          </button>
          <span role="status">{message}</span>
        </form>
      </details>
    </section>
  )
}
