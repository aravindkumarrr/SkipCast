import { Eye, EyeOff, KeyRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../../lib/api'

type Provider = 'youtube' | 'groq'
type Keys = Partial<Record<Provider, string>>
export interface KeyResult {
  message: string
  headers: Record<string, string>
}
const keyInfo = {
  youtube: {
    name: 'YouTube Data API v3',
    href: 'https://console.cloud.google.com/apis/credentials',
    note: 'Enable YouTube Data API v3 in Google Cloud, then create an API key in Credentials.',
  },
  groq: {
    name: 'Groq API',
    href: 'https://console.groq.com/keys',
    note: 'Create a key in the Groq Console to enable optional transcript analysis.',
  },
}

function KeyField({
  provider,
  suffix,
  run,
}: {
  provider: Provider
  suffix?: string
  run: (
    provider: Provider,
    method: string,
    key?: string,
  ) => Promise<KeyResult | void>
}) {
  const [input, setInput] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [headers, setHeaders] = useState<Record<string, string>>({})
  const info = keyInfo[provider]
  async function execute(method: string) {
    setBusy(true)
    setMessage('')
    setHeaders({})
    try {
      const result = await run(provider, method, input)
      if (method === 'PUT') {
        setInput('')
        setVisible(false)
        setMessage('Key saved.')
      } else if (method === 'DELETE') {
        setInput('')
        setMessage('Key removed.')
      } else if (result) {
        setMessage(result.message)
        setHeaders(result.headers)
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="key-field"
      onSubmit={(e) => {
        e.preventDefault()
        void execute('PUT')
      }}
    >
      <label htmlFor={provider + '-key'}>{info.name}</label>
      <p className="muted">
        {info.note}{' '}
        <a href={info.href} target="_blank" rel="noreferrer">
          Open console ↗
        </a>
      </p>
      <div className="inline-fields">
        <div className="key-input">
          <input
            id={provider + '-key'}
            aria-label={info.name + ' key'}
            type={visible ? 'text' : 'password'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={1024}
            placeholder={
              suffix === undefined ? 'Enter API key' : '••••••••' + suffix
            }
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="icon"
            aria-label={visible ? 'Hide entered key' : 'Show entered key'}
            title={visible ? 'Hide entered key' : 'Show entered key'}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
        <button className="button primary" disabled={!input.trim() || busy}>
          Save
        </button>
        <button
          type="button"
          className="button"
          disabled={suffix === undefined || busy}
          onClick={() => void execute('POST')}
        >
          {provider === 'groq' ? 'Test key and read limits' : 'Test key'}
        </button>
        <button
          type="button"
          className="text-button danger"
          disabled={suffix === undefined || busy}
          onClick={() => void execute('DELETE')}
        >
          Remove
        </button>
      </div>
      {message && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
      {!!Object.keys(headers).length && (
        <dl className="limit-headers">
          {Object.entries(headers).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </form>
  )
}

export function KeyPanel() {
  const [keys, setKeys] = useState<Keys>({})
  const [error, setError] = useState('')
  useEffect(() => {
    api<Keys>('/keys')
      .then(setKeys)
      .catch((e) => setError(String(e)))
  }, [])
  async function run(provider: Provider, method: string, key?: string) {
    if (method === 'POST')
      return api<KeyResult>('/keys/' + provider + '/test', 'POST')
    setKeys(
      await api<Keys>(
        '/keys/' + provider,
        method,
        method === 'PUT' ? { key } : undefined,
      ),
    )
  }
  return (
    <section className="panel library-section">
      <header className="section-heading">
        <div>
          <KeyRound size={19} />
          <h2>API keys</h2>
        </div>
      </header>
      <p className="muted">
        Keys are stored in your local database and sent only to the
        corresponding provider for API requests.
      </p>
      {error && <p role="alert">{error}</p>}
      <KeyField provider="youtube" suffix={keys.youtube} run={run} />
      <KeyField provider="groq" suffix={keys.groq} run={run} />
    </section>
  )
}
