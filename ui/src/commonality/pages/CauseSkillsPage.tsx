import { useEffect, useMemo, useState } from 'react'
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material'
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom'
import { SKILL_PLEDGE_KIND, SKILL_REQUEST_KIND } from '@commonality/sdk/volunteer-discovery'
import { VolunteerDiscoverySection } from '@ui/fundingportals'
import { useAlignmentTrust } from '../hooks/useAlignmentTrust'
import {
  causePath,
  getCause,
  listCauses,
  publishedPlanks,
  type CauseDraft,
} from '../lib/causeStore'
import {
  loadRosterDocument,
  parseCauseRouteParams,
  placeholderPlanksFromCids,
  resolveRosterCid,
} from '../lib/causeRoster'
import { useMachinery } from '../../shared'

function findLocalByStable(owner: string, slug: string): CauseDraft | undefined {
  const ownerLc = owner.toLowerCase()
  return listCauses().find(
    (cause) => cause.slug === slug && cause.founderAddress?.toLowerCase() === ownerLc,
  )
}

export function CauseSkillsPage() {
  const params = useParams<{ causeId?: string; owner?: string; slugPart?: string }>()
  const [searchParams] = useSearchParams()
  const machinery = useMachinery()
  const { trustedAlignmentAttesters } = useAlignmentTrust()
  const routeRef = useMemo(
    () => parseCauseRouteParams(params.owner, params.slugPart),
    [params.owner, params.slugPart],
  )
  const localId = !routeRef ? params.causeId : undefined
  const [cause, setCause] = useState<CauseDraft | undefined>(() =>
    localId ? getCause(localId) : undefined,
  )
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadingCause, setLoadingCause] = useState(Boolean(routeRef))

  useEffect(() => {
    if (!localId) return
    setCause(getCause(localId))
    setLoadingCause(false)
  }, [localId])

  useEffect(() => {
    if (!routeRef) return
    let cancelled = false
    void (async () => {
      setLoadingCause(true)
      setLoadError(null)
      try {
        const local = findLocalByStable(routeRef.owner, routeRef.slug)
        const rosterCid = routeRef.versionCid || await resolveRosterCid(machinery, routeRef.owner, routeRef.slug)
        if (!rosterCid) {
          if (local && !cancelled) setCause(local)
          else if (!cancelled) setLoadError('No published cause found for this link.')
          return
        }
        const loaded = await loadRosterDocument(machinery, rosterCid)
        if (!loaded) throw new Error('Could not load the published cause for this link.')
        if (cancelled) return
        setCause({
          id: local?.id ?? `remote:${routeRef.owner}:${routeRef.slug}`,
          planks: placeholderPlanksFromCids(loaded.fields.plankCids),
          title: loaded.fields.title,
          summary: loaded.fields.summary,
          slug: routeRef.slug,
          founderAddress: routeRef.owner,
          rosterCid,
          createdAt: local?.createdAt ?? new Date().toISOString(),
          updatedAt: local?.updatedAt ?? new Date().toISOString(),
        })
      } catch (err) {
        if (!cancelled) {
          setCause(undefined)
          setLoadError(err instanceof Error ? err.message : 'Failed to load cause')
        }
      } finally {
        if (!cancelled) setLoadingCause(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [routeRef, machinery])

  if (loadingCause && !cause) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (!cause) {
    return (
      <Alert severity="warning" sx={{ borderRadius: 2 }}>
        {loadError || 'Cause not found on this device.'}
      </Alert>
    )
  }

  const statementCids = publishedPlanks(cause).map((plank) => plank.cid!).filter(Boolean)
  const focus = searchParams.get('focus')
  const viewKind = focus === 'skill-requests'
    ? SKILL_REQUEST_KIND
    : focus === 'skill-pledges'
      ? SKILL_PLEDGE_KIND
      : undefined

  return (
    <Stack spacing={2.5} data-testid="cause-skills-page">
      <Button component={RouterLink} to={causePath(cause)} sx={{ textTransform: 'none', alignSelf: 'flex-start' }}>
        ← Back to cause board
      </Button>
      <Box>
        <Typography variant="overline" sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main' }}>
          Skills
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 560 }}>
          Skill pledges toward this cause’s statements, and skill requests.
          These are not money pledges and not project requests.
        </Typography>
      </Box>
      <Box id={viewKind === SKILL_REQUEST_KIND ? 'skill-requests' : 'skill-pledges'}>
        <VolunteerDiscoverySection
          statementCids={statementCids}
          trustedAuthors={trustedAlignmentAttesters}
          viewKind={viewKind}
        />
      </Box>
    </Stack>
  )
}
