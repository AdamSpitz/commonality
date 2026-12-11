import { useState, useEffect, useCallback, useMemo } from 'react'
import { Box, CircularProgress, Alert, Button, Paper, Typography } from '@mui/material'
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom'
import { useAccount, usePublicClient } from 'wagmi'
import { ClaimTicketAssuranceContractAbi } from '@commonality/sdk/abis'
import { getPurchasedNoteEventsByTxHashes, getDelegationChainsForNotes } from '@commonality/sdk/delegation'
import { getProjectTokens, getProjectContributions, getProjectRefunds, getProjectReimbursementState, getContributorReimbursementState, type ProjectToken, type Contribution, type Refund, type ProjectReimbursementState, type ContributorReimbursementState } from '@commonality/sdk/lazy-giving'
import type { IpfsCidV1 } from '@commonality/sdk/utils'
import {
  ProjectHeader,
  BuyTokensSection,
  ContributionPreviewPanel,
  RefundSection,
  BeneficiaryProceedsSection,
  WorkProposalSection,
  ReimbursementSection,
  Leaderboard,
  WebsiteClaimSection,
} from '../components'
import { useProjectDisavowals } from '../hooks/useProjectDisavowals'
import { getProjectStatus, computeUserTokenBalance } from '../utils'
import { getEventCacheUrl, useMachinery } from '../../shared'
import { useCachedProject } from '../../shared/funding'
import { AlignmentAttestationsSection } from '../../fundingportals'
import { ContentFundingProjectSection, useContentFundingState } from '../../content-funding'
import { hashCanonicalId } from '@commonality/sdk/content-funding'
import { getRuntimeConfigValue, isCidDeniedByDisplayDenylist, isDomainDeniedByDisplayDenylist, isProjectDeniedByDisplayDenylist, loadDisplayDenylist } from '../../shared'
import { dnsBeneficiaryDomain } from '../components/WebsiteBeneficiaryMark'
import { tryParseChainAddressRef } from '../../shared'
import { readLazyGivingProjectMetadata, readLazyGivingTokenMetadata, type ProjectMetadata } from '../metadata'
import { usePublishedBeneficiaryBinding } from '../components/usePublishedBeneficiaryBinding'
import { PendingProjectSpends } from '../components/PendingProjectSpends'
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const

export type ProjectDetailPageProps = {
  /**
   * Where error / not-found "back" links go.
   * LazyGiving uses the projects index; hosts without `/projects` should override
   * (e.g. Commonality → `/causes`).
   */
  listPath?: string
  /** Label for the back link (default: "Back to projects"). */
  listLabel?: string
  /**
   * `leaderboard` renders the full contributor table with a back link to the
   * project. Default `detail` embeds a top-three preview.
   */
  variant?: 'detail' | 'leaderboard'
  /** Commonality may carry a board-level preferred delegatable note into allocation. */
  preferredMoneySourceKey?: string
  statementRoutePrefix?: string
}

export function ProjectLeaderboardPage() {
  return <ProjectDetailPage variant="leaderboard" />
}

