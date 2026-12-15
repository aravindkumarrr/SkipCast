import {
  ArrowRight,
  AudioLines,
  CircleHelp,
  Film,
  Link2,
  Search,
  UserRound,
} from 'lucide-react'
import type { FormEvent, Ref } from 'react'
import { hosted } from '../../lib/runtime'

export function TopBar({
  watching,
  search,
  submit,
  busy,
  home,
  account,
  help,
  accountTitle,
  helpTitle,
  searchTitle,
}: {
  watching: boolean
  search: Ref<HTMLInputElement>
  submit: (url: string) => void
  busy: boolean
  home: () => void
  account: () => void
  help: () => void
  accountTitle: string
  helpTitle: string
  searchTitle: string
}) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = event.currentTarget.elements.namedItem(
      'video-url',
    ) as HTMLInputElement
    if (input.value.trim()) submit(input.value.trim())
  }
  return (
    <header className={'topbar ' + (watching ? 'topbar-watch' : '')}>
      <button className="brand" onClick={home} aria-label="SkipCast home">
        <span className="brand-mark">
          <AudioLines size={22} />
        </span>
        <span>SkipCast</span>
      </button>
      <form
        className="compact-search"
        onSubmit={onSubmit}
        aria-hidden={!watching}
      >
        <Search size={17} />
        <input
          name="video-url"
          ref={watching ? search : undefined}
          aria-label="YouTube link"
          placeholder="Paste a YouTube link"
          title={searchTitle}
          tabIndex={watching ? 0 : -1}
        />
        <button
          type="submit"
          className="icon"
          aria-label="Open video"
          title="Open video (Enter)"
          disabled={busy}
          tabIndex={watching ? 0 : -1}
        >
          <ArrowRight size={18} />
        </button>
      </form>
      <button
        className="icon header-help"
        onClick={help}
        aria-label={helpTitle}
        title={helpTitle}
      >
        <CircleHelp size={19} />
      </button>
      <button
        className="icon account-icon"
        onClick={account}
        aria-label={accountTitle}
        title={accountTitle}
      >
        <UserRound size={19} />
      </button>
    </header>
  )
}

export function Landing({
  search,
  submit,
  busy,
  error,
  recent,
  openRecent,
}: {
  search: Ref<HTMLInputElement>
  submit: (url: string) => void
  busy: boolean
  error: string
  recent?: { title: string; thumbnail: string }
  openRecent: () => void
}) {
  return (
    <main className="welcome">
      <section className="hero">
        <div className="hero-symbol" aria-hidden="true">
          <div className="wave-decoration">
            {[13, 24, 38, 27, 17, 10, 16, 29, 44, 26, 16, 23, 13].map(
              (height, index) => (
                <i
                  key={index}
                  style={{ height, opacity: 0.15 + (index % 5) * 0.12 }}
                />
              ),
            )}
          </div>
          <span>
            <AudioLines size={29} />
          </span>
        </div>
        <h1>
          A quieter way
          <br />
          to watch<span>.</span>
        </h1>
        <form
          className="hero-search"
          onSubmit={(e) => {
            e.preventDefault()
            const input = e.currentTarget.elements.namedItem(
              'video-url',
            ) as HTMLInputElement
            if (input.value.trim()) submit(input.value.trim())
          }}
        >
          <Link2 size={20} />
          <input
            name="video-url"
            ref={search}
            aria-label="YouTube link"
            placeholder="Paste a YouTube link"
            autoComplete="off"
            required
          />
          <button className="button primary" disabled={busy}>
            {busy ? 'Opening…' : 'Open video'}
            <ArrowRight size={17} />
          </button>
        </form>
        <div className="landing-hint">
          <kbd>/</kbd>
          <span>Focus search</span>
          <span className="hint-dot" />
          <Film size={15} />
          <span>YouTube links and video IDs</span>
        </div>
        {error && (
          <p className="message" role="alert">
            {error}
          </p>
        )}
        {recent && (
          <button className="resume-card" onClick={openRecent}>
            <img src={recent.thumbnail} alt="" />
            <span>
              <small>Continue watching</small>
              <strong>{recent.title}</strong>
            </span>
            <ArrowRight size={17} />
          </button>
        )}
      </section>
      <footer className="landing-footer">
        <span>
          <i /> {hosted ? 'Private cloud' : 'Running locally'}
        </span>
      </footer>
    </main>
  )
}
