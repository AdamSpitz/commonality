import { useEffect, useState } from 'react'
import { loadProjectRequestBoard } from '@commonality/sdk/project-requests'
import { useMachinery } from '../../shared'

export interface ProjectRequestSummaryItem {
  actor: string
  slug: string
  outcome: string
}

export function useProjectRequestSummary(statementCids: readonly string[]) {
  const machinery = useMachinery()
  const key = statementCids.join('\0')
  const [summary, setSummary] = useState<{ count: number; items: ProjectRequestSummaryItem[] } | null>(null)

  useEffect(() => {
    const wanted = new Set(key.split('\0').filter(Boolean))
    if (wanted.size === 0) {
      setSummary({ count: 0, items: [] })
      return
    }
    let cancelled = false
    setSummary(null)
    void loadProjectRequestBoard(machinery).then((board) => {
      if (cancelled) return
      const items = board.requests.flatMap((request) => {
        const body = request.current?.body
        if (!body || !body.statementCids.some((cid) => wanted.has(cid))) return []
        return [{ actor: request.actor, slug: request.slug, outcome: body.outcome }]
      })
      setSummary({ count: items.length, items })
    }).catch(() => {
      if (!cancelled) setSummary({ count: 0, items: [] })
    })
    return () => {
      cancelled = true
    }
  }, [machinery, key])

  return summary
}
