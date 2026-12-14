/**
 * Home-page follow cards (specs/product/home-page.md).
 *
 * `FollowCard` is presentational: level lines always, a delta headline when
 * something measured changed. The data cards (`StatementSetFollowCard`,
 * `ProjectFollowCard`) load what is cheap, build the headline, and report
 * salience up so the page can order changed cards first.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Box, Button, ButtonBase, Chip, CircularProgress, Collapse, Paper, Stack, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { getProjectReimbursementState } from '@commonality/sdk/lazy-giving'
import { CauseBoard } from '@ui/fundingportals'
import { formatCurrencyAmount } from '../../shared/funding'
import { followCardSnapshotOptions, loadFollowCardSnapshot, saveFollowCardSnapshot, useMachinery, type FollowCardSnapshot } from '../../shared'
import type { Currency, CurrencyAmountBigInt } from '@commonality/sdk/utils'
import { useCauseMonthlyPledges } from '../hooks/useCauseMonthlyPledges'
import { useCauseProjects, type CauseProject } from '../hooks/useCauseProjects'
import { useProjectRequestSummary } from '../hooks/useProjectRequestSummary'
import { useVolunteerSkillSummary } from '../hooks/useVolunteerSkillSummary'
import { buildHeadline, type Headline } from '../lib/followHeadline'
import { formatSince, getBaseline, markSeen, type FollowKey } from '../lib/followBaseline'
import { isSectionExpanded, setSectionExpanded, type SectionKind } from '../lib/homeCollapse'
import type { UserProject } from '../lib/userProjects'
import { followCardId } from './followCardId'
import { withBoardFocus, type BoardFocus } from '../lib/boardFocus'

export interface FollowSection {
  kind: SectionKind
  label: string
  summary: ReactNode
  detail?: ReactNode
  moreTo?: string
}

/** Inline stand-in for a level or delta that is still being fetched. */
export function PendingValue({ label }: { label: string }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, color: 'text.secondary' }}>
      <CircularProgress size={14} aria-label={label} />
      <Typography component="span" variant="body2" color="text.secondary">{label}</Typography>
    </Box>
  )
}

function FollowSectionRow({ section, cardId, onExpand }: { section: FollowSection; cardId: string; onExpand: () => void }) {
  const [open, setOpen] = useState(() => isSectionExpanded(section.kind, cardId))
  const toggle = () => {
    const next = !open
    setOpen(next)
    setSectionExpanded(section.kind, next, cardId)
    if (next) onExpand()
  }
  return (
    <Box data-testid={`follow-section-${section.kind}`}>
      <ButtonBase
        onClick={toggle}
        aria-expanded={open}
        sx={{ width: '100%', justifyContent: 'flex-start', gap: 1, py: 0.5, borderRadius: 1, textAlign: 'left' }}
      >
        <Typography component="span" sx={{ width: '1em' }} aria-hidden>{open ? '▾' : '▸'}</Typography>
        <Typography component="span" sx={{ fontWeight: 700 }}>{section.label}</Typography>
        <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 'auto' }}>{section.summary}</Typography>
      </ButtonBase>
      <Collapse in={open} unmountOnExit>
        <Stack spacing={0.5} sx={{ pl: 3, pt: 0.5, pb: 1 }}>
          {section.detail}
          {section.moreTo && (
            <Button component={RouterLink} to={section.moreTo} size="small" sx={{ textTransform: 'none', alignSelf: 'flex-start', px: 0 }}>
              More
            </Button>
          )}
        </Stack>
      </Collapse>
    </Box>
  )
}

