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
import { useMachinery } from '../../shared'
import type { Currency, CurrencyAmountBigInt } from '@commonality/sdk/utils'
import { useCauseMonthlyPledges } from '../hooks/useCauseMonthlyPledges'
import { useCauseProjects, type CauseProject } from '../hooks/useCauseProjects'
import { useProjectCreationTimes } from '../hooks/useProjectCreationTimes'
import { useProjectRequestSummary } from '../hooks/useProjectRequestSummary'
import { useVolunteerSkillSummary } from '../hooks/useVolunteerSkillSummary'
import { buildHeadline, type Headline } from '../lib/followHeadline'
import { formatSince, getBaseline, markSeen, type FollowKey } from '../lib/followBaseline'
import { isSectionExpanded, setSectionExpanded, type SectionKind } from '../lib/homeCollapse'
import type { UserProject } from '../lib/userProjects'
import { followCardId } from './followCardId'

export interface FollowSection {
  kind: SectionKind
  label: string
  supply: ReactNode
  demand: ReactNode
  /** Neither supply nor demand. Used for reimbursement, which is not a project request. */
  aside?: ReactNode
  detail?: ReactNode
}

const SECTION_LABEL: Record<SectionKind, string> = { projects: 'Projects', money: 'Money', work: 'Work' }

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
        <Typography component="span" sx={{ fontWeight: 700, minWidth: 72 }}>{section.label}</Typography>
      </ButtonBase>
      <Stack spacing={0.25} sx={{ pl: 3.5, pb: 0.5 }}>
        <SideLine side="supply">{section.supply}</SideLine>
        <SideLine side="demand">{section.demand}</SideLine>
        {section.aside != null && <SideLine side="aside">{section.aside}</SideLine>}
      </Stack>
      {section.detail && (
        <Collapse in={open} unmountOnExit>
          <Box sx={{ pl: 3, pt: 0.5, pb: 1 }}>{section.detail}</Box>
        </Collapse>
      )}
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
  const [baseline] = useState(() => getBaseline(wallet, key))
  // Marking seen must not wipe the news the user is currently reading.
  return baseline
}

