import { useState } from 'react'
import { hosted } from '../../lib/runtime'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { actions, labels, type Action } from '../../lib/actions'
import { bindings, normalizeKey } from '../../lib/shortcuts'
import { categoryName } from '../Player/ProgressBar'
import type { Behavior, Category, Settings } from '../../types'

export function SettingsPopover({
  settings,
  save,
  budget,
}: {
  settings: Settings
  save: (settings: Settings) => Promise<void>
  budget?: (
    draft: Settings,
    change: (patch: Partial<Settings>) => void,
  ) => React.ReactNode
}) {
  const [draft, setDraft] = useState(settings)
  const [customStep, setCustomStep] = useState(
    ![5, 10, 15, 30].includes(settings.step),
  )
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const change = (patch: Partial<Settings>) =>
    setDraft((current) => ({ ...current, ...patch }))
  return (
    <form
      className="popover settings-popover"
      aria-label="Playback settings"
      onSubmit={async (e) => {
        e.preventDefault()
        const taken = new Map<string, Action>()
        for (const name of Object.keys(actions) as Action[])
          for (const raw of bindings(draft, name)) {
            const key = normalizeKey(raw)
            if (taken.has(key)) {
              setMessage(key + ' is assigned more than once.')
              return
            }
            if (
              key === 'Escape' ||
              !/^(?:.|Space|Arrow(?:Left|Right|Up|Down))$/u.test(key)
            ) {
              setMessage('Use a single character, Space, or an arrow key.')
              return
            }
            taken.set(key, name)
          }
        setSaving(true)
        setMessage('')
        try {
          await save(draft)
          setMessage('Settings saved.')
        } catch (err) {
          setMessage(String(err))
        } finally {
          setSaving(false)
        }
      }}
    >
      <header className="section-heading">
        <div>
          <SlidersHorizontal size={18} />
          <h2>Settings</h2>
        </div>
      </header>
      <div className="settings-body">
        <fieldset>
          <legend>Playback</legend>
          <label>
            Seek step{' '}
            <select
              value={customStep ? 'custom' : draft.step}
              onChange={(e) => {
                setCustomStep(e.target.value === 'custom')
                change({
                  step: e.target.value === 'custom' ? 20 : +e.target.value,
                })
              }}
            >
              {[5, 10, 15, 30].map((n) => (
                <option key={n} value={n}>
                  {n} seconds
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>
          {customStep && (
            <label>
              Custom seconds
              <input
                type="number"
                min=".1"
                max="600"
                step=".1"
                value={draft.step || ''}
                required
                onChange={(e) => change({ step: +e.target.value })}
              />
            </label>
          )}
          <label>
            Playback speed{' '}
            <select
              value={draft.speed}
              onChange={(e) => change({ speed: +e.target.value })}
            >
              {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          </label>
          <label>
            Video quality{' '}
            <select
              value={draft.quality}
              onChange={(e) => change({ quality: e.target.value })}
            >
              <option value="default">Auto</option>
              <option value="hd1080">1080p</option>
              <option value="hd720">720p</option>
              <option value="large">480p</option>
              <option value="medium">360p</option>
              <option value="small">240p</option>
            </select>
          </label>
          {draft.quality !== 'default' && (
            <p className="muted">YouTube may ignore quality requests.</p>
          )}
        </fieldset>
        <fieldset>
          <legend>Captions</legend>
          <label>
            Show captions{' '}
            <input
              type="checkbox"
              checked={draft.captions}
              onChange={(e) => change({ captions: e.target.checked })}
            />
          </label>
          {!hosted && <label>
            Preferred language{' '}
            <input
              maxLength={16}
              required
              pattern="[a-zA-Z0-9\-]+"
              value={draft.language}
              onChange={(e) => change({ language: e.target.value })}
            />
          </label>}
          <label>
            Size (px){' '}
            <input
              type="number"
              min="12"
              max="60"
              required
              value={draft.caption_size || ''}
              onChange={(e) => change({ caption_size: +e.target.value })}
            />
          </label>
          <label>
            Background opacity{' '}
            <input
              type="range"
              min="0"
              max="1"
              step=".05"
              value={draft.caption_background}
              onChange={(e) => change({ caption_background: +e.target.value })}
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Skipping</legend>
          <label>
            When a segment starts{' '}
            <select
              value={draft.mode}
              onChange={(e) =>
                change({ mode: e.target.value as Settings['mode'] })
              }
            >
              <option value="auto">Auto-skip</option>
              <option value="prompt">Prompt</option>
            </select>
          </label>
          {Object.entries(categoryName).map(([key, name]) => (
            <label key={key}>
              {name}
              <select
                value={draft.behavior[key as Category]}
                onChange={(e) =>
                  change({
                    behavior: {
                      ...draft.behavior,
                      [key]: e.target.value as Behavior,
                    },
                  })
                }
              >
                <option value="skip">Skip</option>
                <option value="show">Show only</option>
                <option value="ignore">Ignore</option>
              </select>
            </label>
          ))}
          <label>
            Minimum confidence (%)
            <input
              type="number"
              min="0"
              max="100"
              value={Math.round(draft.confidence * 100)}
              required
              onChange={(e) => change({ confidence: +e.target.value / 100 })}
            />
          </label>
          <label>
            Boundary padding (s)
            <input
              type="number"
              min="-10"
              max="10"
              step=".1"
              value={draft.padding}
              required
              onChange={(e) => change({ padding: +e.target.value })}
            />
          </label>
        </fieldset>
        {budget?.(draft, change)}
        <details>
          <summary>
            Keyboard shortcuts <ChevronDown size={15} />
          </summary>
          <fieldset>
            <p className="muted">
              Separate bindings with spaces. Leave blank to disable.
            </p>
            {(Object.keys(actions) as Action[]).map((name) => (
              <label key={name}>
                {labels[name]}
                <input
                  defaultValue={bindings(draft, name)
                    .map((key) => (key === ',' ? 'Comma' : key))
                    .join(' ')}
                  aria-label={labels[name] + ' shortcut'}
                  onChange={(e) =>
                    change({
                      shortcuts: {
                        ...draft.shortcuts,
                        [name]: e.target.value
                          .trim()
                          .split(/\s+/)
                          .filter(Boolean)
                          .map((key) =>
                            key.toLowerCase() === 'comma'
                              ? ','
                              : normalizeKey(key),
                          ),
                      },
                    })
                  }
                />
              </label>
            ))}
          </fieldset>
        </details>
      </div>
      <footer>
        <span role="status">{message}</span>
        <button className="button primary" disabled={saving}>
          Save settings
        </button>
      </footer>
    </form>
  )
}
