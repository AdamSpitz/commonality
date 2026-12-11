import { useState, useEffect, useMemo } from 'react'
import {
  Box,
  Typography,
  Paper,
  CircularProgress,
  Alert,
  ToggleButtonGroup,
  ToggleButton,
  Card,
  CardContent,
  CardActionArea,
  Chip,
  Stack,
  LinearProgress,
  Button,
} from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import SortIcon from '@mui/icons-material/Sort'
import type { ProjectWithMetrics, ProjectSortField } from '@commonality/sdk/lazy-giving'
import type { IpfsCidV1 } from '@commonality/sdk/utils'
import { getEventCacheUrl, useMachinery } from '../../shared'
import { useCachedProjects } from '../../shared/funding'
import { formatCurrencyAmountWithLocalEstimate, formatCurrencyProgress } from '../../shared/funding'
import { getProjectStatus, STATUS_COLORS, STATUS_LABELS, formatRelativeDeadline } from '../utils'
import { getRuntimeConfigValue, isDomainDeniedByDisplayDenylist, isProjectDeniedByDisplayDenylist, loadDisplayDenylist } from '../../shared'
import { projectPathForAddress } from '../../shared'
import { readLazyGivingProjectMetadata, type ProjectMetadata } from '../metadata'
import { dnsBeneficiaryDomain, WebsiteBeneficiaryMark } from '../components/WebsiteBeneficiaryMark'
import { useBeneficiaryClaimStates } from '../hooks/useBeneficiaryClaimStates'
import { useProjectDisavowals } from '../hooks/useProjectDisavowals'
import {
  claimStateForDnsDomain,
  WEBSITE_CLAIM_STATE_COLORS,
  WEBSITE_CLAIM_STATE_LABELS,
} from '../components/websiteBeneficiaryClaim'

type StatusFilter = 'all' | 'active' | 'succeeded' | 'refunding'

type SortOption = 'newest' | 'deadline' | 'mostFunded' | 'closestToGoal'
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const

const SORT_MAP: Record<SortOption, { field: ProjectSortField; direction: 'asc' | 'desc' }> = {
  newest: { field: 'createdAt', direction: 'desc' },
  deadline: { field: 'deadline', direction: 'asc' },
  mostFunded: { field: 'totalReceived', direction: 'desc' },
  closestToGoal: { field: 'fundingProgress', direction: 'desc' },
}