export function FollowCard({
  wallet, followKey, title, to, badge, headline, sinceLabel, sections, headlinePending,
}: {
  wallet: string
  followKey: FollowKey
  title: string
  to: string
  badge?: string
  headline: Headline
  sinceLabel: string
  sections: FollowSection[]
  /** Set while the delta is still being calculated, so we don't claim "no changes". */
  headlinePending?: string
}) {
  const cardId = followCardId(followKey)
  const seen = () => markSeen(wallet, followKey)
  const headlineText = headline.quiet
    ? `No new projects ${sinceLabel}`
    : [...headline.parts, sinceLabel].join(' · ')

  return (
    <Paper
      elevation={0}
      data-testid="follow-card"
      data-quiet={headline.quiet ? 'true' : 'false'}
      sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Button component={RouterLink} to={to} sx={{ px: 0, textTransform: 'none', fontWeight: 800, fontSize: '1.05rem' }}>
          {title}
        </Button>
        {badge && <Chip size="small" label={badge} />}
      </Stack>
      <Typography
        sx={{ fontWeight: headlinePending || headline.quiet ? 500 : 650 }}
        color={headlinePending || headline.quiet ? 'text.secondary' : 'text.primary'}
        data-testid="follow-headline"
      >
        {headlinePending ? <PendingValue label={headlinePending} /> : headlineText}
      </Typography>
      {sections.length > 0 && (
        <Stack sx={{ mt: 1 }}>
          {sections.map((section) => (
            <FollowSectionRow key={section.kind} section={section} cardId={cardId} onExpand={seen} />
          ))}
        </Stack>
      )}
    </Paper>
  )
}

/** Baseline captured once per page view. */
function useBaseline(wallet: string, key: FollowKey): number {
  const identity = `${wallet.toLowerCase()}:${followCardId(key)}`
  const [captured, setCaptured] = useState(() => ({ identity, baseline: getBaseline(wallet, key) }))
  if (captured.identity !== identity) {
    const next = { identity, baseline: getBaseline(wallet, key) }
    setCaptured(next)
    return next.baseline
  }
  // Marking seen must not wipe the news the user is currently reading.
  return captured.baseline
}

function projectSections({
  open, succeeded, contributed, remainingLabel, deadlineDate, owedLabel, projectPath,
}: {
  open: boolean
  succeeded: boolean
  contributed: string
  remainingLabel: string
  deadlineDate: string | null
  owedLabel: string | null
  projectPath: string
}): FollowSection[] {
  const rows: FollowSection[] = []
  if (open) {
    rows.push({
      kind: 'unfunded',
      label: 'Not-yet-funded projects',
      summary: [remainingLabel, deadlineDate ? `ends ${deadlineDate}` : ''].filter(Boolean).join(' · '),
      detail: <Typography variant="body2" color="text.secondary">{contributed}</Typography>,
      moreTo: projectPath,
    })
  }
  if (succeeded) {
    rows.push({
      kind: 'unreimbursed',
      label: 'Not-yet-reimbursed projects',
      summary: owedLabel === null ? <PendingValue label="Loading reimbursement" /> : owedLabel,
      moreTo: `${projectPath}?closeTheLoop=1`,
    })
  }
  if (rows.length === 0) {
    rows.push({
      kind: 'unfunded',
      label: 'Not-yet-funded projects',
      summary: 'closed',
      detail: <Typography variant="body2" color="text.secondary">{contributed}</Typography>,
      moreTo: projectPath,
    })
  }
  return rows
}

