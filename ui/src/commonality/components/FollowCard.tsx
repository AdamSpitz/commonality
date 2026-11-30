/**
 * Home-page follow cards (specs/product/home-page.md).
 *
 * `FollowCard` is presentational: headline + collapsible sections, or a single
 * quiet row when nothing changed. The data cards (`StatementSetFollowCard`,
 * `ProjectFollowCard`) load what is cheap, build the headline, and report
 * salience up so the page can order changed cards first.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Box, Button, ButtonBase, Chip, Collapse, Paper, Stack, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { CauseBoard } from '@ui/fundingportals'
import { formatCurrencyAmount } from '../../shared/funding'
import { useCauseMonthlyPledges } from '../hooks/useCauseMonthlyPledges'
import { useCauseProjects, type CauseProject } from '../hooks/useCauseProjects'
import { useProjectCreationTimes } from '../hooks/useProjectCreationTimes'
import { useVolunteerSkillSummary } from '../hooks/useVolunteerSkillSummary'
import { buildHeadline, type Headline } from '../lib/followHeadline'
import { formatSince, getBaseline, markSeen, type FollowKey } from '../lib/followBaseline'
import { isSectionExpanded, setSectionExpanded, type SectionKind } from '../lib/homeCollapse'
import type { UserProject } from '../lib/userProjects'
import { followCardId } from './followCardId'

export interface FollowSection {
  kind: SectionKind
  label: string
  line: string
  detail?: ReactNode
}

const SECTION_LABEL: Record<SectionKind, string> = { projects: 'Projects', money: 'Money', work: 'Work' }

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
        <Typography component="span" color="text.secondary" variant="body2">{section.line}</Typography>
      </ButtonBase>
      {section.detail && (
        <Collapse in={open} unmountOnExit>
          <Box sx={{ pl: 3, pt: 0.5, pb: 1 }}>{section.detail}</Box>
        </Collapse>
      )}
    </Box>
  )
}

export function FollowCard({
  wallet, followKey, title, to, badge, headline, sinceLabel, sections,
}: {
  wallet: string
  followKey: FollowKey
  title: string
  to: string
  badge?: string
  headline: Headline
  sinceLabel: string
  sections: FollowSection[]
}) {
  const cardId = followCardId(followKey)
  const seen = () => markSeen(wallet, followKey)

  if (headline.quiet) {
    return (
      <Button
        component={RouterLink}
        to={to}
        onClick={seen}
        data-testid="follow-card-quiet"
        sx={{ justifyContent: 'space-between', textTransform: 'none', px: 0, gap: 2 }}
      >
        <Typography component="span" sx={{ fontWeight: 750 }}>{title}</Typography>
        <Typography component="span" variant="body2" color="text.secondary">
          No changes {sinceLabel}
        </Typography>
      </Button>
    )
  }

  return (
    <Paper
      elevation={0}
      data-testid="follow-card"
      sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Button component={RouterLink} to={to} onClick={seen} sx={{ px: 0, textTransform: 'none', fontWeight: 800, fontSize: '1.05rem' }}>
          {title}
        </Button>
        {badge && <Chip size="small" label={badge} />}
      </Stack>
      <Typography sx={{ fontWeight: 650 }} data-testid="follow-headline">
        {[...headline.parts, sinceLabel].join(' · ')}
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
  const { projects } = useCauseProjects(statementCids, undefined, trustedAlignmentAttesters, trustReady)
  const createdAt = useProjectCreationTimes(useMemo(() => projects.map((p) => p.projectAddress), [projects]))
  const pledges = useCauseMonthlyPledges(statementCids)
  const work = useVolunteerSkillSummary(statementCids)
  const cardId = followCardId(followKey)

  const fresh = projects.filter((p) => (createdAt.get(p.projectAddress.toLowerCase()) ?? 0) > baseline)
  const ownFresh = fresh.filter((p) => ownProjectAddresses.has(p.projectAddress.toLowerCase())).length
  const fundable = projects.filter((p) => isFundable(p, nowSec)).length
  const funded = projects.filter(isFunded).length
  // Funding events and pledge history are not loaded here, so "funded since"
  // and the pledged delta are left out of the headline for now.
  const headline = buildHeadline({ newProjects: fresh.length, fundedProjects: 0, ownItemChanges: ownFresh })

  useEffect(() => {
    onHeadline(cardId, headline)
  }, [onHeadline, cardId, headline.salience, headline.quiet]) // eslint-disable-line react-hooks/exhaustive-deps

  const sections: FollowSection[] = [{
    kind: 'projects',
    label: SECTION_LABEL.projects,
    line: [`${fundable} fundable`, fresh.length ? `${fresh.length} new` : '', funded ? `${funded} reached goal` : '']
      .filter(Boolean).join(', '),
    detail: (
      <CauseBoard
        statementCids={statementCids}
        trustedAlignmentAttesters={trustedAlignmentAttesters ? [...trustedAlignmentAttesters] : undefined}
        inclusionRules={inclusionRules}
        embedded
        surfaceTitle="Fundable projects"
        projectLinks="local"
        preview={{ limit: 3, fullPageTo: to }}
      />
    ),
  }]
  if (pledges.available && pledges.totalMonthly > 0n) {
    sections.push({
      kind: 'money',
      label: SECTION_LABEL.money,
      line: `${formatCurrencyAmount(pledges.totalMonthly, { kind: 'erc20', symbol: pledges.symbol, decimals: pledges.decimals, tokenAddress: null, tokenType: 0 })}/month pledged`,
    })
  }
  if (work && (work.offers > 0 || work.requests > 0)) {
    sections.push({
      kind: 'work',
      label: SECTION_LABEL.work,
      line: `${work.requests} skills requested, ${work.offers} offered`,
    })
  }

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

  const { totalReceived, threshold, deadline, fundingCurrency } = project.project
  const deadlineDate = Number(deadline) > 0 ? new Date(Number(deadline) * 1000).toLocaleDateString() : null
  const progress = `${formatCurrencyAmount(totalReceived, fundingCurrency)} of ${formatCurrencyAmount(threshold, fundingCurrency)}`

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
        line: [progress, isFunded(project.project) ? 'goal reached' : '', deadlineDate ? `ends ${deadlineDate}` : '']
          .filter(Boolean).join(' · '),
      }]}
    />
  )
}