function SideLine({ side, children }: { side: 'supply' | 'demand' | 'aside'; children: ReactNode }) {
  const supply = side === 'supply'
  const aside = side === 'aside'
  return (
    <Stack
      direction="row"
      spacing={1}
      data-testid={`follow-side-${side}`}
      sx={{ alignItems: 'baseline', borderLeft: '3px solid', borderColor: aside ? 'info.main' : supply ? 'success.main' : 'warning.main', pl: 1 }}
    >
      <Typography
        component="span"
        variant="caption"
        sx={{ fontWeight: 800, minWidth: 58, letterSpacing: '0.08em', textTransform: 'uppercase', color: aside ? 'info.dark' : supply ? 'success.dark' : 'warning.dark' }}
      >
        {aside ? 'Repay' : supply ? 'Supply' : 'Demand'}
      </Typography>
      <Typography component="span" variant="body2" color="text.secondary">{children}</Typography>
    </Stack>
  )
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
  const baseline = useBaseline(wallet, followKey)
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000))
  const { projects, totals, loading: projectsLoading } = useCauseProjects(statementCids, undefined, trustedAlignmentAttesters, trustReady)
  const { times: createdAt, loading: timesLoading } = useProjectCreationTimes(useMemo(() => projects.map((p) => p.projectAddress), [projects]))
  const pledges = useCauseMonthlyPledges(statementCids)
  const work = useVolunteerSkillSummary(statementCids)
  const projectRequests = useProjectRequestSummary(statementCids)
  const cardId = followCardId(followKey)
  const deltaPending = projectsLoading || timesLoading

  const fresh = projects.filter((p) => (createdAt.get(p.projectAddress.toLowerCase()) ?? 0) > baseline)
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

  const sections: FollowSection[] = [{
    kind: 'projects',
    label: SECTION_LABEL.projects,
    supply: projectsLoading
      ? <PendingValue label="Loading projects" />
      : [`${open} open`, !timesLoading && fresh.length ? `${fresh.length} new` : ''].filter(Boolean).join(', '),
    demand: !projectRequests
      ? <PendingValue label="Loading project requests" />
      : `${projectRequests.count} project ${projectRequests.count === 1 ? 'request' : 'requests'}`,
    aside: projectsLoading
      ? <PendingValue label="Loading projects" />
      : `${awaitingReimbursement} awaiting reimbursement`,
    detail: (
      <Stack spacing={1}>
        {projectRequests && projectRequests.items.length > 0 && (
          <Stack data-testid="follow-project-requests">
            {projectRequests.items.map((request) => (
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
        )}
      <CauseBoard
        statementCids={statementCids}
        trustedAlignmentAttesters={trustedAlignmentAttesters ? [...trustedAlignmentAttesters] : undefined}
        inclusionRules={inclusionRules}
        embedded
        surfaceTitle="Fundable projects"
        projectLinks="local"
        preview={{ limit: 3, fullPageTo: to }}
      />
      </Stack>
    ),
  }]
  const pledgeCurrency = { kind: 'erc20' as const, symbol: pledges.symbol, decimals: pledges.decimals, tokenAddress: null, tokenType: 0 }
  const pledgedLabel = !pledges.available
    ? 'pledges unavailable'
    : `${formatCurrencyAmount(pledges.totalMonthly, pledgeCurrency)}/month pledged`
  sections.push({
    kind: 'money',
    label: SECTION_LABEL.money,
    supply: pledges.loading || projectsLoading ? <PendingValue label="Loading money" /> : pledgedLabel,
    demand: pledges.loading || projectsLoading
      ? <PendingValue label="Loading money" />
      : [
          `${formatAmountList(totals?.remainingToThreshold, zeroCurrency ?? pledgeCurrency)} initial funding requested`,
          `${formatAmountList(totals?.totalUnreimbursed, zeroCurrency ?? pledgeCurrency)} reimbursement requested`,
        ].join(' · '),
  })
  sections.push({
    kind: 'work',
    label: SECTION_LABEL.work,
    supply: !work ? <PendingValue label="Loading skills" /> : `${work.offers} skill ${work.offers === 1 ? 'pledge' : 'pledges'}`,
    demand: !work ? <PendingValue label="Loading skills" /> : `${work.requests} skill ${work.requests === 1 ? 'request' : 'requests'}`,
  })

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
      headlinePending={deltaPending ? 'Checking what changed' : undefined}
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
  const [owed, setOwed] = useState<bigint | null>(succeeded ? null : 0n)
  useEffect(() => {
    if (!succeeded) return
    let cancelled = false
    void getProjectReimbursementState(machinery, project.project.id).then((state) => {
      if (!cancelled) setOwed(BigInt(state.outstandingReimbursement || '0'))
    }).catch(() => {
      if (!cancelled) setOwed(0n)
    })
    return () => { cancelled = true }
  }, [succeeded, machinery, project.project.id])
  const deadlineDate = Number(deadline) > 0 ? new Date(Number(deadline) * 1000).toLocaleDateString() : null
  const contributed = `${formatCurrencyAmount(totalReceived, fundingCurrency)} contributed`
  const demand = succeeded
    ? owed === null
      ? null
      : `${formatCurrencyAmount(owed, fundingCurrency)} reimbursement requested`
    : open
      ? `${formatCurrencyAmount(remaining > 0n ? remaining : 0n, fundingCurrency)} still needed`
      : 'failed'

  return (
    <FollowCard
      wallet={wallet}
      followKey={followKey}
      title={project.title}
      to={`/projects/${project.project.id}`}
      badge={own ? 'Yours' : undefined}
      headline={headline}
      sinceLabel={formatSince(baseline)}
      sections={[{
        kind: 'money',
        label: SECTION_LABEL.money,
        supply: contributed,
        demand: demand === null
          ? <PendingValue label="Loading reimbursement" />
          : [demand, deadlineDate && open ? `ends ${deadlineDate}` : ''].filter(Boolean).join(' · '),
      }]}
    />
  )
}
