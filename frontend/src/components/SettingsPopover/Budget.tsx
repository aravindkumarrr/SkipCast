import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { profileDefaults } from '../../state/settings'
import type { LLMLimitsProfile, Settings, Usage } from '../../types'
import type { KeyResult } from '../UserPage/KeyPanel'

const limits = {
  rpm: 'Requests / minute',
  rpd: 'Requests / day',
  tpm: 'Tokens / minute',
  tpd: 'Tokens / day',
  input_tpm: 'Input tokens / minute',
  output_tpm: 'Output tokens / minute',
} as const

export function UsageMeter({
  usage,
  profile,
  compact = false,
}: {
  usage?: Usage
  profile: LLMLimitsProfile
  compact?: boolean
}) {
  if (!usage) return null
  const cells = [
    { label: 'req/min', used: usage.requests_min, limit: profile.rpm },
    { label: 'tok/min', used: usage.tokens_min, limit: profile.tpm },
    { label: 'tok/day', used: usage.tokens_day, limit: profile.tpd },
  ]
  return (
    <div className={'usage-meter ' + (compact ? 'compact' : '')}>
      {cells.map(({ label, used, limit }) => (
        <span key={label} title={label}>
          <b>
            {used.toLocaleString()}
            {limit === null ? '' : ' / ' + limit.toLocaleString()}
          </b>{' '}
          {label}
          {!compact && limit && (
            <progress
              value={Math.min(used, limit)}
              max={limit}
              aria-label={label}
            />
          )}
        </span>
      ))}
      <span>
        Reset{' '}
        {new Date(usage.reset_at * 1000).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })}
      </span>
    </div>
  )
}

export function useUsage(model: string, active: boolean) {
  const [usage, setUsage] = useState<Usage>()
  useEffect(() => {
    setUsage(undefined)
    if (!active) return
    const abort = new AbortController()
    function check() {
      api<Usage>(
        '/llm/usage?model=' + encodeURIComponent(model),
        'GET',
        undefined,
        abort.signal,
      )
        .then(setUsage)
        .catch(() => {})
    }
    check()
    const interval = setInterval(check, 3000)
    return () => {
      abort.abort()
      clearInterval(interval)
    }
  }, [model, active])
  return usage
}

export function Budget({
  draft,
  change,
}: {
  draft: Settings
  change: (patch: Partial<Settings>) => void
}) {
  const profile = draft.profiles[draft.model] ?? profileDefaults
  const [models, setModels] = useState<string[]>([])
  const [result, setResult] = useState<KeyResult>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const usage = useUsage(draft.model, true)
  function patch(fields: Partial<LLMLimitsProfile>) {
    change({
      profiles: { ...draft.profiles, [draft.model]: { ...profile, ...fields } },
    })
  }
  async function load() {
    try {
      setModels(await api('/llm/models'))
      setMessage('')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
    }
  }
  useEffect(() => {
    api<string[]>('/llm/models')
      .then(setModels)
      .catch(() => {})
  }, [])
  async function test() {
    setBusy(true)
    setMessage('')
    setResult(undefined)
    try {
      setResult(await api('/llm/test', 'POST', draft.model))
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="llm-budget">
      <summary>LLM budget</summary>
      <fieldset>
        <p className="muted">
          Optional Groq analysis uses candidate windows by default. Blank limits
          are unconfigured.{' '}
          <a
            href="https://console.groq.com/settings/limits"
            target="_blank"
            rel="noreferrer"
          >
            Check your limits ↗
          </a>
        </p>
        <label>
          Groq model{' '}
          <select
            value={models.includes(draft.model) ? draft.model : ''}
            onChange={(e) => {
              if (e.target.value) change({ model: e.target.value })
            }}
          >
            <option value="">Manual model</option>
            {models.map((model) => (
              <option key={model}>{model}</option>
            ))}
          </select>
        </label>
        <label>
          Model ID{' '}
          <input
            required
            maxLength={120}
            value={draft.model}
            onChange={(e) => change({ model: e.target.value })}
          />
        </label>
        <label>
          Analyze full transcript{' '}
          <input
            type="checkbox"
            checked={draft.full_transcript}
            onChange={(e) => change({ full_transcript: e.target.checked })}
          />
        </label>
        {Object.entries(limits).map(([key, label]) => {
          const field = key as keyof typeof limits
          return (
            <label key={key}>
              {label}
              <input
                type="number"
                min="1"
                placeholder="Unconfigured"
                value={profile[field] ?? ''}
                onChange={(e) =>
                  patch({ [field]: e.target.value ? +e.target.value : null })
                }
              />
            </label>
          )
        })}
        <label>
          Safety margin (%)
          <input
            type="number"
            min="0"
            max="99"
            required
            value={profile.margin}
            onChange={(e) => patch({ margin: +e.target.value })}
          />
        </label>
        <label>
          Concurrent requests
          <input
            type="number"
            min="1"
            max="8"
            required
            value={profile.concurrency}
            onChange={(e) => patch({ concurrency: +e.target.value })}
          />
        </label>
        <label>
          Max output tokens
          <input
            type="number"
            min="32"
            max="4096"
            required
            value={profile.max_tokens}
            onChange={(e) => patch({ max_tokens: +e.target.value })}
          />
        </label>
        <label>
          Max input chunk tokens
          <input
            type="number"
            min="500"
            max="16000"
            required
            value={profile.chunk_tokens}
            onChange={(e) => patch({ chunk_tokens: +e.target.value })}
          />
        </label>
        <label>
          Daily reset (UTC)
          <input
            type="time"
            required
            value={profile.reset_utc}
            onChange={(e) => patch({ reset_utc: e.target.value })}
          />
        </label>
        <UsageMeter usage={usage} profile={profile} />
        <div className="inline-fields">
          <button type="button" className="button" onClick={() => void load()}>
            Refresh models
          </button>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void test()}
          >
            Test key and read limits
          </button>
        </div>
        {(message || result) && (
          <p role="status" className="muted">
            {message || result?.message}
          </p>
        )}
        {result && (
          <dl className="limit-headers">
            {Object.entries(result.headers).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </fieldset>
    </details>
  )
}
