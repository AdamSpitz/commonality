import { useState, useEffect, useMemo, type ReactNode } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import { useAccount } from 'wagmi'
import {
  Box,
  Typography,
  Paper,
  CircularProgress,
  Alert,
  Stack,
  Button,
  Tooltip,
  IconButton,
  Chip,
} from '@mui/material'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import { getStatementWithContent } from '@commonality/sdk/conceptspace'
import type { IpfsCidV1 } from '@commonality/sdk/utils'
import { useMachinery } from '../../shared'
import {
  boardSnapshotCacheOptions,
  getDomainUrl,
  loadBoardMetricsSnapshot,
  saveBoardMetricsSnapshot,
  useTrustedSet,
  useTrustedAttesters,
  TrustNetworkRefreshIndicator,
} from '../../shared'
import { AlignedProjectsList } from './AlignedProjectsList'
import { OpenMoneyProjects } from './OpenMoneyProjects'
import { SuccessfulProjectsList } from './SuccessfulProjectsList'
import { AttestAlignmentForm } from './AttestAlignmentForm'
import type { ProjectLinkMode } from './AlignedProjectCard'
import { useKeepPaintedWhileRefreshing } from '../hooks/useKeepPaintedWhileRefreshing'
import { resolveStatementCids } from './statementCids'
import {
  formatPlacePath,
  type BoardInclusionRules,
} from './geographicInclusion'

/** In-app router link or external href for cause-board chrome. */
export type CauseBoardNavLink =
  | { label: string; to: string; variant?: 'text' | 'outlined' | 'contained' }
  | { label: string; href: string; variant?: 'text' | 'outlined' | 'contained' }

export interface CauseBoardProps {
  statementCid?: string
  /** Union several statements (a cause's published planks). Deduped by project. */
  statementCids?: string[]
  /** Prefer this title over the statement document title (e.g. local cause name). */
  preferredTitle?: string
  /** Prefer this summary over the statement excerpt. */
  preferredSummary?: string
  /**
   * Drop standalone page chrome (statement title, default nav) and use
   * {@link surfaceTitle} as the section heading — for inlining on a cause
   * or statement page.
   */
  embedded?: boolean
  /** Section heading when {@link embedded} is true. */
  surfaceTitle?: string
  /**
   * Header navigation. When omitted, uses Aligning defaults
   * (back to Tally statement + leaderboard under `/portal/...`).
   */
  navLinks?: CauseBoardNavLink[]
  /** Tooltip beside the section heading. */
  projectsHelp?: ReactNode
  /**
   * Where aligned/successful project detail links resolve.
   * Commonality hosts project detail locally; Aligning deep-links to LazyGiving.
   */
  projectLinks?: ProjectLinkMode
  /**
   * When set, alignment queries use this attester set instead of the viewer's
   * personal trust graph. Commonality passes personal-or-starter so the list
   * matches plank counts and the starter-network notice.
   */
  trustedAlignmentAttesters?: Iterable<string>
  /**
   * Home teaser: cap the aligned list and use compact cards.
   * Full board lives at {@link preview.fullPageTo}.
   */
  preview?: { limit: number; fullPageTo: string; open?: 'funding' | 'reimbursement' }
  /** Home More link: `?focus=funding|reimbursement`. */
  openFilter?: 'all' | 'funding' | 'reimbursement'
  /** Factual filters published by the host cause board. */
  inclusionRules?: BoardInclusionRules
}

function defaultNavLinks(statementCid: string | undefined): CauseBoardNavLink[] {
  if (!statementCid) return []
  return [
    {
      label: '← Back to Statement on Tally',
      href: getDomainUrl('tally', `/statement/${statementCid}`, {
        fallbackHref: `/statement/${statementCid}`,
      }),
    },
    {
      label: 'View Leaderboard',
      to: `/portal/${statementCid}/leaderboard`,
      variant: 'outlined',
    },
  ]
}

function NavLinkButton({ link }: { link: CauseBoardNavLink }) {
  const variant = link.variant ?? 'text'
  if ('href' in link) {
    return (
      <Button component="a" href={link.href} size="small" variant={variant}>
        {link.label}
      </Button>
    )
  }
  return (
    <Button component={RouterLink} to={link.to} size="small" variant={variant}>
      {link.label}
    </Button>
  )
}

