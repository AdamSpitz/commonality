import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Button, Chip, Paper, Stack, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { useAccount } from 'wagmi'
import { TrustNetworkRefreshIndicator } from '@ui/shared'
import { AlignmentTrustGate } from '../components/AlignmentTrustGate'
import { PendingValue, ProjectFollowCard, StatementSetFollowCard, type ReportHeadline } from '../components/FollowCard'
import { followCardId } from '../components/followCardId'
import { useAlignmentTrust } from '../hooks/useAlignmentTrust'
import { useDonationSummary, type DonationSummary } from '../hooks/useDonationSummary'
import { useUserCauses } from '../hooks/useUserCauses'
import { useUserProjects } from '../hooks/useUserProjects'
import { causePath, causeTitle } from '../lib/causeStore'
import type { FollowKey } from '../lib/followBaseline'
import type { Headline } from '../lib/followHeadline'
import { readPersonalFundingBoard, type PersonalFundingBoard } from '../lib/personalFundingBoard'

const PERSONAL_KEY: FollowKey = { kind: 'board', id: 'personal' }

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

const ARRIVAL_COPY = 'You arrived on a cause board. Signing records what you hold. Following is a separate choice about what shows up here.'

interface YouLink { to: string; label: string }

/** "You" strip: compact links to the user's own activity (replaces "Your activity"). */
function buildYouLinks(donation: DonationSummary, ownProjectCount: number): YouLink[] {
  const links: YouLink[] = []
  if (!donation.loading && (donation.activeNoteCount > 0 || donation.activePledgeCount > 0)) {
    links.push({
      to: '/donate',
      label: [
        donation.monthlyPledgedLabel,
        donation.activeNoteCount ? countLabel(donation.activeNoteCount, 'active fund') : '',
        donation.activePledgeCount ? countLabel(donation.activePledgeCount, 'pledge') : '',
      ].filter(Boolean).join(' · '),
    })
  }
  if (ownProjectCount > 0) {
    links.push({ to: '/work', label: countLabel(ownProjectCount, 'project you run', 'projects you run') })
  }
  return links
}

