import { useCallback, useEffect, useState } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, Box, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { AlignedProjectsList } from './AlignedProjectsList'
import { SuccessfulProjectsTab } from './SuccessfulProjectsTab'
import type { ProjectLinkMode } from './AlignedProjectCard'
import type { BoardInclusionRules } from './geographicInclusion'

type OpenFilter = 'all' | 'funding' | 'reimbursement'

function countLabel(label: string, count: number | null): string {
  return count == null ? label : `${label} (${count})`
}

/**
 * Cause-board money list: open projects that still need funding or
 * reimbursement, with closed projects behind one collapsed row.
 */
export function OpenMoneyProjects({
  statementCid,
  statementCids,
  trustedImplicationAttesters,
  trustedAlignmentAttesters,
  projectLinks,
  inclusionRules,
  initialFilter = 'all',
}: {
  statementCid: string
  statementCids?: string[]
  trustedImplicationAttesters?: Iterable<string>
  trustedAlignmentAttesters?: Iterable<string>
  projectLinks?: ProjectLinkMode
  inclusionRules?: BoardInclusionRules
  /** Cause-board `?focus=` so a home More link opens the matching list. */
  initialFilter?: OpenFilter
}) {
  const [filter, setFilter] = useState<OpenFilter>(initialFilter)
  useEffect(() => { setFilter(initialFilter) }, [initialFilter])
  const [fundingCount, setFundingCount] = useState<number | null>(null)
  const [reimbursementCount, setReimbursementCount] = useState<number | null>(null)
  const onFundingCount = useCallback((count: number) => setFundingCount(count), [])
  const onReimbursementCount = useCallback((count: number) => setReimbursementCount(count), [])
  const showFunding = filter === 'all' || filter === 'funding'
  const showReimbursement = filter === 'all' || filter === 'reimbursement'
  const bothOpenEmpty = filter === 'all' && fundingCount === 0 && reimbursementCount === 0

  return (
    <Stack spacing={1.5} data-testid="open-money-projects">
      <ToggleButtonGroup
        value={filter}
        exclusive
        size="small"
        onChange={(_, value: OpenFilter | null) => {
          if (value) setFilter(value)
        }}
        aria-label="Open projects"
        data-testid="open-money-filter"
        sx={{ flexWrap: 'wrap', '& .MuiToggleButton-root': { textTransform: 'none', px: 1.25 } }}
      >
        <ToggleButton value="all">All open</ToggleButton>
        <ToggleButton value="funding">{countLabel('Needs funding', fundingCount)}</ToggleButton>
        <ToggleButton value="reimbursement">{countLabel('Needs reimbursement', reimbursementCount)}</ToggleButton>
      </ToggleButtonGroup>

      {bothOpenEmpty && (
        <Typography variant="body2" color="text.secondary">
          No projects need funding or reimbursement right now.
        </Typography>
      )}

      <Box sx={{ display: showFunding ? 'block' : 'none' }}>
        <AlignedProjectsList
          statementCid={statementCid}
          statementCids={statementCids}
          trustedImplicationAttesters={trustedImplicationAttesters}
          trustedAlignmentAttesters={trustedAlignmentAttesters}
          projectLinks={projectLinks}
          statusFilterLock="active"
          embedded
          inclusionRules={inclusionRules}
          needLabel="Needs funding"
          suppressEmpty={filter === 'all'}
          onCount={onFundingCount}
        />
      </Box>
      <Box sx={{ display: showReimbursement ? 'block' : 'none' }}>
        <SuccessfulProjectsTab
          statementCid={statementCid}
          statementCids={statementCids}
          trustedImplicationAttesters={trustedImplicationAttesters}
          projectLinks={projectLinks}
          reimbursement="outstanding"
          inclusionRules={inclusionRules}
          needLabel="Needs reimbursement"
          hideHeading
          suppressEmpty={filter === 'all'}
          compactCards
          onCount={onReimbursementCount}
        />
      </Box>

      <Accordion
        disableGutters
        elevation={0}
        slotProps={{ transition: { unmountOnExit: true } }}
        data-testid="closed-projects"
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: '12px !important',
          '&:before': { display: 'none' },
          overflow: 'hidden',
        }}
      >
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Closed</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={2}>
            <Box>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Failed</Typography>
              <AlignedProjectsList
                statementCid={statementCid}
                statementCids={statementCids}
                trustedImplicationAttesters={trustedImplicationAttesters}
                trustedAlignmentAttesters={trustedAlignmentAttesters}
                projectLinks={projectLinks}
                statusFilterLock="refunding"
                embedded
                inclusionRules={inclusionRules}
                needLabel="Failed"
              />
            </Box>
            <Box>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Fully reimbursed</Typography>
              <SuccessfulProjectsTab
                statementCid={statementCid}
                statementCids={statementCids}
                trustedImplicationAttesters={trustedImplicationAttesters}
                projectLinks={projectLinks}
                reimbursement="reimbursed"
                inclusionRules={inclusionRules}
                needLabel="Fully reimbursed"
                hideHeading
                compactCards
              />
            </Box>
          </Stack>
        </AccordionDetails>
      </Accordion>
    </Stack>
  )
}