export function BrowseProjectsPage() {
  const [projects, setProjects] = useState<ProjectWithMetrics[]>([])
  const [metadata, setMetadata] = useState<Record<string, ProjectMetadata>>({})
  const [metadataWarning, setMetadataWarning] = useState<string | null>(null)
  const [sortBy, setSortBy] = useState<SortOption>('newest')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const { field, direction } = SORT_MAP[sortBy]
  const machinery = useMachinery()
  const cacheOptions = useMemo(() => ({
    eventCacheUrl: getEventCacheUrl(),
    contractAddresses: {
      assuranceContractFactory: (getRuntimeConfigValue('VITE_ASSURANCE_CONTRACT_FACTORY_ADDRESS') ??
        ZERO_ADDRESS) as `0x${string}`,
    },
    foldType: 'project' as const,
  }), [])
  const {
    projects: cachedProjects,
    loading,
    error,
  } = useCachedProjects({
    cacheOptions,
    sortBy: field,
    sortDirection: direction,
  })
  const beneficiaryClaimStates = useBeneficiaryClaimStates()
  const disavowedProjects = useProjectDisavowals()
  const [showDisavowed, setShowDisavowed] = useState(false)
  const [checkedProjects, setCheckedProjects] = useState<{ source: typeof cachedProjects; hidden: Set<string> } | null>(null)

  useEffect(() => {
    setProjects(cachedProjects)
  }, [cachedProjects])

  useEffect(() => {
    let cancelled = false
    const loadMetadata = async () => {
      const displayDenylist = await loadDisplayDenylist()
      const metadataEntries = await Promise.all(
        cachedProjects
          .filter(p => p.metadataCid)
          .map(async (p) => {
            try {
              const data = await readLazyGivingProjectMetadata(machinery, p.metadataCid! as IpfsCidV1, displayDenylist)
              return { id: p.id, data, unavailable: !data }
            } catch (err) {
              console.warn('Error loading project metadata:', err)
              return { id: p.id, data: null, unavailable: true }
            }
          })
      )

      if (cancelled) return
      const newMetadata: Record<string, ProjectMetadata> = {}
      let missingMetadata = false
      for (const { id, data, unavailable } of metadataEntries) {
        if (data) newMetadata[id] = data
        if (unavailable) missingMetadata = true
      }
      setMetadata(newMetadata)
      setMetadataWarning(missingMetadata
        ? "We couldn't load some project details. Showing the essentials for now."
        : null)
      const hidden = new Set<string>()
      for (const project of cachedProjects) {
        const domain = dnsBeneficiaryDomain(newMetadata[project.id]?.beneficiary)
        if (
          isProjectDeniedByDisplayDenylist(project.id, displayDenylist)
          || isDomainDeniedByDisplayDenylist(domain, displayDenylist)
        ) hidden.add(project.id.toLowerCase())
      }
      setCheckedProjects({ source: cachedProjects, hidden })
    }

    loadMetadata().catch((err) => {
      console.error('Error loading project metadata:', err)
    })
    return () => { cancelled = true }
  }, [cachedProjects, machinery])

  const handleSortChange = (_: React.MouseEvent<HTMLElement>, newSort: SortOption | null) => {
    if (newSort !== null) setSortBy(newSort)
  }

  const handleFilterChange = (_: React.MouseEvent<HTMLElement>, newFilter: StatusFilter | null) => {
    if (newFilter !== null) setStatusFilter(newFilter)
  }

  const filteredProjects = (statusFilter === 'all'
    ? projects
    : projects.filter(p => getProjectStatus(p) === statusFilter)
  ).filter((project) => showDisavowed || !disavowedProjects.has(project.id.toLowerCase()))
    .filter((project) => checkedProjects?.source === projects && !checkedProjects.hidden.has(project.id.toLowerCase()))
  const hiddenDisavowedCount = projects.filter((project) => disavowedProjects.has(project.id.toLowerCase())).length

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom>
        Browse Projects
      </Typography>

      <Typography variant="body1" color="text.secondary" sx={{ mb: 3, maxWidth: 680 }}>
        Projects are crowdfunding efforts backed by assurance contracts: your contribution is fully refundable if the funding goal isn't met. If the project succeeds, your onchain receipt remains non-transferable; later donors can close the loop by donating into the reimbursement flow.
      </Typography>

      <Paper sx={{ p: 2, mb: 3 }}>
        <Stack spacing={2}>
          <Stack direction="row" alignItems="center" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <SortIcon fontSize="small" color="action" />
            <Typography variant="body2" color="text.secondary">
              Sort:
            </Typography>
            <ToggleButtonGroup
              value={sortBy}
              exclusive
              onChange={handleSortChange}
              size="small"
              sx={{ flexWrap: 'wrap' }}
            >
              <ToggleButton value="newest">Newest</ToggleButton>
              <ToggleButton value="deadline">Deadline</ToggleButton>
              <ToggleButton value="mostFunded">Most Funded</ToggleButton>
              <ToggleButton value="closestToGoal">Closest to Goal</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          <Stack direction="row" alignItems="center" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Status:
            </Typography>
            <ToggleButtonGroup
              value={statusFilter}
              exclusive
              onChange={handleFilterChange}
              size="small"
              sx={{ flexWrap: 'wrap' }}
            >
              <ToggleButton value="all">All</ToggleButton>
              <ToggleButton value="active">Funding</ToggleButton>
              <ToggleButton value="succeeded">Succeeded</ToggleButton>
              <ToggleButton value="refunding">Refunding</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {hiddenDisavowedCount > 0 && (
            <Button
              size="small"
              onClick={() => setShowDisavowed((value) => !value)}
              sx={{ alignSelf: 'flex-start', textTransform: 'none' }}
            >
              {showDisavowed
                ? 'Hide beneficiary-disavowed projects'
                : `Show ${hiddenDisavowedCount} project${hiddenDisavowedCount === 1 ? '' : 's'} disavowed by the named beneficiary`}
            </Button>
          )}
        </Stack>
      </Paper>

      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress />
        </Box>
      )}

      {!loading && !error && metadataWarning && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {metadataWarning}
        </Alert>
      )}

      {error && (
        <Paper sx={{ p: 3, textAlign: 'center', mb: 2 }}>
          <Stack spacing={2} alignItems="center">
            <Typography variant="body1" color="text.secondary">
              We couldn&apos;t load the project list. Please try again in a moment.
            </Typography>
            <Box sx={{ display: 'flex', gap: 2 }}>
              <Button variant="contained" onClick={() => window.location.reload()}>
                Retry
              </Button>
              <Button component={RouterLink} to="/projects/new" variant="outlined">
                Create a project
              </Button>
            </Box>
          </Stack>
        </Paper>
      )}

      {!loading && !error && filteredProjects.length === 0 && (
        <Paper sx={{ p: 3, textAlign: 'center' }}>
          <Stack spacing={2} alignItems="center">
            <Typography variant="body1" color="text.secondary">
              {statusFilter === 'all'
                ? 'No projects found. Be the first to create one!'
                : `No ${STATUS_LABELS[statusFilter]?.toLowerCase() ?? statusFilter} projects found.`}
            </Typography>
            {statusFilter === 'all' && (
              <Button component={RouterLink} to="/projects/new" variant="contained">
                Create a project
              </Button>
            )}
          </Stack>
        </Paper>
      )}

      {!loading && !error && filteredProjects.length > 0 && (
        <Stack spacing={2}>
          {filteredProjects.map((project) => {
            const status = getProjectStatus(project)
            const meta = metadata[project.id]
            const websiteDomain = dnsBeneficiaryDomain(meta?.beneficiary)
            const websiteClaimState = claimStateForDnsDomain(beneficiaryClaimStates, websiteDomain)
            const hasMinimum = BigInt(project.threshold) > 0n
            const progressPercent = hasMinimum ? Math.min(project.fundingProgress * 100, 100) : 0

            return (
              <Card key={project.id}>
                <CardActionArea component={RouterLink} to={projectPathForAddress(project.id)}>
                  <CardContent>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                      <Box sx={{ flexGrow: 1, minWidth: 0, pr: 1 }}>
                        <Typography variant="h6" component="h2">
                          {meta?.name || `Project ${project.id.slice(0, 8)}...`}
                        </Typography>
                        {websiteDomain && (
                          <Box sx={{ mt: 0.5 }}>
                            <WebsiteBeneficiaryMark domain={websiteDomain} claimState={websiteClaimState} />
                          </Box>
                        )}
                      </Box>
                      <Stack direction="row" spacing={1} sx={{ ml: 1 }}>
                        {websiteDomain && (
                          <Chip
                            label={WEBSITE_CLAIM_STATE_LABELS[websiteClaimState]}
                            color={WEBSITE_CLAIM_STATE_COLORS[websiteClaimState]}
                            size="small"
                          />
                        )}
                        {disavowedProjects.has(project.id.toLowerCase()) && (
                          <Chip label="Disavowed" color="warning" size="small" />
                        )}
                        <Chip
                          label={STATUS_LABELS[status]}
                          color={STATUS_COLORS[status]}
                          size="small"
                        />
                        <Chip
                          label={formatRelativeDeadline(project.deadline)}
                          size="small"
                          variant="outlined"
                        />
                      </Stack>
                    </Box>

                    <Box sx={{ mb: 1 }}>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                        <Typography variant="body2" color="text.secondary">
                          {hasMinimum
                            ? `${formatCurrencyAmountWithLocalEstimate(project.totalReceived, project.fundingCurrency)} / ${formatCurrencyAmountWithLocalEstimate(project.threshold, project.fundingCurrency)}`
                            : formatCurrencyProgress(project.totalReceived, project.threshold, project.fundingCurrency)}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {hasMinimum ? `${Math.round(project.fundingProgress * 100)}%` : 'No minimum'}
                        </Typography>
                      </Box>
                      {hasMinimum && (
                        <LinearProgress
                          variant="determinate"
                          value={progressPercent}
                          sx={{ height: 8, borderRadius: 4 }}
                        />
                      )}
                    </Box>
                  </CardContent>
                </CardActionArea>
              </Card>
            )
          })}
        </Stack>
      )}
    </Box>
  )
}
