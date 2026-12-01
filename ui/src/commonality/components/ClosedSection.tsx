import type { ReactNode } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, Stack, Typography } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'

export function ClosedSection({
  title,
  summary,
  children,
  defaultExpanded = false,
  testId,
}: {
  title: string
  summary?: ReactNode
  children: ReactNode
  defaultExpanded?: boolean
  testId?: string
}) {
  return (
    <Accordion
      defaultExpanded={defaultExpanded}
      disableGutters
      elevation={0}
      slotProps={{ transition: { unmountOnExit: true } }}
      data-testid={testId}
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: '12px !important',
        '&:before': { display: 'none' },
        overflow: 'hidden',
      }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" spacing={1} alignItems="baseline" sx={{ minWidth: 0, pr: 1 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{title}</Typography>
          {summary && (
            <Typography variant="body2" color="text.secondary" noWrap>{summary}</Typography>
          )}
        </Stack>
      </AccordionSummary>
      <AccordionDetails>{children}</AccordionDetails>
    </Accordion>
  )
}
