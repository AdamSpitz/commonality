/**
 * Projects aligned with a cause's planks.
 *
 * Alignment attestations attach to a *statement*, never to a cause — so a
 * cause's project list is the union of its planks' lists, and this asks each
 * plank separately. A project aligned with two planks is still one project:
 * it is deduped by address and remembers which planks it came from, so the
 * page can say which statement someone actually vouched for.
 *
 * Attaching low and aggregating high is the rule, not a preference: a project
 * aligned with a plank propagates up every implication arrow that plank has,
 * while one aligned with a conjunction appears on exactly one board. See
 * `docs/founder/shaping-your-cause-statements.md` § Align low, aggregate high.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  foldAlignedProjectFunding,
  getAllAlignedProjectsForCause,
  type AlignedProjectFundingTotals,
} from '@commonality/sdk/fundingportals'
import { ETH_CURRENCY, type Currency, type IpfsCidV1 } from '@commonality/sdk/utils'
import {
  selectAlignedContentContracts,
  useContentFundingState,
  useUnmaterializedProspectiveRoundAddresses,
} from '@ui/content-funding'
import { useTrustedContentAttesters } from '@ui/shared'
import { mapWithConcurrency, PLANK_QUERY_CONCURRENCY } from '../lib/concurrency'
import { useMachinery } from '../../shared'

function contentAttestationsFingerprint(
  attestations: Map<string, { attested: boolean; statementCid: string; attester: string }[]>,
): string {
  return [...attestations.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, list]) => {
      const inner = list
        .map((row) => `${row.attested ? 1 : 0}:${row.statementCid}:${row.attester.toLowerCase()}`)
        .sort()
        .join(',')
      return `${id}=${inner}`
    })
    .join('|')
}

export interface CauseProject {
  projectAddress: string
  fundingCurrency: Currency
  totalReceived: string
  threshold: string
  deadline: string
  /** CIDs of the planks this project was attested as aligned with. */
  viaPlankCids: string[]
  /** Block timestamp (unix seconds) or ISO time from the alignment read. */
  createdAt?: string
  /** 'direct' if it is directly aligned with any plank, else 'indirect'. */
  alignmentType: 'direct' | 'indirect'
  /** Present when this row is (also) a content-funding contract with attested posts. */
  alignedContentItemCount?: number
  contentItemCount?: number
}

export interface UseCauseProjectsResult {
  projects: CauseProject[]
  totals: AlignedProjectFundingTotals | undefined
  /** Aligned project count per plank CID, for the per-plank strip. */
  countByPlankCid: Map<string, number>
  loading: boolean
  error: string | null
  refresh: () => void
}

