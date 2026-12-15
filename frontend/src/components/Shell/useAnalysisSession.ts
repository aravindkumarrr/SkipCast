import { useEffect, useRef } from 'react'
import { api } from '../../lib/api'
import { hosted } from '../../lib/runtime'
import { useAnalysis } from '../../state/analysis'
import type { Analysis } from '../../types'

export function useAnalysisSession(id: string, time: React.RefObject<number>) {
  const data = useAnalysis((s) => s.data)
  const paused = useAnalysis((s) => s.paused)
  const state = useAnalysis.getState()
  const revision = useRef(0)
  const mutationCount = useRef(0)
  const path = '/video/' + id
  async function mutate(endpoint: string, method = 'PUT', body?: unknown) {
    if (endpoint.startsWith('/analysis?refresh')) state.pause(false)
    const request = ++revision.current
    mutationCount.current++
    try {
      const results = await api<Analysis>(path + endpoint, method, body)
      if (request === revision.current) state.update(id, results)
    } finally {
      mutationCount.current--
    }
  }
  useEffect(() => {
    state.select(id)
    if (!id) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let last = -1
    let lastControl = 0
    const release = () => {
      void fetch('/api' + path + '/control', {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {})
    }
    async function tick(initial = false) {
      const version = revision.current
      try {
        const position = time.current
        const sendControl =
          Math.abs(position - last) > 2 || Date.now() - lastControl > 12000
        let result: Analysis
        if (initial)
          result = await api(
            path + '/analysis',
            'POST',
            undefined,
            abort.signal,
          )
        else if (sendControl) {
          result = await api(
            path + '/control',
            'PUT',
            { playhead: position },
            abort.signal,
          )
          last = position
          lastControl = Date.now()
        } else
          result = await api(path + '/analysis', 'GET', undefined, abort.signal)
        if (
          version === revision.current &&
          mutationCount.current === 0 &&
          !abort.signal.aborted
        )
          state.update(id, result)
      } catch (err) {
        if (
          !abort.signal.aborted &&
          useAnalysis.getState().data.stage === 'idle'
        ) {
          state.update(id, {
            ...useAnalysis.getState().data,
            message: String(err),
          })
        }
      }
      if (!hosted && !abort.signal.aborted)
        timer = setTimeout(() => void tick(), 850)
    }
    if (!hosted) window.addEventListener('pagehide', release)
    void tick(true)
    return () => {
      abort.abort()
      clearTimeout(timer)
      if (!hosted) {
        window.removeEventListener('pagehide', release)
        release()
      }
    }
  }, [id])
  return {
    data,
    paused,
    mutate,
    pause: async () => {
      const current = useAnalysis.getState()
      const next = !(current.paused || current.data.stage === 'paused')
      state.pause(next)
      try {
        await mutate('/control', 'PUT', {
          paused: next,
          playhead: time.current,
        })
      } catch (err) {
        state.pause(!next)
        throw err
      }
    },
  }
}
