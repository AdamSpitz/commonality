import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { useParams } from 'react-router-dom'
import { findCauseByStable, getCause, type CauseDraft } from '../lib/causeStore'
import {
  applyPlankTexts,
  loadPlankTexts,
  loadRosterDocument,
  parseCauseRouteParams,
  placeholderPlanksFromCids,
  resolveRosterCid,
  type CauseRouteRef,
} from '../lib/causeRoster'
import { useMachinery } from '../../shared'

export interface CauseFromRoute {
  cause: CauseDraft | undefined
  /** For pages that patch the local record (and want the change shown at once). */
  setCause: Dispatch<SetStateAction<CauseDraft | undefined>>
  loading: boolean
  error: string | null
  routeRef: CauseRouteRef | null
}

type RosterFields = NonNullable<Awaited<ReturnType<typeof loadRosterDocument>>>['fields']

/** Published fields win; the local row only lends its id, timestamps, and missing anchors. */
function causeFromRoster(
  routeRef: CauseRouteRef,
  rosterCid: string,
  fields: RosterFields,
  local: CauseDraft | undefined,
): CauseDraft {
  const now = new Date().toISOString()
  return {
    id: local?.id ?? `remote:${routeRef.owner}:${routeRef.slug}`,
    planks: placeholderPlanksFromCids(fields.plankCids),
    title: fields.title,
    summary: fields.summary,
    contactUrl: fields.contactUrl,
    slug: routeRef.slug,
    founderAddress: routeRef.owner,
    rosterCid,
    mediator: fields.mediator,
    anchors: fields.anchors ?? local?.anchors,
    createdAt: local?.createdAt ?? now,
    updatedAt: local?.updatedAt ?? now,
  }
}

/**
 * The cause a `/cause/...` page is about.
 *
 * - `/cause/local/:causeId` (no owner/slug): the row in this device's store.
 * - `/cause/:owner/:slug[@cid]`: always loads the published roster — the pinned
 *   `@cid` when the link has one, otherwise the owner's latest. Published fields
 *   win over any local copy. The local row only supplies its id (so local edits
 *   still patch it), timestamps, and anchors the roster lacks. With nothing
 *   published, a local copy is shown as-is.
 *
 * Read-only: never publishes and never writes to the wallet or the store.
 */
export function useCauseFromRoute(): CauseFromRoute {
  const params = useParams<{ causeId?: string; owner?: string; slugPart?: string }>()
  const machinery = useMachinery()
  const routeRef = useMemo(
    () => parseCauseRouteParams(params.owner, params.slugPart),
    [params.owner, params.slugPart],
  )
  const localId = !routeRef ? params.causeId : undefined
  const routeKey = JSON.stringify([params.owner, params.slugPart, localId])

  const [result, setResult] = useState<{
    routeKey: string
    cause?: CauseDraft
    loading: boolean
    error: string | null
  }>(() => ({ routeKey, cause: localId ? getCause(localId) : undefined, loading: Boolean(routeRef), error: null }))

  const setCause = useCallback<Dispatch<SetStateAction<CauseDraft | undefined>>>((update) => {
    setResult((current) => current.routeKey === routeKey
      ? { ...current, cause: typeof update === 'function' ? update(current.cause) : update }
      : current)
  }, [routeKey])

  useEffect(() => {
    if (!routeRef) {
      setResult({ routeKey, cause: localId ? getCause(localId) : undefined, loading: false, error: null })
      return
    }
    let cancelled = false
    setResult({ routeKey, loading: true, error: null })
    void (async () => {
      try {
        const local = findCauseByStable(routeRef.owner, routeRef.slug)
        const rosterCid = routeRef.versionCid || await resolveRosterCid(machinery, routeRef.owner, routeRef.slug)
        if (!rosterCid) {
          if (!local) throw new Error('No published cause found for this link.')
          if (!cancelled) setResult({ routeKey, cause: local, loading: false, error: null })
          return
        }
        const loaded = await loadRosterDocument(machinery, rosterCid)
        if (!loaded) throw new Error('Could not load the published cause for this link.')
        if (cancelled) return

        const published = causeFromRoster(routeRef, rosterCid, loaded.fields, local)
        const causeId = published.id
        setResult({ routeKey, cause: published, loading: false, error: null })

        try {
          const texts = await loadPlankTexts(machinery, loaded.fields.plankCids)
          if (cancelled) return
          setCause((current) => (
            current && current.id === causeId
              ? { ...current, planks: applyPlankTexts(current.planks, texts) }
              : current
          ))
        } catch {
          // Roster already painted; missing statement bodies stay as CID stubs.
        }
      } catch (err) {
        if (!cancelled) {
          setResult({
            routeKey,
            loading: false,
            error: err instanceof Error ? err.message : 'Failed to load cause',
          })
        }
      }
    })()
    return () => { cancelled = true }
  }, [routeRef, routeKey, localId, machinery, setCause])

  if (result.routeKey !== routeKey) {
    return { cause: undefined, setCause, loading: Boolean(routeRef || localId), error: null, routeRef }
  }
  return { cause: result.cause, setCause, loading: result.loading, error: result.error, routeRef }
}
