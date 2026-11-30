import { useEffect, useState } from 'react'
import { getProject } from '@commonality/sdk/lazy-giving'
import { loadProjectWithCache, projectFoldCacheOptions } from '@ui/shared/funding'
import { mapWithConcurrency, PLANK_QUERY_CONCURRENCY } from '../lib/concurrency'
import { useMachinery } from '../../shared'

/**
 * Creation time (ms) per lowercased project address, for "new since" deltas on
 * home follow cards. Addresses whose project has no `createdAt` are omitted.
 */
export function useProjectCreationTimes(addresses: readonly string[]): { times: Map<string, number>; loading: boolean } {
  const machinery = useMachinery()
  const key = [...new Set(addresses.map((a) => a.toLowerCase()))].sort().join('\0')
  const [times, setTimes] = useState<Map<string, number>>(() => new Map())
  const [resolvedKey, setResolvedKey] = useState<string | null>(null)
  // Pending on the render that first sees addresses, not only after the effect.
  const loading = key !== '' && resolvedKey !== key

  useEffect(() => {
    const ids = key ? key.split('\0') : []
    if (ids.length === 0) {
      setTimes(new Map())
      setResolvedKey(key)
      return
    }
    let cancelled = false
    const cacheOptions = projectFoldCacheOptions(machinery)
    void mapWithConcurrency(ids, PLANK_QUERY_CONCURRENCY, async (id) => {
      const project = cacheOptions
        ? await loadProjectWithCache(machinery, id, cacheOptions).catch(() => null)
        : await getProject(machinery, id).catch(() => null)
      const ms = project?.createdAt ? Date.parse(project.createdAt) : NaN
      return [id, ms] as const
    }).then((rows) => {
      if (cancelled) return
      setTimes(new Map(rows.filter(([, ms]) => Number.isFinite(ms))))
    }).catch(() => undefined).finally(() => {
      if (!cancelled) setResolvedKey(key)
    })
    return () => { cancelled = true }
  }, [machinery, key])

  return { times, loading }
}
