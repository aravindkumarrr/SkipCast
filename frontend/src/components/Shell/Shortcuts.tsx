import { Keyboard, X } from 'lucide-react'
import { useDialogFocus } from './useDialogFocus'
import { actions, labels, type Action } from '../../lib/actions'
import { bindings, shortcutLabel } from '../../lib/shortcuts'
import type { Settings } from '../../types'

export function Shortcuts({
  settings,
  close,
}: {
  settings: Settings
  close: () => void
}) {
  const dialog = useDialogFocus()
  return (
    <div
      className="dialog-shade"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section
        ref={dialog}
        className="dialog shortcuts"
        aria-modal="true"
        role="dialog"
        aria-label="Keyboard shortcuts"
      >
        <header className="section-heading">
          <div>
            <Keyboard size={20} />
            <h2>Keyboard shortcuts</h2>
          </div>
          <button
            className="icon"
            aria-label="Close shortcuts"
            title="Close shortcuts (Esc)"
            onClick={close}
          >
            <X size={19} />
          </button>
        </header>
        <dl>
          {(Object.keys(actions) as Action[]).map((action) => (
            <div key={action}>
              <dt>{labels[action]}</dt>
              <dd>
                {bindings(settings, action).map((key) => (
                  <kbd key={key}>{shortcutLabel(key)}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