export function ProjectDetailPage({
  listPath = '/projects',
  listLabel = 'Back to projects',
  variant = 'detail',
  preferredMoneySourceKey,
  statementRoutePrefix,
}: ProjectDetailPageProps = {}) {
  const { projectAddress } = useParams<{ projectAddress: string }>()
  const [searchParams] = useSearchParams()
  const causeCid = searchParams.get('causeCid') ?? undefined
  // Commonality HashRouter owns location.hash, so local board links use
  // ?closeTheLoop=1. LazyGiving BrowserRouter still uses #close-the-loop.
  const closeTheLoop =
    searchParams.get('closeTheLoop') === '1'
    || (typeof window !== 'undefined' && window.location.hash === '#close-the-loop')
  const { address, isConnected } = useAccount()
  const publicClient = usePublicClient()
  const [ticketDestination, setTicketDestination] = useState<`0x${string}` | null | undefined>(undefined)
  const disavowedProjects = useProjectDisavowals()
  const machinery = useMachinery()
  const machineryDefaultChainId = (machinery as { defaultChainId?: number }).defaultChainId
  const parsedProjectRef = useMemo(
    () => tryParseChainAddressRef(projectAddress, machineryDefaultChainId ?? 31337),
    [projectAddress, machineryDefaultChainId],
  )
  const projectContractAddress = parsedProjectRef?.address ?? ''
  const cacheOptions = useMemo(() => ({
    eventCacheUrl: getEventCacheUrl(),
    contractAddresses: {
      assuranceContractFactory: (getRuntimeConfigValue('VITE_ASSURANCE_CONTRACT_FACTORY_ADDRESS') ??
        ZERO_ADDRESS) as `0x${string}`,
    },
    foldType: 'project' as const,
  }), [])
  const {
    project,
    loading: projectLoading,
    error: projectError,
    reload: reloadProject,
  } = useCachedProject({
    projectAddress: projectContractAddress,
    cacheOptions,
  })
  const { channels: contentChannels } = useContentFundingState()
  const isContentProject = useMemo(() => {
    if (!projectContractAddress) return false
    const addr = projectContractAddress.toLowerCase()
    return contentChannels.some((channel) =>
      channel.contracts.some((contract) => contract.contractAddress.toLowerCase() === addr),
    )
  }, [contentChannels, projectContractAddress])
  const headerKind = isContentProject ? 'content-project' : 'project'

  useEffect(() => {
    if (!publicClient || !projectContractAddress) return
    let cancelled = false
    void publicClient.readContract({
      address: projectContractAddress as `0x${string}`,
      abi: ClaimTicketAssuranceContractAbi,
      functionName: 'redeemed',
    }).then(async (redeemed) => {
      const destination = redeemed
        ? await publicClient.readContract({
          address: projectContractAddress as `0x${string}`,
          abi: ClaimTicketAssuranceContractAbi,
          functionName: 'destination',
        })
        : null
      if (!cancelled) setTicketDestination(destination)
    }).catch(() => {
      if (!cancelled) setTicketDestination(undefined)
    })
    return () => { cancelled = true }
  }, [publicClient, projectContractAddress])

  const [metadata, setMetadata] = useState<ProjectMetadata | null>(null)
  const [metadataWarning, setMetadataWarning] = useState<string | null>(null)
  const beneficiaryBinding = usePublishedBeneficiaryBinding(
    projectContractAddress || undefined,
    metadata?.beneficiary,
  )
  const [tokens, setTokens] = useState<ProjectToken[]>([])
  const [tokenImages, setTokenImages] = useState<Record<string, string>>({})
  const [tokenNames, setTokenNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [contributions, setContributions] = useState<Contribution[]>([])
  const [refunds, setRefunds] = useState<Refund[]>([])
  const [reimbursementState, setReimbursementState] = useState<ProjectReimbursementState | null>(null)
  const [contributorReimbursementState, setContributorReimbursementState] = useState<ContributorReimbursementState | null>(null)
  // txHash → sorted delegation chain (root → leaf addresses) for note-based contributions
  const [contributionChains, setContributionChains] = useState<Record<string, string[]>>({})

  const [visibility, setVisibility] = useState<{ key: object; hidden: boolean } | null>(null)
  const visibilityKey = useMemo(() => ({}), [machinery, projectContractAddress, project?.metadataCid])
  const operatorHidden = visibility?.key === visibilityKey && visibility.hidden

  const loadProjectData = useCallback(async () => {
    if (!projectContractAddress) return

    if (!project) {
      return null
    }

    setMetadataWarning(null)

    const [projTokens, projContributions, projRefunds, projectReimbursement, contributorReimbursement] = await Promise.all([
      getProjectTokens(machinery, projectContractAddress),
      getProjectContributions(machinery, projectContractAddress),
      getProjectRefunds(machinery, projectContractAddress),
      getProjectReimbursementState(machinery, projectContractAddress),
      address ? getContributorReimbursementState(machinery, projectContractAddress, address) : Promise.resolve(null),
    ])

    setTokens(projTokens)
    setContributions(projContributions)
    setRefunds(projRefunds)
    setReimbursementState(projectReimbursement)
    setContributorReimbursementState(contributorReimbursement)

    // Fetch delegation chains for note-based contributions (best-effort, don't block on failure)
    try {
      const txHashes = projContributions.map(c => c.transactionHash)
      if (txHashes.length > 0) {
        const noteEvents = await getPurchasedNoteEventsByTxHashes(machinery, txHashes)
        if (noteEvents.length > 0) {
          // Collect input notes using contract-scoped keys so future DelegatableNotes
          // versions cannot collide when numeric note IDs restart at 1.
          const noteIds = noteEvents.flatMap(evt => {
            const data = evt.data ? JSON.parse(evt.data) : null
            return ((data?.inputNoteIds ?? []) as string[]).map(noteId => `${evt.noteContract.toLowerCase()}:${noteId}`)
          })
          const chainLinks = await getDelegationChainsForNotes(machinery, noteIds)

          // Group chain links by contract-scoped note key, sorted by position (root first)
          const noteChainMap: Record<string, string[]> = {}
          for (const link of chainLinks) {
            const key = `${link.noteContract.toLowerCase()}:${link.noteId}`
            if (!noteChainMap[key]) noteChainMap[key] = []
            noteChainMap[key].push(link.address)
          }
          // Links already come sorted asc by position from the query

          // Build txHash → chain using the first input note of each purchased event
          const txChainMap: Record<string, string[]> = {}
          for (const evt of noteEvents) {
            const data = evt.data ? JSON.parse(evt.data) : null
            const firstNoteId = data?.inputNoteIds?.[0] as string | undefined
            const firstNoteKey = firstNoteId ? `${evt.noteContract.toLowerCase()}:${firstNoteId}` : null
            if (firstNoteKey && noteChainMap[firstNoteKey]) {
              txChainMap[evt.transactionHash] = noteChainMap[firstNoteKey]
            }
          }
          setContributionChains(txChainMap)
        }
      }
    } catch (err) {
      // Non-critical: delegation chain enrichment failed, leaderboard still works without it
      console.warn('Failed to fetch delegation chains for contributions:', err)
    }


    if (project.metadataCid) {
      try {
        const displayDenylist = await loadDisplayDenylist()
        if (isProjectDeniedByDisplayDenylist(projectContractAddress, displayDenylist)) {
          setVisibility({ key: visibilityKey, hidden: true })
          return
        }
        const meta = await readLazyGivingProjectMetadata(machinery, project.metadataCid as IpfsCidV1, displayDenylist)
        if (isDomainDeniedByDisplayDenylist(dnsBeneficiaryDomain(meta?.beneficiary), displayDenylist)) {
          setVisibility({ key: visibilityKey, hidden: true })
          return
        }
        setVisibility({ key: visibilityKey, hidden: false })
        if (!meta) {
          setMetadata(null)
          setTokenImages({})
          setTokenNames({})
          setMetadataWarning('Project metadata could not be loaded from IPFS/PublishedData. Showing on-chain project data instead.')
        } else {
          setMetadata(meta)

          // Fetch per-token metadata (images) if present. Missing token metadata should not
          // block funding actions on the project page.
          if (meta.tokens && Object.keys(meta.tokens).length > 0) {
            const tokenMetadataResults = await Promise.all(
              Object.entries(meta.tokens).map(async ([tokenId, cid]) => {
                try {
                  const tokenMeta = await readLazyGivingTokenMetadata(machinery, cid as IpfsCidV1, displayDenylist)
                  return { tokenId, image: tokenMeta?.image ?? null, name: tokenMeta?.name ?? null, unavailable: !tokenMeta }
                } catch (err) {
                  console.warn('Failed to fetch token metadata:', err)
                  return { tokenId, image: null, name: null, unavailable: true }
                }
              })
            )
            const images: Record<string, string> = {}
            const names: Record<string, string> = {}
            let missingTokenMetadata = false
            for (const result of tokenMetadataResults) {
              if (result.image && !isCidDeniedByDisplayDenylist(result.image, displayDenylist)) images[result.tokenId] = result.image
              if (result.name?.trim()) names[result.tokenId] = result.name.trim()
              if (result.unavailable) missingTokenMetadata = true
            }
            setTokenImages(images)
            setTokenNames(names)
            if (missingTokenMetadata) {
              setMetadataWarning('Some token metadata could not be loaded from IPFS/PublishedData. Funding actions remain available with token IDs and prices.')
            }
          } else {
            setTokenImages({})
            setTokenNames({})
          }
        }
      } catch (err) {
        setVisibility({ key: visibilityKey, hidden: false })
        console.warn('Failed to fetch project metadata:', err)
        setMetadata(null)
        setTokenImages({})
        setTokenNames({})
        setMetadataWarning('Project metadata could not be loaded from IPFS/PublishedData. Showing on-chain project data instead.')
      }
    } else {
      const displayDenylist = await loadDisplayDenylist()
      setVisibility({ key: visibilityKey, hidden: isProjectDeniedByDisplayDenylist(projectContractAddress, displayDenylist) })
      setMetadata(null)
      setTokenImages({})
      setTokenNames({})
    }

    return project
  }, [address, machinery, project, projectContractAddress, visibilityKey] )

  useEffect(() => {
    if (!projectContractAddress) return
    if (!project) {
      setLoading(false)
      return
    }

    const load = async () => {
      try {
        setLoading(true)
        setError(null)
        await loadProjectData()
      } catch (err) {
        console.error('Error loading project:', err)
        setError(err instanceof Error ? err.message : 'Failed to load project')
      } finally {
        setLoading(false)
      }
    }

    load()
  }, [project, projectContractAddress, loadProjectData])

  const handleRefresh = useCallback(async () => {
    await reloadProject()
    await loadProjectData()
  }, [loadProjectData, reloadProject])

  const recordedSuccessAt = BigInt(reimbursementState?.succeededAt ?? '0')
  const claimDeadline = reimbursementState?.potState === 'open' && recordedSuccessAt > 0n && reimbursementState.claimWindow
    ? recordedSuccessAt + BigInt(reimbursementState.claimWindow)
    : undefined

  useEffect(() => {
    if (!publicClient || claimDeadline === undefined) return
    return publicClient.watchBlockNumber({ pollingInterval: 15_000, onBlockNumber: async () => {
      const block = await publicClient.getBlock()
      if (block.timestamp >= claimDeadline) await loadProjectData()
    } })
  }, [publicClient, claimDeadline, loadProjectData])

  // Scroll to reimbursement when linked via ?closeTheLoop=1 or #close-the-loop.
  // ReimbursementSection only mounts for succeeded + connected projects with state.
  useEffect(() => {
    if (!closeTheLoop) return
    if (!isConnected || !reimbursementState || !project) return
    if (getProjectStatus(project) !== 'succeeded') return
    const el = document.getElementById('close-the-loop')
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    const focusable = el.querySelector<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')
    focusable?.focus({ preventScroll: true })
  }, [closeTheLoop, isConnected, reimbursementState, project])

  if (projectLoading || loading || (project && !error && !projectError && visibility?.key !== visibilityKey)) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (projectError || error) {
    return (
      <Box sx={{ maxWidth: 720 }}>
        <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
          <Typography variant="h4" component="h1" gutterBottom>
            We couldn&apos;t load this project
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            Something went wrong while fetching this project. Please try again in a moment.
          </Typography>
          <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center', mb: 2 }}>
            <Button variant="contained" onClick={handleRefresh}>
              Retry
            </Button>
            <Button component={RouterLink} to={listPath} variant="outlined">
              {listLabel}
            </Button>
          </Box>
          <Typography variant="caption" color="text.secondary" component="div">
            {projectError ?? error}
          </Typography>
        </Paper>
      </Box>
    )
  }

  if (operatorHidden) {
    return (
      <Box sx={{ maxWidth: 720 }}>
        <Paper variant="outlined" sx={{ p: 4 }}>
          <Typography variant="h4" component="h1" gutterBottom>
            Not shown on this site
          </Typography>
          <Typography color="text.secondary">
            This operator has hidden this project. The chain record is unchanged, and this page does not offer a way to add money.
          </Typography>
        </Paper>
      </Box>
    )
  }

  if (!project) {
    return (
      <Box sx={{ maxWidth: 720 }}>
        <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
          <Typography variant="h4" component="h1" gutterBottom>
            Project not found
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            This project may not exist on the current network, or the indexer may not have seen it yet.
          </Typography>
          <Button component={RouterLink} to={listPath} variant="contained">
            {listLabel}
          </Button>
        </Paper>
      </Box>
    )
  }

  const status = getProjectStatus(project)
  const fundingCurrency = project.fundingCurrency
  const cardOnrampSupported = fundingCurrency?.kind === 'erc20' && fundingCurrency.symbol.toUpperCase() === 'USDC' && fundingCurrency.decimals === 6
  const showReimbursement = isConnected && status === 'succeeded' && Boolean(reimbursementState)

  const userRefundableTokens = computeUserTokenBalance(address, contributions, refunds)

  const tokenLabels: Record<string, string> = { ...tokenNames }
  if (projectContractAddress) {
    const addr = projectContractAddress.toLowerCase()
    for (const channel of contentChannels) {
      const contract = channel.contracts.find((c) => c.contractAddress.toLowerCase() === addr)
      if (!contract) continue
      for (const item of contract.contentItems) {
        const tokenId = BigInt(hashCanonicalId(item.canonicalId)).toString()
        if (!tokenLabels[tokenId]) {
          const sep = Math.max(item.canonicalId.lastIndexOf(':'), item.canonicalId.lastIndexOf('/'))
          tokenLabels[tokenId] = sep >= 0 ? item.canonicalId.slice(sep + 1) : item.canonicalId
        }
      }
    }
  }

  const projectPath = `/projects/${projectAddress}`
  const leaderboardPath = `${projectPath}/leaderboard`

  if (variant === 'leaderboard') {
    return (
      <Box>
        <Button component={RouterLink} to={projectPath} size="small" sx={{ mb: 2, textTransform: 'none' }}>
          ← Back to project
        </Button>
        <ProjectHeader project={project} metadata={metadata} kind={headerKind} beneficiaryBinding={beneficiaryBinding} ticketDestination={ticketDestination} />
        <Leaderboard
          contributions={contributions}
          refunds={refunds}
          contributionChains={contributionChains}
        />
      </Box>
    )
  }

  return (
    <Box>
      <ProjectHeader project={project} metadata={metadata} kind={headerKind} beneficiaryBinding={beneficiaryBinding} ticketDestination={ticketDestination} />
      {projectContractAddress && <PendingProjectSpends primaryMarket={projectContractAddress} currency={fundingCurrency} />}

      {projectContractAddress && disavowedProjects.has(projectContractAddress.toLowerCase()) && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          The named beneficiary has disavowed this project. It is still onchain:
          authorship and funding conditions are unchanged. Disavowal does not
          claim or return the funds. Discovery
          surfaces stop promoting it.
        </Alert>
      )}

      {metadataWarning && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          {metadataWarning}
        </Alert>
      )}

      {(status === 'active' || (status === 'succeeded' && reimbursementState?.potState === 'open')) && tokens.length > 0 && (isConnected || cardOnrampSupported) && (
        <BuyTokensSection
          project={project}
          tokens={tokens}
          address={address}
          onProjectRefresh={handleRefresh}
          tokenImages={tokenImages}
          tokenLabels={tokenLabels}
          preferredMoneySourceKey={preferredMoneySourceKey}
          donationOnly={status === 'succeeded'}
        />
      )}

      {!isConnected && status === 'active' && !(tokens.length > 0 && cardOnrampSupported) && (
        <ContributionPreviewPanel tokens={tokens} tokenImages={tokenImages} tokenLabels={tokenLabels} />
      )}

      {isConnected && status === 'active' && tokens.length === 0 && (
        <Alert severity="info" sx={{ mb: 3 }}>
          This project is still funding, but no giving options are indexed yet. Check back after the project creator finishes setup or after the indexer catches up.
        </Alert>
      )}

      {isConnected && status === 'refunding' && userRefundableTokens.length === 0 && (
        <Alert severity="info" sx={{ mb: 3 }}>
          This project missed its goal and is in refund mode, but this wallet has no refundable tokens left for it.
        </Alert>
      )}

      {isConnected && status === 'refunding' && userRefundableTokens.length > 0 && (
        <RefundSection
          project={project}
          contributions={contributions}
          refunds={refunds}
          address={address}
          onRefresh={handleRefresh}
        />
      )}

      {showReimbursement && reimbursementState && (
        <ReimbursementSection
          project={project}
          projectState={reimbursementState}
          contributorState={contributorReimbursementState ?? undefined}
          address={address}
          onRefresh={handleRefresh}
        />
      )}

      {!isContentProject && projectContractAddress && (
        <WorkProposalSection projectAddress={projectContractAddress as `0x${string}`} address={address} onRefresh={handleRefresh} />
      )}

      {beneficiaryBinding.status !== 'mismatch' && projectContractAddress && (
        <BeneficiaryProceedsSection
          projectAddress={projectContractAddress as `0x${string}`}
          address={address}
          succeeded={status === 'succeeded'}
          hasBeneficiaryId={beneficiaryBinding.status !== 'none'}
          potState={reimbursementState?.potState}
          redeemableAmount={contributorReimbursementState?.redeemableAmount}
          onRefresh={handleRefresh}
        />
      )}

      {beneficiaryBinding.status !== 'none' && beneficiaryBinding.status !== 'mismatch' && (
        <WebsiteClaimSection
          domain={beneficiaryBinding.domain}
          projectAddress={projectContractAddress ? projectContractAddress as `0x${string}` : undefined}
          claimDeadline={claimDeadline}
        />
      )}
      {beneficiaryBinding.status === 'mismatch' && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          Project metadata names {beneficiaryBinding.domain}, but this contract does not store that beneficiary id.
          Claim and withdrawal actions for that name are hidden.
        </Alert>
      )}

      <Leaderboard
        contributions={contributions}
        refunds={refunds}
        contributionChains={contributionChains}
        embedded
        limit={3}
        fullPageTo={leaderboardPath}
      />

      {projectContractAddress && (
        <>
          <AlignmentAttestationsSection projectAddress={projectContractAddress} initialStatementCid={causeCid} statementRoutePrefix={statementRoutePrefix} />
          <ContentFundingProjectSection projectAddress={projectContractAddress} />
          <Paper sx={{ p: 2, mb: 2 }}>
            <Typography variant="h6" component="h2" gutterBottom>Work items</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              A project can fund several items. Each item can have one active request for its beneficiary in this registry, and a successful request is not funded again. Different beneficiaries can use the same local id. Failed attempts stay in the history.
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 2 }}>
              {(metadata?.workItems && metadata.workItems.length > 0
                ? metadata.workItems
                : [{ id: `project:${projectContractAddress.toLowerCase()}` }]
              ).map((item) => (
                <li key={item.id}>
                  <Typography variant="body2">{item.description || item.id}</Typography>
                  {item.description ? (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{item.id}</Typography>
                  ) : null}
                </li>
              ))}
            </Box>
          </Paper>
        </>
      )}
    </Box>
  )
}
