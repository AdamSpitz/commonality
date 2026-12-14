import { useCauseFromRoute } from '../hooks/useCauseFromRoute'
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material'
import { Link as RouterLink, useSearchParams } from 'react-router-dom'
import { SKILL_PLEDGE_KIND, SKILL_REQUEST_KIND } from '@commonality/sdk/volunteer-discovery'
import { VolunteerDiscoverySection } from '@ui/fundingportals'
import { useAlignmentTrust } from '../hooks/useAlignmentTrust'
import {
  causePath,
  publishedPlanks,
} from '../lib/causeStore'

export function CauseSkillsPage() {
  const [searchParams] = useSearchParams()
  const { trustedAlignmentAttesters } = useAlignmentTrust()
  const { cause, loading: loadingCause, error: loadError } = useCauseFromRoute()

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
