import { useState, useMemo } from 'react'
import { useAccount } from 'wagmi'
import {
  Box,
  Typography,
  Paper,
  CircularProgress,
  Alert,
  Stack,
  Button,
  Divider,
  Card,
  CardContent,
  LinearProgress,
} from '@mui/material'
import WithdrawIcon from '@mui/icons-material/AccountBalanceWallet'
import ControlPointIcon from '@mui/icons-material/ControlPoint'
import GavelIcon from '@mui/icons-material/Gavel'
import { InfoChip } from '../../shared'
import { formatCurrencyAmount } from '../../shared/funding'
import { formatContractFundingTotals } from '../channelTotals'
import { CHANNEL_STATE_TOOLTIPS, CONTRACT_STATUS_TOOLTIPS } from '../chipTooltips'
import { getVetoableContracts, hashCanonicalId, type ChannelWithCanonicalId, type ChannelState } from '@commonality/sdk/content-funding'
import { ETH_CURRENCY, type Currency } from '@commonality/sdk/utils'
import { BeneficiaryRegistryAbi, CreatorAssuranceVetoAbi } from '@commonality/sdk/abis'
import { takeBeneficiaryControl, vetoContract } from '@commonality/sdk/content-funding'
import { claimIdentityProceeds } from '@commonality/sdk/lazy-giving'
import { getChannelDisplayLabels, type ChannelDisplayMetadata } from '../channelDisplay'
import { useContentFundingState } from '../hooks/useContentFundingState'
import { useWriteClients } from '../../shared'

const STATE_LABELS: Record<ChannelState, string> = {
  unclaimed: 'Unclaimed',
  verified: 'Verified',
  'beneficiary-controlled': 'Creator-Controlled',
}

const STATE_COLORS: Record<ChannelState, 'default' | 'warning' | 'success'> = {
  unclaimed: 'default',
  verified: 'warning',
  'beneficiary-controlled': 'success',
}



function getChannelFundingCurrency(channel: ChannelWithCanonicalId): Currency {
  return channel.contracts.find(contract => contract.project)?.project?.fundingCurrency ?? ETH_CURRENCY
}

interface ChannelCardProps {
  channel: ChannelWithCanonicalId
  state: ReturnType<typeof useContentFundingState>['state']
  projects: ReturnType<typeof useContentFundingState>['projects']
  onWithdraw: () => void
  onTakeControl: () => void
  onVeto: (contractAddress: string) => void
  withdrawing: boolean
  takingControl: boolean
  vetoing: string | null
  displayMetadata?: ChannelDisplayMetadata
}

