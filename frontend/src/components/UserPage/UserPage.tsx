import { X } from 'lucide-react'
import { useDialogFocus } from '../Shell/useDialogFocus'
import { hosted } from '../../lib/runtime'
import type { HistoryItem } from '../../types'
import { History } from './History'
import { KeyPanel } from './KeyPanel'

export function UserPage({
  history,
  close,
  open,
  remove,
}: {
  history: HistoryItem[]
  close: () => void
  open: (item: HistoryItem) => void
  remove: (ids: string[]) => Promise<void>
}) {
  const dialog = useDialogFocus()
  return (
    <div
      className="dialog-shade"
      onClick={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <section
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Your library"
        className="dialog library"
      >
        <header className="section-heading">
          <div>
            <h1>Your library</h1>
          </div>
          <button
            className="icon"
            aria-label="Close library"
            title="Close library (Esc)"
            onClick={close}
          >
            <X size={20} />
          </button>
        </header>
        <History items={history} open={open} remove={remove} />
        {!hosted && <KeyPanel />}
      </section>
    </div>
  )
}