export function HomePage() {
  const { isConnected, address } = useAccount()
  const { projects, loading: projectsLoading } = useUserProjects()
  const { causes, loading: causesLoading } = useUserCauses()
  const donation = useDonationSummary()
  const { trustedAlignmentAttesters, alignmentTrustUnavailable, showInitialTrustLoad, trustError } = useAlignmentTrust()
  const [board, setBoard] = useState<PersonalFundingBoard | null>(() => readPersonalFundingBoard(address))

  useEffect(() => {
    const refresh = () => setBoard(readPersonalFundingBoard(address))
    refresh()
    window.addEventListener('causestarter:personal-funding-board', refresh)
    return () => window.removeEventListener('causestarter:personal-funding-board', refresh)
  }, [address])

  const [headlines, setHeadlines] = useState<Record<string, Headline>>({})
  const reportHeadline = useCallback<ReportHeadline>((cardId, headline) => {
    setHeadlines((current) => {
      const prev = current[cardId]
      if (prev && prev.salience === headline.salience && prev.quiet === headline.quiet) return current
      return { ...current, [cardId]: headline }
    })
  }, [])

  const boardCids = board?.statementCids ?? []
  const personalKey = followCardId(PERSONAL_KEY)
  const followedCauses = useMemo(() => causes.flatMap((cause) => {
    if (!cause.founderAddress || !cause.slug) return []
    const cids = cause.planks.map((plank) => plank.cid).filter((cid): cid is string => Boolean(cid))
    if (cids.length === 0) return []
    const key: FollowKey = { kind: 'cause', id: `${cause.founderAddress}/${cause.slug}`.toLowerCase() }
    return [{ cause, key, cids }]
  }), [causes])
  const followedProjects = projects.filter((project) => project.relations.includes('bookmarked'))
  const ownProjects = projects.filter((project) => project.relations.includes('created'))
  const ownProjectAddresses = useMemo(
    () => new Set(projects.filter((p) => p.relations.includes('created')).map((p) => p.project.id.toLowerCase())),
    [projects],
  )
  const followCount = (boardCids.length > 0 ? 1 : 0) + followedCauses.length + followedProjects.length

  // Changed cards first by salience (stable by render order), quiet cards after.
  const orderFor = (cardId: string) => {
    const headline = headlines[cardId]
    if (!headline || headline.quiet) return 1_000_000
    return -headline.salience
  }

  const youLinks = buildYouLinks(donation, projectsLoading ? 0 : ownProjects.length)
  const youPending = donation.loading || projectsLoading
  const followsPending = (causesLoading || projectsLoading) && followCount === 0

  return (
    <Stack spacing={{ xs: 3, sm: 4 }} data-testid="home-landing">
      {!isConnected && (
        <Paper
          elevation={0}
          sx={{
            p: { xs: 2.5, sm: 3.5 },
            borderRadius: 4,
            border: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Typography variant="overline" sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main' }}>
            Commonality
          </Typography>
          <Typography variant="h3" component="h1" sx={{ mt: 0.5, fontWeight: 800, letterSpacing: '-0.03em', fontSize: { xs: '1.85rem', sm: '2.35rem' }, lineHeight: 1.15 }}>
            There are enough of us. We just couldn’t work together.
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ mt: 1.5, maxWidth: 640 }}>
            A cause board is a bulletin of crowdfundable projects: raise a specific
            amount by a date to do a specific piece of work. If the crowd doesn’t
            show, contributors get their money back.
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ mt: 1.25, maxWidth: 640 }}>
            {ARRIVAL_COPY}
          </Typography>
          <Button component={RouterLink} to="/docs" sx={{ mt: 2, px: 0, textTransform: 'none', fontWeight: 700 }}>
            Read the short version
          </Button>
        </Paper>
      )}

      {isConnected && address && (
        <>
          <Box>
            <Typography variant="h4" component="h1" sx={{ fontWeight: 850, letterSpacing: '-0.03em' }}>Following</Typography>
            <Typography color="text.secondary" sx={{ mt: 1, maxWidth: 680 }} data-testid="home-arrival-copy">
              {followCount === 0 ? ARRIVAL_COPY : 'What changed on the things you follow. Signing or contributing does not add a follow.'}
            </Typography>
          </Box>

          {(youLinks.length > 0 || youPending) && (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }} data-testid="home-you">
              <Typography component="span" sx={{ fontWeight: 800, alignSelf: 'center', mr: 0.5 }}>You</Typography>
              {youPending && <PendingValue label="Loading your activity" />}
              {youLinks.map((link) => (
                <Chip key={link.to} component={RouterLink} to={link.to} clickable variant="outlined" label={link.label} />
              ))}
            </Stack>
          )}

          {showInitialTrustLoad && followCount > 0 && (
            <TrustNetworkRefreshIndicator title="Refreshing your trust network before listing projects." />
          )}
          {(trustError || alignmentTrustUnavailable) && followCount > 0 && <AlignmentTrustGate error={trustError} />}

          {followsPending && (
            <Box data-testid="home-follows-pending">
              <PendingValue label="Loading what you follow" />
            </Box>
          )}

          {followCount > 0 && (
            <Stack spacing={1.5} data-testid="home-follows">
              {boardCids.length > 0 && (
                <Box sx={{ order: orderFor(personalKey) }}>
                  <StatementSetFollowCard
                    wallet={address}
                    followKey={PERSONAL_KEY}
                    title="Your personal board"
                    to="/dashboard"
                    statementCids={boardCids}
                    inclusionRules={board?.geographicWithin?.length ? { geographic: { within: board.geographicWithin } } : undefined}
                    trustedAlignmentAttesters={trustedAlignmentAttesters}
                    trustReady={!showInitialTrustLoad}
                    ownProjectAddresses={ownProjectAddresses}
                    onHeadline={reportHeadline}
                  />
                </Box>
              )}
              {followedCauses.map(({ cause, key, cids }) => (
                <Box key={cause.id} sx={{ order: orderFor(followCardId(key)) }}>
                  <StatementSetFollowCard
                    wallet={address}
                    followKey={key}
                    title={causeTitle(cause)}
                    to={causePath(cause)}
                    badge={cause.founderAddress?.toLowerCase() === address.toLowerCase() ? 'Organizer' : undefined}
                    statementCids={cids}
                    inclusionRules={cause.projectAreaWithin?.length ? { geographic: { within: cause.projectAreaWithin } } : undefined}
                    trustedAlignmentAttesters={trustedAlignmentAttesters}
                    trustReady={!showInitialTrustLoad}
                    ownProjectAddresses={ownProjectAddresses}
                    onHeadline={reportHeadline}
                  />
                </Box>
              ))}
              {followedProjects.map((project) => (
                <Box key={project.project.id} sx={{ order: orderFor(followCardId({ kind: 'project', id: project.project.id })) }}>
                  <ProjectFollowCard wallet={address} project={project} onHeadline={reportHeadline} />
                </Box>
              ))}
            </Stack>
          )}

          <Box data-testid="home-how-to-follow">
            <Typography variant="h6" component="h2" sx={{ fontWeight: 800 }}>How to follow</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 680 }}>
              Use the Follow button on a cause board or a project page, or pick statements for
              your <RouterLink to="/dashboard">personal board</RouterLink>. Followed things show up
              here with what changed since you last looked.
            </Typography>
            {followCount === 0 && (
              <Button component={RouterLink} to="/dashboard" variant="outlined" sx={{ mt: 1.5, textTransform: 'none' }} data-testid="home-follow-setup">
                Set up your personal board
              </Button>
            )}
          </Box>
        </>
      )}
    </Stack>
  )
}
