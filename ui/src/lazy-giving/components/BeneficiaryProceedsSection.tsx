import { Alert, Button, Paper, Stack, Typography } from '@mui/material'
import { useState } from 'react'
import {
  type ProjectReimbursementState,
  claimIdentityProceeds,
  noteIdentityProceedsSuccess,
  reclaimUnclaimedProceeds,
  refuseIdentityProceeds,
} from '@commonality/sdk/lazy-giving'
import { useWriteClients } from '../../shared'

export function BeneficiaryProceedsSection({
  projectAddress,
  address,
  succeeded,
  hasBeneficiaryId,
  potState,
  redeemableAmount,
  onRefresh,
}: {
  projectAddress: `0x${string}`
  address: string | undefined
  succeeded: boolean
  hasBeneficiaryId: boolean
  potState?: ProjectReimbursementState['potState']
  redeemableAmount?: string
  onRefresh: () => void
}) {
  const writeClients = useWriteClients(address)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const closed = potState === 'claimed' || potState === 'released' || potState === 'failed'
  const canRedeem = potState === undefined || (potState === 'released' && BigInt(redeemableAmount ?? '0') > 0n)

  const run = async (label: string, action: () => Promise<unknown>, success: string) => {
    if (!writeClients || !address) return
    try {
      setPending(label)
      setError(null)
      setNotice(null)
      await action()
      setNotice(success)
      onRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction failed')
    } finally {
      setPending(null)
    }
  }

  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Typography variant="h5" component="h2" gutterBottom>
        Project proceeds
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        This project holds its own funds until the recipient claims or refuses them.{' '}
        {hasBeneficiaryId
          ? 'For an unclaimed name, the current verified payout address can do that. For a name already verified when this project was created, the payout address was fixed at creation.'
          : 'The recipient address chosen when this project was created can do that.'}{' '}
        If the recipient refuses after success, or the claim window expires, holders can redeem their remaining principal.
        Reimbursement already earned remains separately withdrawable.
      </Typography>
      {potState !== undefined && <Alert severity="warning" sx={{ mb: 2 }}>Taking these funds closes donations to you for this project; later payments can only reimburse scouts.</Alert>}
      {succeeded && (
        <Button
          sx={{ mb: 2 }}
          variant="outlined"
          disabled={!address || pending !== null || closed}
          onClick={() => run(
            'note',
            () => noteIdentityProceedsSuccess(writeClients!, projectAddress),
            'Success noted. The unclaimed window has started.',
          )}
        >
          {pending === 'note' ? 'Noting...' : 'Note success and start the unclaimed window'}
        </Button>
      )}
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
        <Button
          variant="contained"
          disabled={!address || pending !== null || closed}
          onClick={() => run(
            'claim',
            () => claimIdentityProceeds(writeClients!, projectAddress),
            'This project was claimed. No other project was moved.',
          )}
        >
          {pending === 'claim' ? 'Claiming...' : 'Claim this project'}
        </Button>
        <Button
          variant="outlined"
          color="warning"
          disabled={!address || pending !== null || closed}
          onClick={() => run(
            'refuse',
            () => refuseIdentityProceeds(writeClients!, projectAddress),
            'This project was refused. Contributors can take back what this project owes them.',
          )}
        >
          {pending === 'refuse' ? 'Refusing...' : 'Refuse this project'}
        </Button>
        <Button
          variant="text"
          disabled={!address || pending !== null || !canRedeem}
          onClick={() => run(
            'reclaim',
            () => reclaimUnclaimedProceeds(writeClients!, projectAddress),
            'Your remaining redeemable principal was returned.',
          )}
        >
          {pending === 'reclaim' ? 'Returning...' : potState === undefined ? 'Take back what I paid' : 'Take back remaining principal'}
        </Button>
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {notice && <Alert severity="success" sx={{ mt: 2 }}>{notice}</Alert>}
    </Paper>
  )
}
