import { useEffect, useState } from 'react'
import { Alert, Box, CircularProgress, Stack, Typography } from '@mui/material'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { getImplicationsFrom, getStatement } from '@commonality/sdk/conceptspace'
import { getTotalFundingForCause } from '@commonality/sdk/fundingportals'
import type { IpfsCidV1 } from '@commonality/sdk/utils'
import { useTrustedAttesters, useMachinery } from '../../shared'
import { ClusterMediatorOptIn } from '../components/ClusterMediatorOptIn'
import { BridgeSetGrid, type CellStats } from '../components/BridgeSetGrid'
import { loadPlankTexts, parseCauseRouteParams, resolveRosterCid } from '../lib/causeRoster'
import { createCause, updateCause } from '../lib/causeStore'
import {
  linksABridgeNeeds,
  loadBridgeDocument,
  loadBridgeSetDocument,
  projectBridgeSet,
  projectSingleBridge,
  resolveHandleCid,
  type BridgeFields,
  type BridgeSetProjection,
} from '../lib/bridgeSet'

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

export function LegacyBridgeRedirect() {
  const { owner, slugPart } = useParams<{ owner: string; slugPart: string }>()
  if (!owner || !slugPart) return <Navigate to="/bridges/new" replace />
  return <Navigate to={`/bridges/${owner}/${slugPart}`} replace />
}

export function SingleBridgePage() {
  return <BridgeSetPage single />
}

