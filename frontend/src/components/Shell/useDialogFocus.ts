import { useEffect, useRef } from 'react'

const focusable =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]'

export function useDialogFocus() {
  const dialog = useRef<HTMLElement>(null)
  useEffect(() => {
    const previous = document.activeElement
    const panel = dialog.current
    if (!panel) return
    const controls = () =>
      Array.from(panel.querySelectorAll<HTMLElement>(focusable)).filter(
        (el) => el.getClientRects().length,
      )
    controls()[0]?.focus()
    function trap(event: KeyboardEvent) {
      if (event.key !== 'Tab') return
      const items = controls()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (
        !panel?.contains(document.activeElement) ||
        (event.shiftKey
          ? document.activeElement === first
          : document.activeElement === last)
      ) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target.focus()
      }
    }
    document.addEventListener('keydown', trap)
    return () => {
      document.removeEventListener('keydown', trap)
      if (
        previous instanceof HTMLElement &&
        !panel.contains(previous) &&
        previous.isConnected
      )
        previous.focus()
    }
  }, [])
  return dialog
}
