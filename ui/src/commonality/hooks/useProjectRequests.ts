import { loadProjectRequestBoard, type ProjectRequestBoard } from '@commonality/sdk/project-requests'
import { useEffect, useState } from 'react'
import { useMachinery } from '../../shared'

export function useProjectRequests(): { board: ProjectRequestBoard | null; loading: boolean; error: string | null; reload: () => void } {
  const machinery = useMachinery()
  const [board, setBoard] = useState<ProjectRequestBoard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    loadProjectRequestBoard(machinery)
      .then((next) => {
        if (!cancelled) {
          setBoard(next)
          setError(null)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not load project requests.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [machinery, nonce])

  return { board, loading, error, reload: () => setNonce((value) => value + 1) }
}