export function BridgeSetPage({ single = false }: { single?: boolean }) {
  const { owner, slugPart } = useParams<{ owner: string; slugPart: string }>()
  const navigate = useNavigate()
  const machinery = useMachinery()
  const trusted = useTrustedAttesters()
  const parsed = parseCauseRouteParams(owner, slugPart)
  const [view, setView] = useState<BridgeSetProjection | null>(null)
  const [texts, setTexts] = useState<Map<string, string>>(new Map())
  const [stats, setStats] = useState<Map<string, CellStats>>(new Map())
  const [links, setLinks] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!parsed) {
      setError('This link is missing an owner or a slug.')
      setLoading(false)
      return
    }
    let cancelled = false
    void (async () => {
      setLoading(true)
      setError(null)
      try {
        const cid = parsed.versionCid ?? await resolveHandleCid(machinery, parsed.owner, parsed.slug)
        if (!cid) throw new Error('Nothing is published at this link yet.')
        if (single) {
          const fields = await loadBridgeDocument(machinery, cid)
          if (!fields) throw new Error('That publication is not a bridge.')
          const latest = fields.handle
            ? await resolveHandleCid(machinery, fields.handle.owner, fields.handle.slug)
            : null
          const rosterCache = new Map<string, string | null>()
          const latestRoster = async (boardOwner: string, slug: string) => {
            const key = `${boardOwner}/${slug}`
            if (!rosterCache.has(key)) rosterCache.set(key, await resolveRosterCid(machinery, boardOwner, slug))
            return rosterCache.get(key)
          }
          const rosterSync = new Map<string, string | null>()
          for (const camp of fields.camps) {
            if (!camp.naturalSource) continue
            rosterSync.set(
              `${camp.naturalSource.owner}/${camp.naturalSource.slug}`,
              (await latestRoster(camp.naturalSource.owner, camp.naturalSource.slug)) ?? null,
            )
          }
          if (cancelled) return
          setView(projectSingleBridge(fields, cid, {
            bridgeCid: latest,
            rosterCid: (boardOwner, slug) => rosterSync.get(`${boardOwner}/${slug}`),
          }))
          await fillDetails([fields], cancelled)
          return
        }
        const set = await loadBridgeSetDocument(machinery, cid)
        if (!set) throw new Error('That publication is not a bridge set.')
        const bridges = new Map<string, BridgeFields | null>()
        const loaded: BridgeFields[] = []
        for (const inclusion of set.bridges) {
          const fields = await loadBridgeDocument(machinery, inclusion.bridgeCid)
          bridges.set(inclusion.bridgeCid, fields)
          if (fields) loaded.push(fields)
        }
        const latestBridge = new Map<string, string | null>()
        const latestRoster = new Map<string, string | null>()
        for (const fields of loaded) {
          const handle = fields.handle
          if (handle) {
            const key = `${handle.owner}/${handle.slug}`
            if (!latestBridge.has(key)) {
              latestBridge.set(key, await resolveHandleCid(machinery, handle.owner, handle.slug))
            }
          }
          for (const camp of fields.camps) {
            if (!camp.naturalSource) continue
            const key = `${camp.naturalSource.owner}/${camp.naturalSource.slug}`
            if (!latestRoster.has(key)) {
              latestRoster.set(key, await resolveRosterCid(machinery, camp.naturalSource.owner, camp.naturalSource.slug))
            }
          }
        }
        for (const inclusion of set.bridges) {
          if (!inclusion.sourceHandle) continue
          const key = `${inclusion.sourceHandle.owner}/${inclusion.sourceHandle.slug}`
          if (!latestBridge.has(key)) {
            latestBridge.set(key, await resolveHandleCid(machinery, inclusion.sourceHandle.owner, inclusion.sourceHandle.slug))
          }
        }
        if (cancelled) return
        setView(projectBridgeSet({
          set,
          bridgesByCid: bridges,
          latestBridgeCid: (handle) => latestBridge.get(`${handle.owner}/${handle.slug}`),
          latestRosterCid: (boardOwner, slug) => latestRoster.get(`${boardOwner}/${slug}`),
        }))
        await fillDetails(loaded, cancelled)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }

    async function fillDetails(bridges: BridgeFields[], cancelledFlag: boolean) {
      const cids = new Set<string>()
      for (const fields of bridges) {
        cids.add(fields.commonGround)
        for (const camp of fields.camps) {
          cids.add(camp.modified)
          if (camp.natural) cids.add(camp.natural)
        }
      }
      const textMap = await loadPlankTexts(machinery, [...cids])
      const statMap = new Map<string, CellStats>()
      await Promise.all([...cids].map(async (statementCid) => {
        try {
          const statement = await getStatement(machinery, statementCid as IpfsCidV1)
          let funding: string | null = null
          try {
            const metrics = await getTotalFundingForCause(
              machinery,
              statementCid as IpfsCidV1,
              trusted,
            )
            const parts = []
            if (metrics.projectCount) parts.push(`${metrics.projectCount} project${metrics.projectCount === 1 ? '' : 's'}`)
            if (metrics.noteCount) parts.push(`${metrics.noteCount} note${metrics.noteCount === 1 ? '' : 's'}`)
            funding = parts.length ? parts.join(', ') : 'No funding yet'
          } catch {
            funding = null
          }
          statMap.set(statementCid, { signers: statement?.believerCount ?? 0, funding })
        } catch {
          statMap.set(statementCid, { signers: null, funding: null })
        }
      }))
      const linkMap = new Map<string, string>()
      if (trusted.length === 0) {
        for (const fields of bridges) {
          for (const link of linksABridgeNeeds(fields)) {
            if (link.role === 'natural-to-modified') continue
            linkMap.set(`${link.fromCid}→${link.toCid}`, 'No trusted implication attester is configured.')
          }
        }
      } else {
        await Promise.all(bridges.flatMap((fields) => linksABridgeNeeds(fields).filter((link) => link.role !== 'natural-to-modified').map(async (link) => {
          const found = await getImplicationsFrom(machinery, link.fromCid as IpfsCidV1, trusted)
          const confirmed = found.some((item) => item.toStatementCid === link.toCid)
          linkMap.set(
            `${link.fromCid}→${link.toCid}`,
            confirmed ? 'Attester confirmed.' : 'Not confirmed by the attester.',
          )
        })))
      }
      if (cancelledFlag) return
      setTexts(textMap)
      setStats(statMap)
      setLinks(linkMap)
    }
  }, [machinery, parsed?.owner, parsed?.slug, parsed?.versionCid, single, trusted])

  if (loading) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    )
  }
  if (error || !view) {
    return <Alert severity="error">{error ?? 'Could not read this publication.'}</Alert>
  }

  const hypothesis = single
    ? `${shortAddress(view.author)}'s bridge on ${view.title}.`
    : `${shortAddress(view.author)}'s hypothesis about where these camps meet.`

  return (
    <Stack spacing={2.5} data-testid={single ? 'bridge-page' : 'bridge-set-page'}>
      <Stack spacing={0.75}>
        <Typography variant="overline" sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main' }}>
          {single ? 'Bridge' : 'Bridge set'}
        </Typography>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 800 }}>{view.title}</Typography>
        <Typography variant="body1">{hypothesis}</Typography>
        {view.note && <Typography color="text.secondary">{view.note}</Typography>}
      </Stack>
      <BridgeSetGrid
        view={view}
        texts={texts}
        statsFor={(cid) => stats.get(cid)}
        linkStatus={(fromCid, toCid) => links.get(`${fromCid}→${toCid}`) ?? null}
        onStartBoard={single ? undefined : (camp, cids) => {
          const draft = createCause()
          updateCause(draft.id, {
            title: `${view.title}: ${camp}`,
            summary: `Copied from the ${camp} row of ${view.title}. This board is yours; the bridge set is not.`,
            planks: cids.map((cid) => ({
              id: crypto.randomUUID(),
              text: texts.get(cid) || cid,
              origin: 'user' as const,
              cid,
            })),
          })
          navigate(`/cause/${draft.id}/edit`)
        }}
      />
      <ClusterMediatorOptIn
        fields={{
          mediatorAddress: view.author,
          mediatorName: shortAddress(view.author),
          mediatorNote: view.note || view.title,
        }}
      />
    </Stack>
  )
}
