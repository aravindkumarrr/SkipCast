import { actions, labels, type Action } from './actions'
import type { Settings } from '../types'

export function bindings(
  settings: Settings,
  action: Action,
): readonly string[] {
  return settings.shortcuts[action] ?? actions[action]
}
export function shortcutLabel(key: string) {
  return (
    { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }[key] ||
    key
  )
}
export function normalizeKey(key: string) {
  if (key === ' ') return 'Space'
  return key.length === 1 ? key.toUpperCase() : key
}
export function actionTitle(settings: Settings, action: Action): string {
  const keys = bindings(settings, action)
  return (
    labels[action] +
    (keys.length ? ' (' + keys.map(shortcutLabel).join(' / ') + ')' : '')
  )
}
