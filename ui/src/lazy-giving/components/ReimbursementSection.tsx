import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material'
import type { AssuranceContract, ContributorReimbursementState, Project, ProjectReimbursementState } from '@commonality/sdk/lazy-giving'
import { donateRetroactive, forgoReimbursement, forgoAllReimbursement, withdrawReimbursement } from '@commonality/sdk/lazy-giving'
import { AssuranceContractAbi } from '@commonality/sdk/abis'
import { parseUnits } from 'viem'
import { useState } from 'react'
import { humanizeTxError, useWriteClients } from '../../shared'
import { formatCurrencyAmount } from '../../shared/funding'

interface ReimbursementSectionProps {
  project: Project
  projectState: ProjectReimbursementState
  contributorState?: ContributorReimbursementState
  address: string | undefined
  onRefresh: () => void | Promise<void>
}

export function ReimbursementSection({ project, projectState, contributorState, address, onRefresh }: ReimbursementSectionProps) {
  const writeClients = useWriteClients(address)
  const [donationAmount, setDonationAmount] = useState('')
  const [forgoAmount, setForgoAmount] = useState('')
  const [pending, setPending] = useState<'donate' | 'withdraw' | 'forgo' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const currency = projectState.currency
  const outstanding = BigInt(projectState.outstandingReimbursement)
  const reimbursable = BigInt(contributorState?.reimbursableAmount ?? '0')
  const remainingClaim = BigInt(contributorState?.futureReimbursementClaim ?? '0')
  const reimbursementStarted = BigInt(projectState.totalRetroactiveDonations || '0') > 0n
  const maxForgo = reimbursementStarted ? 0n : remainingClaim
  const closed = projectState.potState === 'released' || projectState.potState === 'failed'
  const claimed = projectState.potState === 'claimed'
  const exposure = BigInt(contributorState?.scoutShares ?? contributorState?.futureReimbursementClaim ?? '0') > 0n
  const contract: AssuranceContract = { address: project.id as `0x${string}`, abi: AssuranceContractAbi }

  const run = async (kind: 'donate' | 'withdraw' | 'forgo', action: () => Promise<unknown>, message: string) => {
    try {
      setPending(kind)
      setError(null)
      setSuccess(null)
      await action()
      setSuccess(message)
      setDonationAmount('')
      setForgoAmount('')
      await onRefresh()
    } catch (cause) {
      setError(humanizeTxError(cause, 'The reimbursement transaction failed'))
    } finally {
      setPending(null)
    }
  }

  const handleDonate = async () => {
    if (!writeClients) return
    let amount: bigint
    try { amount = parseUnits(donationAmount, currency.decimals) } catch { setError('Enter a valid donation amount.'); return }
    if (amount <= 0n || amount > outstanding) { setError(`Enter an amount no greater than ${formatCurrencyAmount(outstanding, currency)}.`); return }
    await run('donate', () => donateRetroactive(writeClients, contract, amount, { requirePotOpen: !claimed }), 'Donation sent. Early contributors can now claim their pro-rata reimbursement.')
  }

  const handleForgo = async () => {
    if (!writeClients) return
    let amount: bigint
    try { amount = parseUnits(forgoAmount, currency.decimals) } catch { setError('Enter a valid amount to forgo.'); return }
    if (amount <= 0n || amount > maxForgo) { setError(`Enter an amount no greater than ${formatCurrencyAmount(maxForgo, currency)}.`); return }
    await run('forgo', () => forgoReimbursement(writeClients, contract, amount), 'Reimbursement permanently forgone. Your recognition receipt is unchanged.')
  }

  return (
    <Paper id="close-the-loop" sx={{ p: 3, mb: 3 }}>
      <Typography variant="h5" component="h2" gutterBottom>Close the loop</Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Early contributors are still out {formatCurrencyAmount(outstanding, currency)}. Donate to reimburse them pro-rata, at cost, so they can fund the next project.
      </Typography>
      {projectState.accountingVersion === 2 && <Alert severity="info" sx={{ mb: 2 }}>
        This payment reimburses early backers; it does not go to the creator.
        {claimed ? ' The creator has claimed the project funds. This reimbursement is an irrevocable donation.' : ' To give money to the creator, use the normal donation above.'}
        {currency.decimals < 6 ? ' Rounding is in the payment token’s smallest units and can cause a material loss for small contributions.' : ''}
      </Alert>}
      {outstanding > 0n && !closed ? (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 2 }}>
          <TextField label={`Donation (${currency.symbol})`} value={donationAmount} onChange={(event) => setDonationAmount(event.target.value)} size="small" />
          <Button variant="contained" onClick={handleDonate} disabled={!writeClients || pending !== null || !donationAmount}>Donate to close the loop</Button>
        </Stack>
      ) : <Alert severity="info" sx={{ mb: 2 }}>No further scout reimbursement is available.</Alert>}

      {contributorState && (exposure || reimbursable > 0n) && (
        <Stack spacing={1} sx={{ mt: 2, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
          <Typography variant="h6">Your scout reimbursement</Typography>
          <Typography variant="body2">Available now: {formatCurrencyAmount(reimbursable, currency)} · Future claim: {formatCurrencyAmount(remainingClaim, currency)}</Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <Button variant="outlined" onClick={() => writeClients && run('withdraw', () => withdrawReimbursement(writeClients, contract), 'Reimbursement withdrawn.')} disabled={!writeClients || reimbursable === 0n || pending !== null}>Withdraw reimbursement</Button>
            {reimbursementStarted && <Alert severity="info">Reimbursement has started, so scout shares are fixed. You can still withdraw what you have earned.</Alert>}
            {!claimed && !reimbursementStarted && <>
            <TextField label={`Amount to forgo (${currency.symbol})`} value={forgoAmount} onChange={(event) => setForgoAmount(event.target.value)} size="small" disabled={maxForgo === 0n} />
            <Button color="inherit" onClick={handleForgo} disabled={!writeClients || pending !== null || !forgoAmount || maxForgo === 0n || closed}>Forgo reimbursement</Button>
            <Button color="inherit" disabled={!writeClients || pending !== null || !exposure || closed}
              onClick={() => writeClients && run('forgo', () => forgoAllReimbursement(writeClients, contract), 'All future reimbursement forgone.')}>Stop paying me back</Button>
            </>}
          </Stack>
          {!claimed && <Typography variant="caption" color="text.secondary">Forgoing burns only your future claim. Reimbursement already earned and your recognition receipt are unchanged.</Typography>}
        </Stack>
      )}
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mt: 2 }}>{success}</Alert>}
    </Paper>
  )
}