/**
 * Shared fundable-projects board: open funding and reimbursement, with closed
 * projects collapsed. Aligning and Commonality both render this.
 */
export function CauseBoard({
  statementCid,
  statementCids,
  preferredTitle,
  preferredSummary,
  embedded = false,
  surfaceTitle = 'Fundable Projects',
  navLinks,
  projectsHelp,
  projectLinks = 'lazyGiving',
  trustedAlignmentAttesters,
  preview,
  inclusionRules,
  openFilter = 'all',
}: CauseBoardProps) {
  const cids = useMemo(
    () => resolveStatementCids(statementCid, statementCids),
    [statementCid, statementCids],
  )
  const cidsKey = cids.join('\0')
  const primaryCid = cids[0]
  const machinery = useMachinery()
  const { address } = useAccount()
  const trustedImplicationAttesters = useTrustedAttesters()
  const activeTrustedImplicationAttesters =
    trustedImplicationAttesters.length > 0 ? trustedImplicationAttesters : undefined
  const { trustedSet, isLoading: trustedSetLoading } = useTrustedSet(address)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [summary, setSummary] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const keepPainted = useKeepPaintedWhileRefreshing()

  useEffect(() => {
    const loadCids = cidsKey ? cidsKey.split('\0') : []
    let cancelled = false
    const snapshotOptions = boardSnapshotCacheOptions(machinery, {
      kind: 'board-metrics',
      statementCids: loadCids,
      implicationTrustKey: '',
      alignmentTrustKey: '',
      contentTrustKey: '',
    })

    async function load() {
      if (preview || embedded) {
        setLoading(false)
        setError(null)
        return
      }
      if (loadCids.length === 0) {
        setLoading(false)
        setError('No statement specified.')
        return
      }
      const cached = snapshotOptions ? await loadBoardMetricsSnapshot(snapshotOptions) : null
      if (cancelled) return
      if (cached?.title) {
        setTitle(cached.title)
        setSummary(cached.summary)
        keepPainted.markResolved()
        setLoading(false)
        setRefreshing(true)
      } else {
        keepPainted.beginLoad(setLoading)
        setRefreshing(false)
      }
      setError(null)
      try {
        const cid = loadCids[0]!
        const stmtResult = await getStatementWithContent(machinery, cid as IpfsCidV1)
        if (cancelled || !stmtResult) return
        const nextTitle = stmtResult.statement.title
          ?? (stmtResult.content?.content
            ? stmtResult.content.content.split('\n')[0].replace(/^#+\s*/, '').trim()
            : null)
          ?? `Statement ${cid.slice(0, 12)}...`
        const nextSummary = stmtResult.statement.excerpt ?? null
        setTitle(nextTitle)
        setSummary(nextSummary)
        if (snapshotOptions) await saveBoardMetricsSnapshot(snapshotOptions, {
          title: nextTitle,
          summary: nextSummary,
          totalRaised: [],
          remainingToThreshold: [],
          totalUnreimbursed: [],
          monthlyPledged: '0',
          projectCount: 0,
        })
      } catch (err) {
        if (!cancelled) {
          console.error('Error loading cause board:', err)
          if (!cached?.title) {
            setError(err instanceof Error ? err.message : 'Failed to load fundable-projects board')
          }
        }
      } finally {
        if (!cancelled) {
          keepPainted.markResolved()
          setLoading(false)
          setRefreshing(false)
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [machinery, cidsKey, embedded, preview])

  if (preview) {
    const listProps = {
      statementCid: primaryCid ?? '',
      statementCids: cids,
      trustedImplicationAttesters: activeTrustedImplicationAttesters,
      projectLinks,
      inclusionRules,
    }
    return (
      <Box id="fundable-projects" data-testid="fundable-projects" data-open={preview.open ?? 'funding'}>
        {preview.open === 'reimbursement' ? (
          <SuccessfulProjectsList
            {...listProps}
            reimbursement="outstanding"
            hideHeading
            compactCards
            limit={preview.limit}
          />
        ) : (
          <AlignedProjectsList
            {...listProps}
            trustedAlignmentAttesters={trustedAlignmentAttesters}
            statusFilterLock="active"
            embedded
            compact
            limit={preview.limit}
            fullPageTo={preview.fullPageTo}
            needLabel="Needs funding"
          />
        )}
      </Box>
    )
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (error) {
    return <Alert severity="error">{error}</Alert>
  }

  const displayTitle = preferredTitle?.trim() || title
  const displaySummary = preferredSummary?.trim() || summary
  const links = navLinks ?? (embedded ? [] : defaultNavLinks(primaryCid))
  const heading = (
    <Stack direction="row" alignItems="center" spacing={0.25}>
      {embedded ? (
        <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
          {surfaceTitle}
        </Typography>
      ) : (
        <Box>
          <Typography
            variant="overline"
            sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main', display: 'block', lineHeight: 1.2 }}
          >
            Statement
          </Typography>
          {displayTitle && (
            <Typography variant="subtitle1" component="h1" sx={{ fontWeight: 600 }}>
              {displayTitle}
            </Typography>
          )}
          {displaySummary && (
            <Typography variant="body2" color="text.secondary">
              {displaySummary}
            </Typography>
          )}
        </Box>
      )}
      {projectsHelp && (
        <Tooltip title={projectsHelp} slotProps={{ tooltip: { sx: { maxWidth: 360 } } }}>
          <IconButton
            size="small"
            aria-label="About projects on this board"
            data-testid="projects-help"
            sx={{ p: 0.25, color: 'text.secondary' }}
          >
            <InfoOutlinedIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  )

  return (
    <Box id="fundable-projects" data-testid="fundable-projects">
      <Paper sx={{ mb: 3, overflow: 'hidden', position: 'relative' }}>
        <Box sx={{ px: 2, pt: 1.5, pb: 1.25 }}>
          {links.length > 0 && (
            <Stack direction="row" spacing={1} sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
              {links.map((link) => (
                <NavLinkButton key={link.label} link={link} />
              ))}
            </Stack>
          )}
          {heading}
          {inclusionRules?.geographic && (
            <Chip
              size="small"
              variant="outlined"
              sx={{ mt: 1.5 }}
              data-testid="geographic-board-rule"
              label={`Scoped to ${formatPlacePath(inclusionRules.geographic.within)}`}
              title="Projects declaring a relevant area within this place, plus projects marked Worldwide. Relevant areas are approximate and not verified addresses."
            />
          )}
        </Box>

        {(refreshing || (address && trustedSetLoading && trustedAlignmentAttesters === undefined)) && (
          <TrustNetworkRefreshIndicator
            title={
              address && trustedSetLoading && trustedAlignmentAttesters === undefined
                ? (
                  trustedSet
                    ? `Refreshing your trust network. This fundable-projects board is currently filtered using ${trustedSet.size} account${trustedSet.size !== 1 ? 's' : ''} in your network. Results may still change as more are discovered.`
                    : 'Refreshing your trust network. Until any trusted accounts are found, this fundable-projects board still shows all project vouches.'
                )
                : 'Updating this fundable-projects board from the latest events.'
            }
          />
        )}

        <Box sx={{ p: 2 }}>
          <OpenMoneyProjects
            statementCid={primaryCid ?? ''}
            statementCids={cids}
            trustedImplicationAttesters={activeTrustedImplicationAttesters}
            trustedAlignmentAttesters={trustedAlignmentAttesters}
            projectLinks={projectLinks}
            inclusionRules={inclusionRules}
            initialFilter={openFilter}
          />
          {primaryCid && (
            <Box sx={{ mt: 1.5 }}>
              <NavLinkButton
                link={projectLinks === 'local'
                  ? {
                    label: 'Start a project',
                    to: `/projects/new?statement=${encodeURIComponent(primaryCid)}`,
                  }
                  : {
                    label: 'Start a project',
                    href: getDomainUrl('lazyGiving', `/projects/new?statement=${encodeURIComponent(primaryCid)}`, {
                      fallbackHref: `/projects/new?statement=${encodeURIComponent(primaryCid)}`,
                    }),
                  }}
              />
            </Box>
          )}
        </Box>
      </Paper>

      {cids.length === 1 && primaryCid && <AttestAlignmentForm statementCid={primaryCid} />}
    </Box>
  )
}
