import { useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material'
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom'
import { useAccount } from 'wagmi'
import type { IpfsCidV1 } from '@commonality/sdk/utils'
import { StatementRenderer } from '@ui/conceptspace'
import { CauseBoard, VolunteerDiscoverySection } from '@ui/fundingportals'
import { ClosedSection } from '../components/ClosedSection'
import { ContentSubmissionForm, StatementSupportingContent } from '@ui/content-funding'
import { useAlignmentTrust } from '../hooks/useAlignmentTrust'
import { CauseFundingSummary } from '../components/CauseFundingSummary'
import { StarterNetworkFilterCopy } from '../components/StarterNetworkFilterNotice'
import { useUserStatements } from '../hooks/useUserStatements'
import { useStatementContent } from '../hooks/useStatementContent'
import { createCausePath } from '../lib/causeStore'
import {
  readPersonalFundingBoard,
  writePersonalFundingBoard,
} from '../lib/personalFundingBoard'
import { statementLeaderboardPath, statementPath } from '../lib/statementPaths'

/**
 * The funding side of a single statement: an ownerless, immutable view keyed
 * only by the statement CID. Unlike a cause board it has no owner, title,
 * mediators or bridges; "Start a related cause" is how you get an editable one.
 */
export function StatementFundingPage() {
  const { statementCid } = useParams<{ statementCid: string }>()
  const navigate = useNavigate()
  const { address } = useAccount()
  const { trustedAlignmentAttesters } = useAlignmentTrust()
  const { statement, content, referencedDocuments, loading, error } = useStatementContent(statementCid)
  const [addedToFundingBoardOpen, setAddedToFundingBoardOpen] = useState(false)
  const [isInFundingBoard, setIsInFundingBoard] = useState(false)
  const { statements: signedStatements } = useUserStatements()
  const signedCids = signedStatements.map((row) => row.cid)
  const signedCidKey = signedCids.join(',')

  useEffect(() => {
    const board = readPersonalFundingBoard(address)
    const cids = board?.statementCids ?? signedCidKey.split(',').filter(Boolean)
    setIsInFundingBoard(Boolean(statementCid && cids.includes(statementCid)))
  }, [address, statementCid, signedCidKey])

  const addToFundingBoard = () => {
    if (!address || !statementCid) return
    const current = readPersonalFundingBoard(address)
    const seed = current?.statementCids ?? signedCids
    if (seed.includes(statementCid) && current) {
      setIsInFundingBoard(true)
      return
    }
    writePersonalFundingBoard(address, {
      ...current,
      statementCids: [...new Set([...seed, statementCid])],
    })
    setIsInFundingBoard(true)
    setAddedToFundingBoardOpen(true)
  }

  // Soft revalidation must not unmount CauseBoard (project-list spinner flash).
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
        <Button component={RouterLink} to="/" sx={{ textTransform: 'none' }}>
          Back to home
        </Button>
      </Stack>
    )
  }

  return (
    <Stack spacing={2.5}>
      <Box>
        <Typography
          variant="overline"
          sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main', display: 'block' }}
        >
          Funding for this statement
        </Typography>
        <StatementRenderer
          statementCid={statementCid}
          content={content}
          referencedDocuments={referencedDocuments}
          statementPath={statementPath}
        />
        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
          <Button
            component={RouterLink}
            to={statementPath(statementCid)}
            size="small"
            sx={{ textTransform: 'none' }}
          >
            ← Statement &amp; signing
          </Button>
          {address ? (
            <Button
              size="small"
              variant="outlined"
              disabled={isInFundingBoard}
              onClick={addToFundingBoard}
              sx={{ textTransform: 'none' }}
            >
              {isInFundingBoard ? 'Included in my funding board' : 'Add to my funding board'}
            </Button>
          ) : (
            <Button size="small" component={RouterLink} to="/dashboard" sx={{ textTransform: 'none' }}>
              Add to my funding board
            </Button>
          )}
        </Stack>
      </Box>

      <CauseFundingSummary statementCids={[statementCid]} />

      <CauseBoard
        statementCid={statementCid}
        trustedAlignmentAttesters={trustedAlignmentAttesters}
        embedded
        surfaceTitle="Fundable Projects"
        projectLinks="local"
        projectsHelp={
          <Stack spacing={1}>
            <Typography variant="body2">
              Projects vouched as advancing this statement — not a cause as a whole.
              Do the work? Propose a project for this cause and attest alignment; you do
              not need a foundation intro. Alignment is about that project, not every
              activity of its beneficiary. Only want to judge? Fund proven work, or fund
              early and ask to be reimbursed at cost.
            </Typography>
            <StarterNetworkFilterCopy />
          </Stack>
        }
      />

      <ClosedSection testId="statement-skills-section" title="Work skills" summary="Offers and requests">
        <VolunteerDiscoverySection
          statementCids={[statementCid]}
          trustedAuthors={trustedAlignmentAttesters}
        />
      </ClosedSection>

      <StatementSupportingContent statementCid={statementCid as IpfsCidV1} />

      <ContentSubmissionForm statementCid={statementCid as IpfsCidV1} />

      <Paper elevation={0} sx={{ px: 2, py: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Leaderboard</Typography>
          <Button component={RouterLink} to={statementLeaderboardPath(statementCid)} size="small" sx={{ textTransform: 'none' }}>
            Show
          </Button>
        </Stack>
      </Paper>

      <Paper
        elevation={0}
        sx={{ p: 2, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}
      >
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          This page is a fixed view of one statement. Want a board you can name and
          shape? Start your own cause and reuse this statement — you keep its signers
          and projects.
        </Typography>
        <Button
          variant="outlined"
          sx={{ minHeight: 48, borderRadius: 999, textTransform: 'none', fontWeight: 600 }}
          onClick={() => navigate(createCausePath())}
        >
          Start a related cause
        </Button>
      </Paper>

      <Snackbar
        open={addedToFundingBoardOpen}
        autoHideDuration={3500}
        onClose={() => setAddedToFundingBoardOpen(false)}
        message="Added to your funding board. Signing remains unchanged."
      />
    </Stack>
  )
}
