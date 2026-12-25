import { Box, Button, Link, Paper, Stack, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { InfoChip } from '@ui/shared'
import { causeMediatorPath, type CauseDraft } from '../lib/causeStore'

interface CauseBridgesSectionProps {
  cause: CauseDraft
  variant?: 'organizer' | 'visitor'
  hideHeading?: boolean
}

export function CauseBridgesSection({ cause, variant = 'organizer', hideHeading = false }: CauseBridgesSectionProps) {
  const organizer = variant === 'organizer'

  return (
    <Paper
      elevation={0}
      sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}
      data-testid="cause-bridges-section"
    >
      {!hideHeading && <Typography variant="h6" sx={{ fontWeight: 700 }}>Bridges</Typography>}
      <Typography variant="body2" color="text.secondary" sx={{ mt: hideHeading ? 0 : 0.5, mb: 2 }}>
        A bridge is one topic, sealed to exact statements. A bridge set is the grid.
        Neither one edits this cause board.
      </Typography>

      {organizer && cause.mediator && (
        <Paper
          elevation={0}
          component={RouterLink}
          to={causeMediatorPath(cause)}
          data-testid="cause-mediator-row"
          sx={{
            display: 'block',
            p: 1.75,
            mb: 1.5,
            borderRadius: 2,
            border: '1px solid',
            borderColor: 'divider',
            textDecoration: 'none',
            color: 'inherit',
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>{cause.mediator.name}</Typography>
            <InfoChip size="small" label="Mediator service" title="A bridge-creator instance you operate." />
          </Stack>
          <Typography variant="body2" color="text.secondary" noWrap>{cause.mediator.description}</Typography>
        </Paper>
      )}

      {!cause.mediator && (
        <Typography variant="body2" color="text.secondary" data-testid="cause-bridges-empty">
          No bridge set is stored on this cause. Write one under your own key, then share the link.
        </Typography>
      )}

      <Box sx={{ mt: 2 }}>
        <Button
          component={RouterLink}
          to="/bridges/new"
          variant="outlined"
          data-testid="cause-create-bridge"
          sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 999 }}
        >
          Start a bridge set
        </Button>
      </Box>

      {organizer && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
          Advanced:{' '}
          <Link component={RouterLink} to={causeMediatorPath(cause)} data-testid="cause-attach-mediator" underline="hover">
            {cause.mediator ? 'edit the attached mediator service' : 'attach a standalone mediator service'}
          </Link>
        </Typography>
      )}
    </Paper>
  )
}