function creationMs(value: string | undefined): number {
  if (!value) return 0
  if (/^\d+$/.test(value)) {
    const n = Number(value)
    if (!Number.isFinite(n)) return 0
    return n < 1e12 ? n * 1000 : n
  }
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function isFunded(project: { totalReceived: string; threshold: string }): boolean {
  try {
    return BigInt(project.totalReceived) >= BigInt(project.threshold) && BigInt(project.threshold) > 0n
  } catch {
    return false
  }
}

function isFundable(project: CauseProject, nowSec: number): boolean {
  return !isFunded(project) && Number(project.deadline) > nowSec
}

function formatAmountList(amounts: CurrencyAmountBigInt[] | undefined, zeroCurrency?: Currency): string {
  if (!amounts || amounts.length === 0) return formatCurrencyAmount(0n, zeroCurrency)
  return amounts.map((row) => formatCurrencyAmount(row.amount, row.currency)).join(' + ')
}

export type ReportHeadline = (cardId: string, headline: Headline) => void

/** Personal board or a cause board: a set of statements whose projects we follow. */
export function StatementSetFollowCard({
  wallet, followKey, title, to, badge, statementCids, inclusionRules,
  trustedAlignmentAttesters, trustReady, ownProjectAddresses, onHeadline,
}: {
  wallet: string
  followKey: FollowKey
  title: string
  to: string
  badge?: string
  statementCids: string[]
  inclusionRules?: { geographic: { within: string[] } }
  trustedAlignmentAttesters?: Iterable<string>
  trustReady: boolean
  ownProjectAddresses: ReadonlySet<string>
  onHeadline: ReportHeadline
}) {
  const machinery = useMachinery()
  const baseline = useBaseline(wallet, followKey)
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000))
  const { projects, totals, loading: projectsLoading, error: projectsError } = useCauseProjects(statementCids, undefined, trustedAlignmentAttesters, trustReady)
  const pledges = useCauseMonthlyPledges(statementCids)
  const work = useVolunteerSkillSummary(statementCids)
  const projectRequests = useProjectRequestSummary(statementCids)
  const cardId = followCardId(followKey)
  const alignmentTrustKey = trustedAlignmentAttesters
    ? [...trustedAlignmentAttesters].map((address) => address.toLowerCase()).sort().join('\0')
    : ''
  const statementKey = statementCids.join('\0')
  const snapshotOptions = useMemo(() => followCardSnapshotOptions(machinery, {
    followId: cardId,
    statementCids,
    alignmentTrustKey,
  }), [machinery, cardId, statementKey, alignmentTrustKey])
  const [painted, setPainted] = useState<FollowCardSnapshot | null>(null)
  useEffect(() => {
    if (!snapshotOptions) return
    let cancelled = false
    void loadFollowCardSnapshot(snapshotOptions).then((snapshot) => {
      if (!cancelled && snapshot) setPainted(snapshot)
    })
    return () => { cancelled = true }
  }, [snapshotOptions?.eventCacheUrl, snapshotOptions?.followId, snapshotOptions?.alignmentTrustKey, statementCids.join('\0')]) // eslint-disable-line react-hooks/exhaustive-deps
  const projectDataPending = projectsLoading || !trustReady
  const deltaPending = projectDataPending || Boolean(projectsError)

  const fresh = projects.filter((p) => creationMs(p.createdAt) > baseline)
  const ownFresh = fresh.filter((p) => ownProjectAddresses.has(p.projectAddress.toLowerCase())).length
  const open = totals?.projectsNeedingFunding ?? projects.filter((p) => isFundable(p, nowSec)).length
  const awaitingReimbursement = totals?.projectsNeedingReimbursement ?? 0
  const zeroCurrency = projects[0]?.fundingCurrency
  // Funding events and pledge history are not loaded here, so "funded since"
  // and the pledged delta are left out of the headline for now.
  const headline = buildHeadline({ newProjects: fresh.length, fundedProjects: 0, ownItemChanges: ownFresh })

  useEffect(() => {
    if (deltaPending) return
    onHeadline(cardId, headline)
  }, [onHeadline, cardId, headline.salience, headline.quiet, deltaPending]) // eslint-disable-line react-hooks/exhaustive-deps

  const pledgeCurrency = { kind: 'erc20' as const, symbol: pledges.symbol, decimals: pledges.decimals, tokenAddress: null, tokenType: 0 }
  const moneyCurrency = zeroCurrency ?? pledgeCurrency
  const pledgedLabel = !pledges.available
    ? 'unavailable'
    : `${formatCurrencyAmount(pledges.totalMonthly, pledgeCurrency)}/month`
  const fundingLeft = formatAmountList(totals?.remainingToThreshold, moneyCurrency)
  const unknownRepay = totals?.projectsWithUnknownReimbursement ?? 0
  const repayLeft = formatAmountList(totals?.totalUnreimbursed, moneyCurrency)
    + (unknownRepay > 0 ? ` (+${unknownRepay} unreadable)` : '')
  const liveReady = !projectDataPending && !projectsError && work != null && projectRequests != null && !pledges.loading
  useEffect(() => {
    if (!liveReady || !snapshotOptions) return
    const next: Omit<FollowCardSnapshot, 'snapshotVersion'> = {
      openCount: open,
      fundingLeft,
      unreimbursedCount: awaitingReimbursement,
      repayLeft,
      newProjectCount: fresh.length,
      requestCount: projectRequests.count,
      skillOffers: work.offers,
      skillRequests: work.requests,
      pledgedLabel,
    }
    void saveFollowCardSnapshot(snapshotOptions, next)
  }, [liveReady, snapshotOptions, open, fundingLeft, awaitingReimbursement, repayLeft, fresh.length, projectRequests, work, pledgedLabel])
  const showPaintedProjects = projectDataPending && painted != null
  const projectSummary = showPaintedProjects
    ? [`${painted.openCount}`, painted.fundingLeft, painted.newProjectCount ? `${painted.newProjectCount} new` : ''].filter(Boolean).join(' · ')
    : projectDataPending
      ? null
      : [`${open}`, fundingLeft, fresh.length ? `${fresh.length} new` : ''].filter(Boolean).join(' · ')
  const boardPreview = (openKind: 'funding' | 'reimbursement') => (
    <CauseBoard
      statementCids={statementCids}
      trustedAlignmentAttesters={trustedAlignmentAttesters ? [...trustedAlignmentAttesters] : undefined}
      inclusionRules={inclusionRules}
      embedded
      surfaceTitle="Fundable projects"
      projectLinks="local"
      preview={{ limit: 3, fullPageTo: withBoardFocus(to, openKind), open: openKind }}
    />
  )
  const more = (focus: BoardFocus) => withBoardFocus(to, focus)
  const requestPreview = projectRequests?.items.slice(0, 3) ?? []
  const sections: FollowSection[] = [
    {
      kind: 'unfunded',
      label: 'Not-yet-funded projects',
      summary: projectSummary ?? <PendingValue label="Loading projects" />,
      detail: boardPreview('funding'),
      moreTo: more('funding'),
    },
    {
      kind: 'unreimbursed',
      label: 'Not-yet-reimbursed projects',
      summary: showPaintedProjects
        ? `${painted.unreimbursedCount} · ${painted.repayLeft}`
        : projectDataPending
          ? <PendingValue label="Loading projects" />
          : `${awaitingReimbursement} · ${repayLeft}`,
      detail: boardPreview('reimbursement'),
      moreTo: more('reimbursement'),
    },
    {
      kind: 'project-requests',
      label: 'Project requests',
      summary: projectRequests
        ? String(projectRequests.count)
        : painted
          ? String(painted.requestCount)
          : <PendingValue label="Loading project requests" />,
      detail: requestPreview.length > 0 ? (
        <Stack data-testid="follow-project-requests">
          {requestPreview.map((request) => (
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
      ) : undefined,
      moreTo: more('project-requests'),
    },
    {
      kind: 'skill-pledges',
      label: 'Skill pledges',
      summary: work ? String(work.offers) : painted ? String(painted.skillOffers) : <PendingValue label="Loading skill pledges" />,
      detail: work && work.offerSkills.length > 0
        ? <Typography variant="body2" color="text.secondary">{work.offerSkills.slice(0, 5).join(', ')}</Typography>
        : undefined,
      moreTo: more('skill-pledges'),
    },
    {
      kind: 'skill-requests',
      label: 'Skill requests',
      summary: work ? String(work.requests) : painted ? String(painted.skillRequests) : <PendingValue label="Loading skill requests" />,
      detail: work && work.requestSkills.length > 0
        ? <Typography variant="body2" color="text.secondary">{work.requestSkills.slice(0, 5).join(', ')}</Typography>
        : undefined,
      moreTo: more('skill-requests'),
    },
    {
      kind: 'money-pledges',
      label: 'Money pledges',
      summary: pledges.loading ? (painted?.pledgedLabel ?? <PendingValue label="Loading money" />) : pledgedLabel,
      moreTo: more('pledges'),
    },
  ]

  return (
    <FollowCard
      wallet={wallet}
      followKey={followKey}
      title={title}
      to={to}
      badge={badge}
      headline={headline}
      sinceLabel={formatSince(baseline)}
      sections={sections}
      headlinePending={projectsError ? 'Project changes unavailable' : deltaPending ? 'Checking what changed' : undefined}
    />
  )
}

/** A single followed project: progress, deadline, new-since only if it was just created. */
export function ProjectFollowCard({
  wallet, project, onHeadline,
}: {
  wallet: string
  project: UserProject
  onHeadline: ReportHeadline
}) {
  const address = project.project.id.toLowerCase()
  const followKey = useMemo<FollowKey>(() => ({ kind: 'project', id: address }), [address])
  const baseline = useBaseline(wallet, followKey)
  const cardId = followCardId(followKey)
  const created = project.project.createdAt ? Date.parse(project.project.createdAt) : NaN
  const isNew = Number.isFinite(created) && created > baseline
  const own = project.relations.includes('created')
  // Funding-event history is not loaded here, so the per-project money delta
  // is not in the headline yet.
  const headline = buildHeadline({ newProjects: isNew ? 1 : 0, fundedProjects: 0, ownItemChanges: isNew && own ? 1 : 0 })

  useEffect(() => {
    onHeadline(cardId, headline)
  }, [onHeadline, cardId, headline.salience, headline.quiet]) // eslint-disable-line react-hooks/exhaustive-deps

  const machinery = useMachinery()
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000))
  const { totalReceived, threshold, deadline, fundingCurrency } = project.project
  const succeeded = isFunded(project.project)
  const open = !succeeded && Number(deadline) > nowSec
  const remaining = open ? BigInt(threshold) - BigInt(totalReceived) : 0n
  const [owed, setOwed] = useState<bigint | 'unavailable' | null>(succeeded ? null : 0n)
  useEffect(() => {
    if (!succeeded) return
    let cancelled = false
    void getProjectReimbursementState(machinery, project.project.id).then((state) => {
      if (!cancelled) setOwed(BigInt(state.outstandingReimbursement || '0'))
    }).catch(() => {
      if (!cancelled) setOwed('unavailable')
    })
    return () => { cancelled = true }
  }, [succeeded, machinery, project.project.id])
  const deadlineDate = Number(deadline) > 0 ? new Date(Number(deadline) * 1000).toLocaleDateString() : null
  const contributed = `${formatCurrencyAmount(totalReceived, fundingCurrency)} contributed`

  return (
    <FollowCard
      wallet={wallet}
      followKey={followKey}
      title={project.title}
      to={`/projects/${project.project.id}`}
      badge={own ? 'Yours' : undefined}
      headline={headline}
      sinceLabel={formatSince(baseline)}
      sections={projectSections({
        open,
        succeeded,
        contributed,
        remainingLabel: formatCurrencyAmount(remaining > 0n ? remaining : 0n, fundingCurrency),
        deadlineDate,
        owedLabel: owed === null ? null : owed === 'unavailable' ? 'unavailable' : formatCurrencyAmount(owed, fundingCurrency),
        projectPath: `/projects/${project.project.id}`,
      })}
    />
  )
}
