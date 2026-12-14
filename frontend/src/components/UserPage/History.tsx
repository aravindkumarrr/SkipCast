import { useRef, useState } from 'react'
import { History as HistoryIcon, Search, Trash2 } from 'lucide-react'
import { clock } from '../../lib/api'
import type { HistoryItem } from '../../types'

type Point = { x: number; y: number }
type Box = { left: number; top: number; right: number; bottom: number }
const rectangle = (a: Point, b: Point): Box => ({
  left: Math.min(a.x, b.x),
  right: Math.max(a.x, b.x),
  top: Math.min(a.y, b.y),
  bottom: Math.max(a.y, b.y),
})

export function History({
  items,
  open,
  remove,
}: {
  items: HistoryItem[]
  open: (item: HistoryItem) => void
  remove: (ids: string[]) => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(new Set<string>())
  const [box, setBox] = useState<Box>()
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const anchor = useRef<string | null>(null)
  const drag = useRef<{
    start: Point
    base: Set<string>
    active: boolean
  } | null>(null)
  const rows = useRef(new Map<string, HTMLElement>())
  const visible = items.filter((item) =>
    (item.video.title + ' ' + item.video.channel)
      .toLowerCase()
      .includes(query.toLowerCase()),
  )
  async function erase(ids: string[]) {
    try {
      await remove(ids)
      setSelected(
        (current) => new Set([...current].filter((id) => !ids.includes(id))),
      )
      setConfirm(false)
      setMessage('')
    } catch (err) {
      setMessage(String(err))
    }
  }
  function pick(item: HistoryItem, event: React.MouseEvent) {
    if (drag.current?.active) return
    const id = item.video.id
    if (event.shiftKey) {
      const ids = visible.map((entry) => entry.video.id)
      const start = Math.max(0, ids.indexOf(anchor.current ?? id))
      const end = ids.indexOf(id)
      setSelected(
        new Set([
          ...selected,
          ...ids.slice(Math.min(start, end), Math.max(start, end) + 1),
        ]),
      )
    } else if (event.metaKey || event.ctrlKey) {
      const next = new Set(selected)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      setSelected(next)
      anchor.current = id
    } else open(item)
  }
  return (
    <section className="panel library-section">
      <header className="section-heading">
        <div>
          <HistoryIcon size={19} />
          <h2>Watch history</h2>
        </div>
        <span className="muted">
          {items.length} {items.length === 1 ? 'video' : 'videos'}
        </span>
      </header>
      <div className="history-toolbar">
        <label className="field">
          <Search size={16} />
          <input
            aria-label="Filter history"
            placeholder="Search history"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          className="button"
          disabled={!visible.length}
          onClick={() =>
            setSelected(new Set(visible.map((item) => item.video.id)))
          }
        >
          Select all
        </button>
        <button
          className="button"
          disabled={!selected.size}
          onClick={() => void erase([...selected])}
        >
          <Trash2 size={15} /> Delete selected
          {selected.size ? ' (' + selected.size + ')' : ''}
        </button>
        <button
          className="text-button danger"
          disabled={!items.length}
          onClick={() => setConfirm(true)}
        >
          Clear all
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
      {confirm && (
        <div
          role="alertdialog"
          aria-label="Clear all watch history"
          className="confirm"
        >
          <p>Delete all {items.length} videos from your history?</p>
          <button className="button" onClick={() => setConfirm(false)}>
            Cancel
          </button>
          <button
            className="button danger"
            onClick={() => void erase(items.map((item) => item.video.id))}
          >
            Clear history
          </button>
        </div>
      )}
      {!visible.length && (
        <p className="muted empty">
          {query
            ? 'No matches.'
            : 'Videos appear here once you start watching.'}
        </p>
      )}
      <div
        className="history-list"
        aria-label="History rows"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault()
            setSelected(new Set(visible.map((item) => item.video.id)))
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || e.pointerType !== 'mouse') return
          drag.current = {
            start: { x: e.clientX, y: e.clientY },
            base:
              e.ctrlKey || e.shiftKey || e.metaKey
                ? new Set(selected)
                : new Set(),
            active: false,
          }
        }}
        onPointerMove={(e) => {
          const current = drag.current
          if (!current || !e.buttons) return
          if (
            !current.active &&
            Math.hypot(
              e.clientX - current.start.x,
              e.clientY - current.start.y,
            ) < 6
          )
            return
          if (!current.active) {
            current.active = true
            e.currentTarget.setPointerCapture(e.pointerId)
          }
          const area = rectangle(current.start, { x: e.clientX, y: e.clientY })
          setBox(area)
          const next = new Set(current.base)
          for (const [id, row] of rows.current) {
            const r = row.getBoundingClientRect()
            if (
              area.left <= r.right &&
              area.right >= r.left &&
              area.top <= r.bottom &&
              area.bottom >= r.top
            )
              next.add(id)
          }
          setSelected(next)
        }}
        onPointerUp={() => {
          setBox(undefined)
          setTimeout(() => {
            drag.current = null
          }, 0)
        }}
        onPointerCancel={() => {
          drag.current = null
          setBox(undefined)
        }}
      >
        {visible.map((item) => (
          <article
            className="history-row"
            key={item.video.id}
            data-selected={selected.has(item.video.id)}
            ref={(node) => {
              if (node) rows.current.set(item.video.id, node)
              else rows.current.delete(item.video.id)
            }}
          >
            <label className="history-check">
              <input
                aria-label={'Select ' + item.video.title}
                type="checkbox"
                checked={selected.has(item.video.id)}
                onChange={(e) => {
                  const next = new Set(selected)
                  if (e.target.checked) next.add(item.video.id)
                  else next.delete(item.video.id)
                  setSelected(next)
                  anchor.current = item.video.id
                }}
              />
            </label>
            <button className="history-pick" onClick={(e) => pick(item, e)}>
              <img src={item.video.thumbnail} alt="" draggable={false} />
              <span>
                <strong>{item.video.title}</strong>
                <small>
                  {item.video.channel} ·{' '}
                  {new Date(item.watched_at * 1000).toLocaleDateString()}
                </small>
              </span>
              <span className="history-progress">
                <time>{clock(item.position)}</time>
                {!!item.video.duration && (
                  <progress
                    max={item.video.duration}
                    value={item.position}
                    aria-label="Watch progress"
                  />
                )}
              </span>
            </button>
          </article>
        ))}
        {box && (
          <div
            className="selection-box"
            style={{
              left: box.left,
              top: box.top,
              width: box.right - box.left,
              height: box.bottom - box.top,
            }}
          />
        )}
      </div>
    </section>
  )
}