function ChannelCard({ channel, state, projects, onWithdraw, onTakeControl, onVeto, withdrawing, takingControl, vetoing, displayMetadata }: ChannelCardProps) {
  const canonicalId = channel.canonicalChannelId
  const displayLabels = getChannelDisplayLabels(canonicalId, displayMetadata)
  const channelIdBytes32 = canonicalId ? hashCanonicalId(canonicalId) : channel.channel.channelId
  // eslint-disable-next-line react-hooks/purity -- snapshot of current time for deadline math, not used for rendering consistency
  const now = BigInt(Math.floor(Date.now() / 1000))
  const vetoableContracts = state ? getVetoableContracts(state, channelIdBytes32, { now, projects }) : []
  const totalFundingLabel = formatContractFundingTotals(channel.contracts)
  const fundingCurrency = getChannelFundingCurrency(channel)
  const hasEscrowBalance = channel.escrow.balance > 0n

  return (
    <Card>
      <CardContent>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
          <Box>
            <Typography variant="h6" component="h2">
              {displayLabels.primary}
            </Typography>
            {displayLabels.secondary && (
              <Typography variant="caption" color="text.secondary">
                {displayLabels.secondary}
              </Typography>
            )}
          </Box>
          <InfoChip
            label={STATE_LABELS[channel.channel.state]}
            color={STATE_COLORS[channel.channel.state]}
            size="small"
            title={CHANNEL_STATE_TOOLTIPS[channel.channel.state] ?? 'Status of this channel.'}
          />
        </Box>

        <Stack direction="row" spacing={3} sx={{ mb: 2 }}>
          <Box>
            <Typography variant="body2" color="text.secondary">
              Total Funding
            </Typography>
            <Typography variant="body1">
              {totalFundingLabel}
            </Typography>
          </Box>
          <Box>
            <Typography variant="body2" color="text.secondary">
              Legacy shared escrow
            </Typography>
            <Typography variant="body1" color={hasEscrowBalance ? 'warning.main' : 'text.secondary'}>
              {formatCurrencyAmount(channel.escrow.balance, fundingCurrency)}
            </Typography>
          </Box>
          <Box>
            <Typography variant="body2" color="text.secondary">
              Contracts
            </Typography>
            <Typography variant="body1">
              {channel.contracts.length}
            </Typography>
          </Box>
        </Stack>

        {channel.channel.state === 'verified' && channel.channel.owner && (
          <Box sx={{ mb: 2 }}>
            <Button
              variant="contained"
              startIcon={<ControlPointIcon />}
              onClick={onTakeControl}
              disabled={takingControl}
              size="small"
            >
              {takingControl ? 'Taking Control...' : 'Take Control'}
            </Button>
            <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 0.5 }}>
              Take control to decide who may create new contracts. It does not claim a project's funds.
            </Typography>
          </Box>
        )}

        {(channel.channel.state === 'verified' || channel.channel.state === 'beneficiary-controlled') && hasEscrowBalance && (
          <Box sx={{ mb: 2 }}>
            <Button
              variant="contained"
              color="warning"
              startIcon={<WithdrawIcon />}
              onClick={onWithdraw}
              disabled={withdrawing}
              size="small"
            >
              {withdrawing ? 'Claiming...' : 'Claim each project'}
            </Button>
            <Typography variant="caption" display="block" sx={{ mt: 1 }}>
              Claiming closes donations to you for each project. Later payments can only reimburse its early backers.
            </Typography>
          </Box>
        )}

        {vetoableContracts.length > 0 && (
          <Box>
            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" gutterBottom>
              Vetoable Contracts ({vetoableContracts.length})
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              These fan-created contracts are within the 7-day veto window.
            </Typography>
            <Stack spacing={1}>
              {vetoableContracts.map((contract) => (
                <Paper key={contract.contractAddress} variant="outlined" sx={{ p: 1.5 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Box>
                      <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                        {contract.contractAddress.slice(0, 6)}...{contract.contractAddress.slice(-4)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {contract.contentItems.length} content item{contract.contentItems.length !== 1 ? 's' : ''}
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      startIcon={<GavelIcon />}
                      onClick={() => onVeto(contract.contractAddress)}
                      disabled={vetoing === contract.contractAddress}
                      color="error"
                      variant="outlined"
                    >
                      {vetoing === contract.contractAddress ? 'Vetoing...' : 'Veto'}
                    </Button>
                  </Box>
                </Paper>
              ))}
            </Stack>
          </Box>
        )}

        {channel.contracts.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2" gutterBottom>
              All Contracts
            </Typography>
            <Stack spacing={1}>
              {channel.contracts.slice(0, 5).map((contract) => {
                const progress = contract.fundingProgress
                return (
                  <Paper key={contract.contractAddress} variant="outlined" sx={{ p: 1.5 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                      <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                        {contract.contractAddress.slice(0, 6)}...{contract.contractAddress.slice(-4)}
                      </Typography>
                      <InfoChip
                        label={contract.status}
                        size="small"
                        color={contract.status === 'successful' ? 'success' : contract.status === 'active' ? 'primary' : contract.status === 'vetoed' ? 'warning' : 'default'}
                        title={CONTRACT_STATUS_TOOLTIPS[contract.status] ?? 'Status of this funding round.'}
                      />
                    </Box>
                    {progress !== null && (
                      <LinearProgress
                        variant="determinate"
                        value={Math.min(progress * 100, 100)}
                        sx={{ height: 3 }}
                        color={contract.status === 'successful' ? 'success' : 'primary'}
                      />
                    )}
                  </Paper>
                )
              })}
              {channel.contracts.length > 5 && (
                <Typography variant="caption" color="text.secondary">
                  +{channel.contracts.length - 5} more contracts
                </Typography>
              )}
            </Stack>
          </Box>
        )}
      </CardContent>
    </Card>
  )
}

interface CreatorDashboardPageProps {
  title?: string
  description?: string
  connectPrompt?: string
  emptyState?: string
}

export function CreatorDashboardPage({
  title = 'Creator Dashboard',
  description = 'Manage your verified channels, claim or refuse each project, and veto fan-created contracts during the 7-day window.',
  connectPrompt = 'Log in to manage your channels.',
  emptyState = 'You don\'t have any channels yet. Verify a channel to get started.',
}: CreatorDashboardPageProps) {
  const { address, isConnected } = useAccount()
  const writeClients = useWriteClients(address)
  const { state, projects, channels, loading, error: stateError, channelDisplayMetadata = new Map() } = useContentFundingState()

  const [withdrawing, setWithdrawing] = useState(false)
  const [withdrawError, setWithdrawError] = useState<string | null>(null)
  const [takingControl, setTakingControl] = useState(false)
  const [takeControlError, setTakeControlError] = useState<string | null>(null)
  const [vetoing, setVetoing] = useState<string | null>(null)
  const [vetoError, setVetoError] = useState<string | null>(null)

  const myChannels = useMemo(() => {
    if (!address) return []

    return channels.filter(ch => {
      if (ch.channel.owner?.toLowerCase() === address.toLowerCase()) {
        return true
      }
      // Also include verified channels where the connected wallet is the owner (can take control)
      if (ch.channel.state === 'verified' && ch.channel.owner?.toLowerCase() === address.toLowerCase()) {
        return true
      }
      return false
    })
  }, [address, channels])

  const handleWithdraw = async (channel: ChannelWithCanonicalId) => {
    if (!writeClients || !address) return
    const contracts = channel.contracts.map((contract) => contract.contractAddress).filter(Boolean)
    if (contracts.length === 0) {
      setWithdrawError('No projects to claim. Registering this name does not accept funds.')
      return
    }

    try {
      setWithdrawing(true)
      setWithdrawError(null)
      const failures: string[] = []
      for (const contractAddress of contracts) {
        try {
          await claimIdentityProceeds(writeClients, contractAddress as `0x${string}`)
        } catch (err) {
          failures.push(err instanceof Error ? err.message : String(contractAddress))
        }
      }
      if (failures.length === contracts.length) {
        setWithdrawError(failures[0] ?? 'No project could be claimed')
        return
      }
      window.location.reload()
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : 'Failed to claim')
    } finally {
      setWithdrawing(false)
    }
  }

  const handleTakeControl = async (channel: ChannelWithCanonicalId) => {
    if (!writeClients || !address || !channel.canonicalChannelId) return

    const registryAddress = import.meta.env.VITE_BENEFICIARY_REGISTRY_ADDRESS

    if (!registryAddress) {
      setTakeControlError('Channel registry not configured')
      return
    }

    try {
      setTakingControl(true)
      setTakeControlError(null)

      const clients = writeClients!

      const registryContract = {
        address: registryAddress as `0x${string}`,
        abi: BeneficiaryRegistryAbi,
      }

      await takeBeneficiaryControl(clients, registryContract, hashCanonicalId(channel.canonicalChannelId))
      window.location.reload()
    } catch (err) {
      setTakeControlError(err instanceof Error ? err.message : 'Failed to take control')
    } finally {
      setTakingControl(false)
    }
  }

  const handleVeto = async (channel: ChannelWithCanonicalId, contractAddress: string) => {
    if (!writeClients || !address || !channel.canonicalChannelId) return

    const vetoAddress = import.meta.env.VITE_CREATOR_ASSURANCE_VETO_ADDRESS

    if (!vetoAddress) {
      setVetoError('Content veto module not configured')
      return
    }

    try {
      setVetoing(contractAddress)
      setVetoError(null)

      const clients = writeClients!

      const vetoContractInstance = {
        address: vetoAddress as `0x${string}`,
        abi: CreatorAssuranceVetoAbi,
      }

      await vetoContract(clients, vetoContractInstance, contractAddress as `0x${string}`)
      window.location.reload()
    } catch (err) {
      setVetoError(err instanceof Error ? err.message : 'Failed to veto contract')
    } finally {
      setVetoing(null)
    }
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (stateError) {
    return <Alert severity="error">{stateError}</Alert>
  }

  if (!isConnected) {
    return (
      <Box>
        <Typography variant="h4" component="h1" gutterBottom>
          {title}
        </Typography>
        <Alert severity="info">{connectPrompt}</Alert>
      </Box>
    )
  }

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom>
        {title}
      </Typography>

      <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
        {description}
      </Typography>

      {(withdrawError || takeControlError || vetoError) && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {withdrawError || takeControlError || vetoError}
        </Alert>
      )}

      {myChannels.length === 0 ? (
        <Paper sx={{ p: 3, textAlign: 'center' }}>
          <Stack spacing={2} alignItems="center">
            <Typography variant="body1" color="text.secondary">
              {emptyState}
            </Typography>
            <Button component="a" href="/content/new" variant="contained">
              Start a contract for your channel
            </Button>
          </Stack>
        </Paper>
      ) : (
        <Stack spacing={3}>
          {myChannels.map((channel) => (
            <ChannelCard
              key={channel.channel.channelId}
              channel={channel}
              state={state}
              projects={projects}
              onWithdraw={() => handleWithdraw(channel)}
              onTakeControl={() => handleTakeControl(channel)}
              onVeto={(contractAddress) => handleVeto(channel, contractAddress)}
              withdrawing={withdrawing}
              takingControl={takingControl}
              vetoing={vetoing}
              displayMetadata={channel.canonicalChannelId ? channelDisplayMetadata.get(channel.canonicalChannelId) : undefined}
            />
          ))}
        </Stack>
      )}
    </Box>
  )
}
