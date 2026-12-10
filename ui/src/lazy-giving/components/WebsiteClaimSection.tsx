import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material'
import { useAccount, usePublicClient } from 'wagmi'
import { isAddress, keccak256, stringToHex } from 'viem'
import { BeneficiaryEscrowAbi, BeneficiaryRegistryAbi } from '@commonality/sdk/abis'
import {
  disavowProject,
  hashBeneficiaryId,
  releaseBeneficiaryControl,
  rotatePayoutAddress,
  withdrawProjectDisavowal,
  type BeneficiaryState,
} from '@commonality/sdk/content-funding'
import { ClaimFlowModal } from '../../content-funding'
import { getRuntimeConfigValue, humanizeTxError, useWriteClients } from '../../shared'
import { beneficiaryStateFromUint } from './websiteBeneficiaryClaim'

type WebsiteClaimSectionProps = {
  domain: string
  claimDeadline?: bigint
  /** When set, the payout wallet can disavow this particular project. */
  projectAddress?: `0x${string}`
}

export function WebsiteClaimSection({ domain, projectAddress, claimDeadline }: WebsiteClaimSectionProps) {
  const { address, isConnected } = useAccount()
  const publicClient = usePublicClient()
  const writeClients = useWriteClients(address)
  const [claimOpen, setClaimOpen] = useState(false)
  const [escrowBalance, setEscrowBalance] = useState(0n)
  const [beneficiaryState, setBeneficiaryState] = useState<BeneficiaryState>('unclaimed')
  const [payoutAddress, setPayoutAddress] = useState<string | null>(null)
  const [newPayoutAddress, setNewPayoutAddress] = useState('')
  const [rotating, setRotating] = useState(false)
  const [rotateError, setRotateError] = useState<string | null>(null)
  const [rotateSuccess, setRotateSuccess] = useState<string | null>(null)
  const [releasing, setReleasing] = useState(false)
  const [releaseError, setReleaseError] = useState<string | null>(null)
  const [releaseSuccess, setReleaseSuccess] = useState<string | null>(null)
  const [projectDisavowed, setProjectDisavowed] = useState(false)
  const [disavowing, setDisavowing] = useState(false)
  const [disavowError, setDisavowError] = useState<string | null>(null)
  const [disavowSuccess, setDisavowSuccess] = useState<string | null>(null)
  const [withdrawableAt, setWithdrawableAt] = useState<number | undefined>(undefined)
  const [waitingPeriod, setWaitingPeriod] = useState<bigint | undefined>(undefined)
  const [withdrawLocked, setWithdrawLocked] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const beneficiaryId = useMemo(() => hashBeneficiaryId('dns', domain), [domain])
  const registryAddress = getRuntimeConfigValue('VITE_BENEFICIARY_REGISTRY_ADDRESS') as `0x${string}` | undefined
  const escrowAddress = getRuntimeConfigValue('VITE_BENEFICIARY_ESCROW_ADDRESS') as `0x${string}` | undefined
  const paymentToken = getRuntimeConfigValue('VITE_PAYMENT_TOKEN_ADDRESS') as `0x${string}` | undefined

  const reload = async () => {
    if (!publicClient || !registryAddress || !escrowAddress || !paymentToken) return
    try {
      setLoadError(null)
      const [state, balance, payout] = await Promise.all([
        publicClient.readContract({
          address: registryAddress,
          abi: BeneficiaryRegistryAbi,
          functionName: 'beneficiaryState',
          args: [beneficiaryId],
        }) as Promise<number>,
        publicClient.readContract({
          address: escrowAddress,
          abi: BeneficiaryEscrowAbi,
          functionName: 'balance',
          args: [beneficiaryId, paymentToken],
        }) as Promise<bigint>,
        publicClient.readContract({
          address: registryAddress,
          abi: BeneficiaryRegistryAbi,
          functionName: 'payoutAddress',
          args: [beneficiaryId],
        }) as Promise<string>,
      ])
      setBeneficiaryState(beneficiaryStateFromUint(Number(state)))
      setEscrowBalance(balance)
      setPayoutAddress(Number(state) > 0 ? payout : null)
      if (projectAddress) {
        const disavowed = await publicClient.readContract({
          address: registryAddress,
          abi: BeneficiaryRegistryAbi,
          functionName: 'isProjectDisavowed',
          args: [beneficiaryId, projectAddress],
        }) as boolean
        setProjectDisavowed(Boolean(disavowed))
      } else {
        setProjectDisavowed(false)
      }
      if (Number(state) > 0) {
        const at = await publicClient.readContract({
          address: registryAddress,
          abi: BeneficiaryRegistryAbi,
          functionName: 'claimWithdrawableAt',
          args: [beneficiaryId],
        }) as bigint
        const atNumber = Number(at)
        setWithdrawableAt(atNumber)
        setWithdrawLocked(atNumber * 1000 > Date.now())
      } else {
        setWithdrawableAt(undefined)
        setWithdrawLocked(false)
        setPayoutAddress(null)
        if (claimDeadline !== undefined) {
          setWaitingPeriod(await publicClient.readContract({
            address: registryAddress,
            abi: BeneficiaryRegistryAbi,
            functionName: 'namespaceClaimWaitingPeriod',
            args: [keccak256(stringToHex('dns'))],
          }))
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load beneficiary claim state')
    }
  }

  useEffect(() => {
    void reload()
    // Reload on identity/client change; reload closes over those values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicClient, registryAddress, escrowAddress, beneficiaryId, projectAddress, claimDeadline])

  const isPayoutWallet = Boolean(
    address
    && payoutAddress
    && address.toLowerCase() === payoutAddress.toLowerCase(),
  )

  const canRotate = Boolean(
    isPayoutWallet
    && beneficiaryState !== 'unclaimed'
    && writeClients
    && registryAddress,
  )

  const canRelease = Boolean(
    isPayoutWallet
    && beneficiaryState === 'beneficiary-controlled'
    && writeClients
    && registryAddress,
  )

  const canDisavow = Boolean(
    isPayoutWallet
    && beneficiaryState !== 'unclaimed'
    && writeClients
    && registryAddress
    && projectAddress,
  )

  const handleRotate = async () => {
    if (!writeClients || !registryAddress) return
    const next = newPayoutAddress.trim()
    if (!isAddress(next)) {
      setRotateError('Enter a valid Ethereum address')
      return
    }
    try {
      setRotating(true)
      setRotateError(null)
      setRotateSuccess(null)
      await rotatePayoutAddress(
        writeClients,
        { address: registryAddress, abi: BeneficiaryRegistryAbi },
        beneficiaryId,
        next,
      )
      setRotateSuccess(`Payout address updated to ${next}`)
      setNewPayoutAddress('')
      await reload()
    } catch (err) {
      setRotateError(humanizeTxError(err, 'Could not rotate payout address'))
    } finally {
      setRotating(false)
    }
  }

  const handleDisavowToggle = async () => {
    if (!writeClients || !registryAddress || !projectAddress) return
    try {
      setDisavowing(true)
      setDisavowError(null)
      setDisavowSuccess(null)
      if (projectDisavowed) {
        await withdrawProjectDisavowal(
          writeClients,
          { address: registryAddress, abi: BeneficiaryRegistryAbi },
          beneficiaryId,
          projectAddress,
        )
        setDisavowSuccess('Disavowal withdrawn. That is not an endorsement of this project.')
      } else {
        await disavowProject(
          writeClients,
          { address: registryAddress, abi: BeneficiaryRegistryAbi },
          beneficiaryId,
          projectAddress,
        )
        setDisavowSuccess('This project is disavowed. Escrow and authorship are unchanged.')
      }
      await reload()
    } catch (err) {
      setDisavowError(humanizeTxError(err, 'Could not update project disavowal'))
    } finally {
      setDisavowing(false)
    }
  }

  const handleRelease = async () => {
    if (!writeClients || !registryAddress) return
    try {
      setReleasing(true)
      setReleaseError(null)
      setReleaseSuccess(null)
      await releaseBeneficiaryControl(
        writeClients,
        { address: registryAddress, abi: BeneficiaryRegistryAbi },
        beneficiaryId,
      )
      setReleaseSuccess('Third-party proposals are open again. Existing projects are unchanged.')
      await reload()
    } catch (err) {
      setReleaseError(humanizeTxError(err, 'Could not reopen third-party proposals'))
    } finally {
      setReleasing(false)
    }
  }

  if (!registryAddress || !escrowAddress) return null

  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Stack spacing={1.5}>
        <Typography variant="overline" sx={{ letterSpacing: '0.12em', fontWeight: 700 }}>
          Claim this website
        </Typography>
        <Typography variant="h6">{domain}</Typography>
        <Typography color="text.secondary">
          Publish https://{domain}/.well-known/commonality-claim.json, or the same JSON as a TXT
          record at _commonality.{domain}, to bind a payout wallet. The first claim is publicly
          visible before escrow can be withdrawn.
        </Typography>
        {loadError && <Alert severity="warning">{loadError}</Alert>}
        {claimDeadline !== undefined && (
          <Alert severity={withdrawableAt !== undefined && withdrawableAt >= Number(claimDeadline) ? 'warning' : 'info'}>
            Claim this project before {new Date(Number(claimDeadline) * 1000).toLocaleString()}.
            {withdrawableAt !== undefined
              ? withdrawableAt >= Number(claimDeadline)
                ? ' The waiting period does not end before the claim deadline.'
                : ` The registry allows claims starting ${new Date(withdrawableAt * 1000).toLocaleString()}.`
              : waitingPeriod !== undefined
                ? ` Verify before ${new Date(Number(claimDeadline - waitingPeriod) * 1000).toLocaleString()} to leave time for the required wait.`
                : ' Verify early enough for the required wait to finish before the deadline.'}
          </Alert>
        )}
        {payoutAddress && (
          <Typography color="text.secondary">
            Current payout wallet: {payoutAddress}
          </Typography>
        )}
        {isConnected ? (
          <Button variant="contained" onClick={() => setClaimOpen(true)}>
            Claim {domain}
          </Button>
        ) : (
          <Alert severity="info">Log in to start the claim.</Alert>
        )}
        {canRelease && (
          <Stack spacing={1}>
            <Typography variant="subtitle2">Third-party proposals</Typography>
            <Typography variant="body2" color="text.secondary">
              Future project creation is restricted to this payout wallet. Existing
              projects keep their original authorship and escrow. Reopening does not
              endorse those projects.
            </Typography>
            <Button
              variant="outlined"
              onClick={() => { void handleRelease() }}
              disabled={releasing}
            >
              {releasing ? 'Reopening…' : 'Reopen third-party proposals'}
            </Button>
            {releaseError && <Alert severity="error">{releaseError}</Alert>}
            {releaseSuccess && <Alert severity="success">{releaseSuccess}</Alert>}
          </Stack>
        )}
        {canDisavow && (
          <Stack spacing={1}>
            <Typography variant="subtitle2">This project</Typography>
            <Typography variant="body2" color="text.secondary">
              Disavowal tells people this proposal is not yours. It does not
              cancel the contract, rewrite authorship, or change escrow.
              Withdrawing a disavowal is not an endorsement.
            </Typography>
            <Button
              variant="outlined"
              color={projectDisavowed ? 'inherit' : 'warning'}
              onClick={() => { void handleDisavowToggle() }}
              disabled={disavowing}
            >
              {disavowing
                ? 'Updating…'
                : projectDisavowed
                  ? 'Withdraw disavowal of this project'
                  : 'Disavow this project'}
            </Button>
            {disavowError && <Alert severity="error">{disavowError}</Alert>}
            {disavowSuccess && <Alert severity="success">{disavowSuccess}</Alert>}
          </Stack>
        )}
        {canRotate && (
          <Stack spacing={1}>
            <Typography variant="subtitle2">Rotate payout address</Typography>
            <Typography variant="body2" color="text.secondary">
              Only this wallet can authorize a replacement. A new website proof
              cannot redirect established funds by itself.
            </Typography>
            <TextField
              label="New payout address"
              value={newPayoutAddress}
              onChange={(event) => setNewPayoutAddress(event.target.value)}
              size="small"
            />
            <Button
              variant="outlined"
              onClick={() => { void handleRotate() }}
              disabled={rotating}
            >
              {rotating ? 'Updating…' : 'Update payout address'}
            </Button>
            {rotateError && <Alert severity="error">{rotateError}</Alert>}
            {rotateSuccess && <Alert severity="success">{rotateSuccess}</Alert>}
          </Stack>
        )}
      </Stack>
      {address && (
        <ClaimFlowModal
          open={claimOpen}
          onClose={() => setClaimOpen(false)}
          channelDisplayName={domain}
          channelId={`dns:${domain}`}
          platform="dns"
          handle={domain}
          claimantAddress={address}
          escrowBalance={escrowBalance}
          channelState={beneficiaryState}
          includeTakeControl
          withdrawableAt={withdrawableAt}
          withdrawLocked={withdrawLocked}
          onSuccess={() => { void reload() }}
        />
      )}
    </Paper>
  )
}
