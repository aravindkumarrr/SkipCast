import { Ban, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { clock } from '../../lib/api'
import type { Category, Segment } from '../../types'
import { categoryName } from './ProgressBar'

export function SegmentEditor({
  segments,
  time,
  duration,
  change,
  hide,
  restore,
  removed,
}: {
  segments: Segment[]
  time: number
  duration: number
  change: (segment: Segment, target?: string) => void
  hide: (segment: Segment) => void
  restore: (id: string) => void
  removed: string[]
}) {
  const [category, setCategory] = useState<Category>('sponsor')
  const end = Math.min(duration || time + 15, time + 15)
  return (
    <section className="panel edit-segments">
      <header className="section-heading">
        <div>
          <h2>Segments</h2>
        </div>
        <span className="muted">Drag the timeline handles to resize.</span>
      </header>
      <div className="inline-fields">
        <label>
          New segment{' '}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as Category)}
          >
            {Object.entries(categoryName).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="button"
          disabled={end <= time}
          onClick={() =>
            change({
              id: crypto.randomUUID(),
              start: time,
              end,
              category,
              confidence: 1,
              reason: 'Added at the playhead',
              source: 'manual',
            })
          }
        >
          <Plus size={16} /> Add at {clock(time)}
        </button>
      </div>
      {!segments.length && <p className="muted empty">No segments to edit.</p>}
      <div className="segment-list">
        {segments.map((segment) => (
          <div className="segment-row" key={segment.id}>
            <span className={'category-dot ' + segment.category} />
            <span>{categoryName[segment.category]}</span>
            <time>
              {clock(segment.start)}–{clock(segment.end)}
            </time>
            <button
              className="icon"
              title={
                segment.source === 'manual'
                  ? 'Delete segment'
                  : 'Mark as not a skip'
              }
              aria-label={
                segment.source === 'manual'
                  ? 'Delete segment'
                  : 'Mark as not a skip'
              }
              onClick={() => hide(segment)}
            >
              {segment.source === 'manual' ? (
                <Trash2 size={16} />
              ) : (
                <Ban size={16} />
              )}
            </button>
          </div>
        ))}
      </div>
      {removed.map((id, index) => (
        <button className="text-button" key={id} onClick={() => restore(id)}>
          Restore hidden segment {index + 1}
        </button>
      ))}
    </section>
  )
}
