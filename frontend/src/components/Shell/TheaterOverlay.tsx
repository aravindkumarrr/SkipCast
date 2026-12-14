export function TheaterOverlay({
  active,
  close,
}: {
  active: boolean
  close: () => void
}) {
  return (
    <button
      className={'theater-overlay ' + (active ? 'visible' : '')}
      aria-label="Exit focus mode"
      title="Exit focus mode (Esc)"
      tabIndex={active ? 0 : -1}
      aria-hidden={!active}
      onClick={close}
    />
  )
}
