import { useState } from 'react'
import { clock } from '../../lib/api'
import type { useSleep } from './useSleep'

export function SleepTimer({ timer }: { timer: ReturnType<typeof useSleep> }) {
  const [custom, setCustom] = useState(20)
  return (
    <section className="popover sleep-popover" aria-label="Sleep timer">
      <h2>Sleep timer</h2>
      {timer.end !== null ? (
        <>
          <p>
            {timer.end === 'video'
              ? 'At the end of this video'
              : 'Pauses in ' + clock(timer.remaining ?? 0)}
          </p>
          <div className="inline-fields">
            <button className="button" onClick={() => timer.extend(15)}>
              Extend 15 min
            </button>
            <button className="text-button" onClick={timer.cancel}>
              Cancel timer
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            {timer.expired
              ? 'Timer finished. Playback paused.'
              : 'Playback fades out over the final 10 seconds.'}
          </p>
          <div className="preset-grid">
            {[15, 30, 45, 60].map((n) => (
              <button className="button" key={n} onClick={() => timer.start(n)}>
                {n} min
              </button>
            ))}
          </div>
          <button className="button" onClick={() => timer.start('video')}>
            End of video
          </button>
          <form
            className="inline-fields"
            onSubmit={(e) => {
              e.preventDefault()
              timer.start(custom)
            }}
          >
            <label>
              Custom minutes{' '}
              <input
                type="number"
                min="1"
                max="1440"
                required
                value={custom}
                onChange={(e) => setCustom(+e.target.value)}
              />
            </label>
            <button className="button">Start</button>
          </form>
        </>
      )}
    </section>
  )
}
