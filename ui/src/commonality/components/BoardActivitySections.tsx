import { useEffect } from 'react'
import { Box, Button, Paper, Stack, Typography } from '@mui/material'
import { Link as RouterLink, useSearchParams } from 'react-router-dom'
import { SKILL_PLEDGE_KIND, SKILL_REQUEST_KIND } from '@commonality/sdk/volunteer-discovery'
import { VolunteerDiscoverySection } from '@ui/fundingportals'
import { useProjectRequestSummary } from '../hooks/useProjectRequestSummary'
import { boardFocusId } from '../lib/boardFocus'

/** Project requests and skills on a cause or personal board. `?focus=` selects one. */
export function BoardActivitySections({
  statementCids,
  trustedAuthors,
}: {
  statementCids: string[]
  trustedAuthors?: ReadonlySet<string>
}) {
  const [params] = useSearchParams()
  const focus = params.get('focus')
  const skillKind = focus === 'skill-requests'
    ? SKILL_REQUEST_KIND
    : focus === 'skill-pledges'
      ? SKILL_PLEDGE_KIND
      : undefined
  const requests = useProjectRequestSummary(statementCids)

  useEffect(() => {
    const id = boardFocusId(focus)
    if (!id || id === 'fundable-projects' || id === 'pledged-money') return
    const timer = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ block: 'start' })
    }, 50)
    return () => window.clearTimeout(timer)
  }, [focus, requests])

  return (
    <Stack spacing={2.5}>
      <Paper
        id="project-requests"
        elevation={0}
        data-testid="cause-project-requests"
        sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3, border: '1px solid', borderColor: 'divider', scrollMarginTop: 80 }}
      >
        <Typography variant="h6" sx={{ fontWeight: 700 }}>Project requests</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1 }}>
          Outcomes someone wants, before a provider exists.
        </Typography>
        {!requests && <Typography variant="body2" color="text.secondary">Loading project requests…</Typography>}
        {requests && requests.items.length === 0 && (
          <Typography variant="body2" color="text.secondary">No project requests for these statements yet.</Typography>
        )}
        <Stack>
          {requests?.items.map((request) => (
            <Button
              key={`${request.actor}:${request.slug}`}
              component={RouterLink}
              to={`/project-requests/${request.actor}/${request.slug}`}
              sx={{ px: 0, justifyContent: 'flex-start', textTransform: 'none' }}
            >
              {request.outcome}
            </Button>
          ))}
        </Stack>
        <Button component={RouterLink} to="/project-requests/new" size="small" sx={{ textTransform: 'none', px: 0 }}>
          Publish a request
        </Button>
      </Paper>

      <Box
        id={skillKind === SKILL_REQUEST_KIND ? 'skill-requests' : 'skill-pledges'}
        data-testid="cause-skills-section"
        sx={{ scrollMarginTop: 80 }}
      >
        <VolunteerDiscoverySection
          statementCids={statementCids}
          trustedAuthors={trustedAuthors}
          viewKind={skillKind}
        />
      </Box>
    </Stack>
  )
}
