import { useCauseFromRoute } from '../hooks/useCauseFromRoute'
import { Alert, Box, Button, CircularProgress, Stack } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { CauseLeaderboard } from '@ui/fundingportals'
import {
  causePath,
  publishedPlanks,
} from '../lib/causeStore'

/** Commonality host for the shared fundingportals {@link CauseLeaderboard}, unioned across a cause's published statements. */
export function CauseBoardLeaderboardPage() {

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
      <Stack spacing={2}>
        <Alert severity="warning" sx={{ borderRadius: 2 }}>
          {loadError || 'Cause not found on this device.'}
        </Alert>
        <Button component={RouterLink} to="/causes" sx={{ textTransform: 'none' }}>
          Back to cause boards
        </Button>
      </Stack>
    )
  }

  const publishedCids = publishedPlanks(cause).map((plank) => plank.cid!).filter(Boolean)

  if (publishedCids.length === 0) {
    return (
      <Stack spacing={2}>
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          Publish a statement to see contributors across this cause board.
        </Alert>
        <Button component={RouterLink} to={causePath(cause)} sx={{ textTransform: 'none' }}>
          Back to cause board
        </Button>
      </Stack>
    )
  }

  return (
    <CauseLeaderboard
      statementCids={publishedCids}
      backLink={{ label: '← Back to cause board', to: causePath(cause) }}
    />
  )
}
