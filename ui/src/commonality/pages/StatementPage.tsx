import { useState } from 'react'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Link,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material'
import { Navigate, Link as RouterLink, useParams, useSearchParams } from 'react-router-dom'
import { getStatementWithContent } from '@commonality/sdk/conceptspace'
import type { IpfsCidV1 } from '@commonality/sdk/utils'
import { useTrustedAttesters } from '@ui/shared'
import { StatementRenderer } from '@ui/conceptspace'
import { BridgeContributions } from '../components/BridgeContributions'
import { useAlignmentTrust } from '../hooks/useAlignmentTrust'
import { SupportButton } from '../components/SupportButton'
import { WatchProjectsButton } from '../components/WatchProjectsButton'
import { useViewCounts } from '../hooks/useViewCounts'
import { useStatementContent } from '../hooks/useStatementContent'
import { statementFundingPath } from '../lib/statementPaths'
import { StatementImagesSection, useMachinery } from '../../shared'

/** Old `?mode=fund` / `?section=fundable-projects` links now live on the funding page. */
function isLegacyFundingLink(searchParams: URLSearchParams): boolean {
  return searchParams.get('mode') === 'fund' || searchParams.get('section') === 'fundable-projects'
}

/**
 * The statement itself: text, Sign, images, and bridges. The funding side
 * (projects, pledges, volunteers, content) is on {@link StatementFundingPage}.
 */
export function StatementPage() {
  const { statementCid } = useParams<{ statementCid: string }>()
  const [searchParams] = useSearchParams()
  if (statementCid && isLegacyFundingLink(searchParams)) {
    return <Navigate to={statementFundingPath(statementCid)} replace />
  }
  return <StatementPageBody statementCid={statementCid} />
}

export function CopyCidLink({ statementCid, onCopied }: { statementCid: string; onCopied: () => void }) {
  return (
    <Link
      component="button"
      type="button"
      variant="caption"
      underline="hover"
      data-testid="statement-cid"
      sx={{
        display: 'inline',
        verticalAlign: 'baseline',
        p: 0,
        border: 0,
        background: 'none',
        font: 'inherit',
        lineHeight: 'inherit',
        color: 'inherit',
      }}
      onClick={() => {
        void navigator.clipboard.writeText(statementCid).then(onCopied)
      }}
    >
      Copy CID
    </Link>
  )
}

function StatementPageBody({ statementCid }: { statementCid: string | undefined }) {
  const machinery = useMachinery()
  const trustedImplicationAttesters = useTrustedAttesters()
  const { trustedAlignmentAttesters } = useAlignmentTrust()
  const activeTrustedImplicationAttesters = trustedImplicationAttesters.length > 0
    ? trustedImplicationAttesters
    : undefined
  const statementCids = statementCid ? [statementCid] : []
  const {
    perPlank,
    loading: countsLoading,
    refresh: refreshCounts,
  } = useViewCounts(
    statementCids,
    statementCids,
    activeTrustedImplicationAttesters,
    Boolean(statementCid),
  )
  const {
    statement,
    setStatement,
    content,
    setContent,
    referencedDocuments,
    loading,
    error,
  } = useStatementContent(statementCid)
  const [cidCopiedOpen, setCidCopiedOpen] = useState(false)

  if (loading && !statement) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (error || !statement || !statementCid) {
    return (
      <Stack spacing={2}>
        <Alert severity="error" sx={{ borderRadius: 2 }}>{error ?? 'Statement not found'}</Alert>
        {statementCid && (
          <CopyCidLink statementCid={statementCid} onCopied={() => setCidCopiedOpen(true)} />
        )}
        <Button component={RouterLink} to="/" sx={{ textTransform: 'none' }}>
          Back to home
        </Button>
        <Snackbar
          open={cidCopiedOpen}
          autoHideDuration={2500}
          onClose={() => setCidCopiedOpen(false)}
          message="CID copied"
        />
      </Stack>
    )
  }

  const support = perPlank.get(statementCid)
  const supportCaption = support
    ? `${support.total.toLocaleString()} · ${support.direct} direct · ${support.indirect} indirect`
    : countsLoading
      ? 'Counting signers…'
      : 'Signers unavailable'
  const createdLabel = statement.createdAt
    ? ` · ${new Date(statement.createdAt).toLocaleDateString()}`
    : ''

  return (
    <Stack spacing={2.5}>
      <Box>
        <Typography
          variant="overline"
          sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main', display: 'block' }}
        >
          Statement
        </Typography>
        <StatementRenderer
          statementCid={statementCid}
          content={content}
          referencedDocuments={referencedDocuments}
        />
        <Paper
          variant="outlined"
          sx={{ p: 1.25, borderRadius: 2 }}
          data-testid="statement-header"
        >
          <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
            <SupportButton
              statementCid={statementCid as IpfsCidV1}
              subject="statement"
              label="Sign"
              compact
              onSupported={(info) => {
                if (!info.indexed) {
                  // Optimistic: tick the visible count before the indexer round-trip.
                  // Do not reload yet — a lagging read would flicker 1 → 0 → 1.
                  setStatement((prev) => {
                    if (!prev) return prev
                    const delta = info.action === 'support' ? 1 : -1
                    return {
                      ...prev,
                      believerCount: Math.max(0, (prev.believerCount ?? 0) + delta),
                    }
                  })
                  return
                }
                refreshCounts()
                // Confirmed: reload content, but never paint a regressive believerCount.
                void (async () => {
                  try {
                    const result = await getStatementWithContent(machinery, statementCid as IpfsCidV1)
                    if (!result) return
                    setStatement((prev) => {
                      const incoming = result.statement.believerCount ?? 0
                      if (!prev) return result.statement
                      if (info.action === 'support' && incoming < prev.believerCount) {
                        return { ...result.statement, believerCount: prev.believerCount }
                      }
                      if (info.action === 'retract' && incoming > prev.believerCount) {
                        return { ...result.statement, believerCount: prev.believerCount }
                      }
                      return result.statement
                    })
                    setContent(result.content)
                  } catch {
                    // Keep optimistic count; user can refresh.
                  }
                })()
              }}
            />
            <Typography variant="caption" color="text.secondary">
              {supportCaption}{createdLabel}
              {' · '}
              <CopyCidLink statementCid={statementCid} onCopied={() => setCidCopiedOpen(true)} />
            </Typography>
          </Stack>
        </Paper>
        <StatementImagesSection
          statementCid={statementCid}
          pixels="never"
          sentence={content?.content}
          allowAdopt
        />
      </Box>

      <Typography variant="h6" component="h2">Funding</Typography>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Button
          component={RouterLink}
          to={statementFundingPath(statementCid)}
          variant="text"
          sx={{ textTransform: 'none' }}
          data-testid="statement-funding-link"
        >
          Fundable projects aligned with this statement →
        </Button>
        <WatchProjectsButton statementCids={[statementCid]} />
      </Stack>

      <BridgeContributions
        statementCids={[statementCid]}
        trustedImplicationAttesters={activeTrustedImplicationAttesters}
        trustedAlignmentAttesters={trustedAlignmentAttesters}
      />

      <Snackbar
        open={cidCopiedOpen}
        autoHideDuration={2500}
        onClose={() => setCidCopiedOpen(false)}
        message="CID copied"
      />
    </Stack>
  )
}
