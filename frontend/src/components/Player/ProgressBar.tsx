import { useRef, useState } from 'react'
import type { Segment } from '../../types'
import { clock } from '../../lib/api'

export const categoryName = {
  sponsor: 'Sponsor',
  segue: 'Segue',
  self_promo_cta: 'Channel promotion',
  intro_outro_filler: 'Intro / outro',
}

export function ProgressBar({
  time,
  duration,
  buffered,
  segments = [],
  seek,
  resize,
}: {
  time: number
  duration: number
  buffered: number
  segments?: Segment[]
  seek: (n: number) => void
  resize?: (segment: Segment, edge: 'start' | 'end', value: number) => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const range = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const displayTime = preview ?? time
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<{
    segment: Segment
    edge: 'start' | 'end'
    value: number
  } | null>(null)
  function position(x: number) {
    const rect = track.current?.getBoundingClientRect()
    return rect && rect.width
      ? Math.min(1, Math.max(0, (x - rect.left) / rect.width)) * duration
      : 0
  }
  const pct = (n: number) =>
    (duration ? Math.max(0, Math.min(100, (n / duration) * 100)) : 0) + '%'
  const current =
    hover === null
      ? null
      : segments.find((s) => s.start <= hover && s.end > hover)
  return (
    <div
      className="timeline"
      ref={track}
      onPointerDown={(e) => {
        if (
          !duration ||
          e.button !== 0 ||
          (e.target instanceof Element && e.target.closest('button'))
        )
          return
        e.currentTarget.setPointerCapture(e.pointerId)
        range.current?.focus({ preventScroll: true })
        setPreview(position(e.clientX))
      }}
      onPointerMove={(e) => {
        const target = position(e.clientX)
        setHover(target)
        if (e.currentTarget.hasPointerCapture(e.pointerId)) setPreview(target)
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        seek(position(e.clientX))
        setPreview(null)
      }}
      onPointerCancel={() => setPreview(null)}
      onPointerLeave={() => setHover(null)}
    >
      <div className="timeline-rail">
        <i style={{ width: pct(buffered * duration) }} />
        <b style={{ width: pct(displayTime) }} />
        {segments.map((s) => {
          const start =
            drag?.segment.id === s.id && drag.edge === 'start'
              ? drag.value
              : s.start
          const end =
            drag?.segment.id === s.id && drag.edge === 'end'
              ? drag.value
              : s.end
          return (
            <span
              key={s.id}
              className={'band ' + s.category}
              style={{ left: pct(start), width: pct(end - start) }}
            />
          )
        })}
      </div>
      <span className="playhead" style={{ left: pct(displayTime) }} />
      <input
        ref={range}
        aria-label="Seek"
        aria-valuetext={clock(displayTime) + ' of ' + clock(duration)}
        disabled={!duration}
        type="range"
        min={0}
        max={duration || 1}
        step={0.1}
        value={Math.min(displayTime, duration || 1)}
        onChange={(e) => seek(+e.target.value)}
      />
      {resize &&
        segments.flatMap((s) =>
          (['start', 'end'] as const).map((edge) => (
            <button
              key={s.id + edge}
              className="segment-handle"
              style={{
                left: pct(
                  drag?.segment.id === s.id && drag.edge === edge
                    ? drag.value
                    : s[edge],
                ),
              }}
              aria-label={categoryName[s.category] + ' ' + edge}
              title={'Drag to resize ' + edge + ' · Arrow keys'}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                setDrag({ segment: s, edge, value: s[edge] })
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  setDrag({ segment: s, edge, value: position(e.clientX) })
              }}
              onPointerUp={(e) => {
                resize(s, edge, position(e.clientX))
                setDrag(null)
              }}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault()
                  e.stopPropagation()
                  resize(
                    s,
                    edge,
                    s[edge] + (e.key === 'ArrowLeft' ? -0.5 : 0.5),
                  )
                }
              }}
            />
          )),
        )}
      {hover !== null && duration > 0 && (
        <div
          className="timeline-tip"
          style={{
            left: pct(
              Math.min(duration * 0.86, Math.max(duration * 0.14, hover)),
            ),
          }}
        >
          <strong>{clock(hover)}</strong>
          {current && (
            <>
              <span>
                {categoryName[current.category]} ·{' '}
                {Math.round(current.confidence * 100)}% · {current.source}
              </span>
              <small>{current.reason}</small>
            </>
          )}
        </div>
      )}
    </div>
  )
}