export function useCauseProjects(
  publishedCids: string[],
  trustedImplicationAttesters?: Iterable<string>,
  trustedAlignmentAttesters?: Iterable<string>,
  enabled = true,
): UseCauseProjectsResult {
  const machinery = useMachinery()
  const {
    channels,
    contentAttestations,
    loading: contentLoading,
  } = useContentFundingState()
  const trustedContentAttesters = useTrustedContentAttesters()
  const unmaterializedProspective = useUnmaterializedProspectiveRoundAddresses()
  const unmaterializedReady = unmaterializedProspective !== undefined
  const unmaterializedKey = unmaterializedReady
    ? unmaterializedProspective.slice().sort().join('\0')
    : null
  const contentTrustKey = trustedContentAttesters
    .map((entry) => entry.address.toLowerCase())
    .sort()
    .join('\0')
  const contentAttestationsKey = contentAttestationsFingerprint(contentAttestations)
  const publishedKey = publishedCids.join('\0')
  const [projects, setProjects] = useState<CauseProject[]>([])
  const [totals, setTotals] = useState<AlignedProjectFundingTotals>()
  const [loading, setLoading] = useState(() => publishedCids.length > 0 && enabled)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const implicationTrustKey = trustedImplicationAttesters
    ? [...trustedImplicationAttesters].map((address) => address.toLowerCase()).sort().join('\0')
    : ''
  const alignmentTrustKey = trustedAlignmentAttesters
    ? [...trustedAlignmentAttesters].map((address) => address.toLowerCase()).sort().join('\0')
    : ''
  const generationRef = useRef(0)

  const refresh = useCallback(() => setTick((n) => n + 1), [])

  useEffect(() => {
    const cids = publishedKey ? publishedKey.split('\0').filter(Boolean) : []
    if (cids.length === 0) {
      setProjects([])
      setTotals(undefined)
      setLoading(false)
      setError(null)
      return
    }
    // Keep prior results while a gate (trust settle) flips; avoids a white flash
    // of empty project list on focus/interval trust reloads.
    if (!enabled) {
      setLoading(false)
      return
    }

    // Generation guards against an older fetch resolving last; `cancelled`
    // covers unmount and dependency changes.
    const generation = ++generationRef.current
    let cancelled = false
    const isStale = () => cancelled || generation !== generationRef.current
    setLoading(true)
    setError(null)

    void (async () => {
      try {
        const perPlank = await mapWithConcurrency(
          cids,
          PLANK_QUERY_CONCURRENCY,
          async (cid) => ({
            cid,
            aligned: await getAllAlignedProjectsForCause(
              machinery,
              cid as IpfsCidV1,
              implicationTrustKey ? implicationTrustKey.split('\0') : undefined,
              alignmentTrustKey ? alignmentTrustKey.split('\0') : undefined,
            ),
          }),
        )
        if (isStale()) return

        // Dedupe by project address: one project aligned with three planks is
        // one project's worth of money, and summing per-plank totals instead
        // would report it three times.
        const byAddress = new Map<string, CauseProject>()
        for (const { cid, aligned } of perPlank) {
          for (const project of aligned) {
            const key = project.projectAddress.toLowerCase()
            const existing = byAddress.get(key)
            if (existing) {
              if (!existing.viaPlankCids.includes(cid)) existing.viaPlankCids.push(cid)
              // Direct alignment with any plank is the stronger claim.
              if (project.alignmentType === 'direct') existing.alignmentType = 'direct'
              continue
            }
            byAddress.set(key, {
              projectAddress: project.projectAddress,
              fundingCurrency: project.fundingCurrency,
              totalReceived: project.totalReceived,
              threshold: project.threshold,
              deadline: project.deadline,
              alignmentType: project.alignmentType,
              viaPlankCids: [cid],
              ...(project.createdAt ? { createdAt: project.createdAt } : {}),
            })
          }
        }

        const contentContracts = unmaterializedReady
          ? selectAlignedContentContracts(
              channels,
              contentAttestations,
              cids,
              contentTrustKey ? contentTrustKey.split('\0') : undefined,
              unmaterializedKey ? unmaterializedKey.split('\0') : [],
            )
          : []
        for (const contract of contentContracts) {
          const key = contract.contractAddress.toLowerCase()
          const existing = byAddress.get(key)
          if (existing) {
            existing.alignedContentItemCount = contract.alignedItemCount
            existing.contentItemCount = contract.contentItemCount
            for (const cid of contract.viaStatementCids) {
              if (!existing.viaPlankCids.includes(cid)) existing.viaPlankCids.push(cid)
            }
            continue
          }
          byAddress.set(key, {
            projectAddress: contract.contractAddress,
            fundingCurrency: contract.fundingCurrency ?? ETH_CURRENCY,
            totalReceived: contract.totalReceived,
            threshold: contract.threshold,
            deadline: contract.deadline,
            alignmentType: 'direct',
            viaPlankCids: [...contract.viaStatementCids],
            alignedContentItemCount: contract.alignedItemCount,
            contentItemCount: contract.contentItemCount,
          })
        }

        const deduped = [...byAddress.values()]
        const folded = await foldAlignedProjectFunding(
          machinery,
          deduped.map((project) => ({
            projectAddress: project.projectAddress,
            fundingCurrency: project.fundingCurrency,
            totalReceived: project.totalReceived,
            threshold: project.threshold,
            deadline: project.deadline,
          })),
        )
        if (isStale()) return
        setProjects(deduped)
        setTotals(folded)
      } catch (err) {
        if (isStale()) return
        setProjects([])
        setTotals(undefined)
        setError(err instanceof Error ? err.message : 'Failed to load projects')
      } finally {
        if (!isStale()) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    machinery,
    publishedKey,
    tick,
    implicationTrustKey,
    alignmentTrustKey,
    enabled,
    channels.length,
    contentAttestationsKey,
    contentTrustKey,
    contentLoading,
    unmaterializedReady,
    unmaterializedKey,
  ])

  const countByPlankCid = useMemo(() => {
    const counts = new Map<string, number>()
    for (const project of projects) {
      for (const cid of project.viaPlankCids) {
        counts.set(cid, (counts.get(cid) ?? 0) + 1)
      }
    }
    return counts
  }, [projects])

  return { projects, totals, countByPlankCid, loading, error, refresh }
}
