import { useEffect, useState } from 'react'
import { Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { useAccount } from 'wagmi'
import { CauseBoard } from '@ui/fundingportals'
import { TrustNetworkRefreshIndicator } from '@ui/shared'
import { AlignmentTrustGate } from '../components/AlignmentTrustGate'
import { useAlignmentTrust } from '../hooks/useAlignmentTrust'
import { useDonationSummary } from '../hooks/useDonationSummary'
import { useUserCauses } from '../hooks/useUserCauses'
import { useUserProjects } from '../hooks/useUserProjects'
import { useUserStatements } from '../hooks/useUserStatements'
import { causePath, causeTitle } from '../lib/causeStore'
import { readPersonalFundingBoard, type PersonalFundingBoard } from '../lib/personalFundingBoard'

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

const ARRIVAL_COPY = 'You arrived on a cause board. Signing records what you hold. Watching is a separate choice about what shows up here.'

function ActivityRow({ to, label, detail }: { to: string; label: string; detail: string }) {
  return (
    <Button component={RouterLink} to={to} sx={{ justifyContent: 'space-between', textTransform: 'none', px: 0 }}>
      <Typography component="span" sx={{ fontWeight: 750 }}>{label}</Typography>
      <Typography component="span" color="text.secondary">{detail}</Typography>
    </Button>
  )
}

export function HomePage() {
  const { isConnected, address } = useAccount()
  const { statements, loading: statementsLoading } = useUserStatements()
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

  const statementCids = board?.statementCids ?? []
  const created = projects.filter((project) => project.relations.includes('created')).length
  const contributed = projects.filter((project) => project.relations.includes('contributed')).length
  const savedCauses = causes.filter((cause) =>
    cause.founderAddress
    && cause.slug
    && cause.founderAddress.toLowerCase() !== address?.toLowerCase(),
  )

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

      {isConnected && (
        <>
          <Box>
            <Typography variant="h4" component="h1" sx={{ fontWeight: 850, letterSpacing: '-0.03em' }}>Watching</Typography>
            <Typography color="text.secondary" sx={{ mt: 1, maxWidth: 680 }} data-testid="home-arrival-copy">
              {statementCids.length === 0 ? ARRIVAL_COPY : 'Projects on the statements you chose to watch. Signing does not add them.'}
            </Typography>
          </Box>

          {statementCids.length === 0 ? (
            <Button component={RouterLink} to="/dashboard" variant="outlined" sx={{ alignSelf: 'flex-start', textTransform: 'none' }} data-testid="home-watch-setup">
              Choose statements to watch
            </Button>
          ) : (
            <Stack spacing={1} data-testid="home-watching">
              {showInitialTrustLoad && (
                <TrustNetworkRefreshIndicator title="Refreshing your trust network before listing projects." />
              )}
              {(trustError || alignmentTrustUnavailable) && <AlignmentTrustGate error={trustError} />}
              <CauseBoard
                statementCids={statementCids}
                trustedAlignmentAttesters={trustedAlignmentAttesters}
                inclusionRules={board?.geographicWithin?.length ? { geographic: { within: board.geographicWithin } } : undefined}
                embedded
                surfaceTitle="Fundable projects"
                projectLinks="local"
                preview={{ limit: 3, fullPageTo: '/dashboard' }}
              />
              <Button component={RouterLink} to="/dashboard" sx={{ alignSelf: 'flex-start', px: 0, textTransform: 'none' }}>
                Edit what you watch
              </Button>
            </Stack>
          )}

          <Box data-testid="home-activity">
            <Typography variant="h5" component="h2" sx={{ fontWeight: 800 }}>Your activity</Typography>
            <Stack spacing={0.25} sx={{ mt: 1 }}>
              <ActivityRow
                to="/statements"
                label="Signed statements"
                detail={statementsLoading ? '…' : countLabel(statements.length, 'statement')}
              />
              <ActivityRow
                to="/donate"
                label="Notes and pledges"
                detail={donation.loading ? '…' : [
                  donation.monthlyPledgedLabel,
                  countLabel(donation.activeNoteCount, 'active fund'),
                  countLabel(donation.activePledgeCount, 'pledge'),
                ].filter(Boolean).join(' · ')}
              />
              <ActivityRow
                to="/work"
                label="Projects"
                detail={projectsLoading ? '…' : `${countLabel(created, 'created')} · ${countLabel(contributed, 'contribution')}`}
              />
              <ActivityRow to="/work/requests" label="Work offers and requests" detail="Open" />
            </Stack>
          </Box>

          <Box data-testid="home-saved-causes">
            <Typography variant="h5" component="h2" sx={{ fontWeight: 800 }}>Saved cause boards</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              Pages you kept. Not your project list.
            </Typography>
            {causesLoading && <CircularProgress size={18} sx={{ mt: 1 }} />}
            {!causesLoading && savedCauses.length === 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>None saved yet.</Typography>
            )}
            <Stack spacing={0.25} sx={{ mt: 1 }}>
              {savedCauses.slice(0, 5).map((cause) => (
                <Button key={cause.id} component={RouterLink} to={causePath(cause)} sx={{ justifyContent: 'flex-start', textTransform: 'none', px: 0 }}>
                  {causeTitle(cause)}
                </Button>
              ))}
            </Stack>
          </Box>
        </>
      )}
    </Stack>
  )
}
