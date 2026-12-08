import { useEffect, useState } from 'react'
import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material'
import { usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { DelegatableNotesAbi } from '@commonality/sdk/abis'
import { setSpendDelay } from '@commonality/sdk/delegation'
import { useWriteClients } from '../../shared'
import { hoursInputToSeconds, secondsToHourInput } from '../spendClass'

export function SpendPolicyPanel({
  noteId,
  contractAddress,
  onChanged,
  receipt = false,
}: {
  noteId: bigint
  contractAddress: Address
  onChanged?: () => Promise<void>
  /** Edits here follow a refund of this receipt. They do not change the unspent remainder. */
  receipt?: boolean
}) {
  const publicClient = usePublicClient()
  const clients = useWriteClients()
  const [delayHours, setDelayHours] = useState('0')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!publicClient) return
    let cancelled = false
    ;(async () => {
      const delay = await publicClient.readContract({
        address: contractAddress,
        abi: DelegatableNotesAbi,
        functionName: 'spendPolicies',
        args: [noteId],
      })
      if (cancelled) return
      setDelayHours(secondsToHourInput(delay))
    })().catch(() => {
      if (!cancelled) setError('Could not read the spend delay')
    })
    return () => { cancelled = true }
  }, [publicClient, contractAddress, noteId, busy])

  async function saveDelay() {
    if (!clients) return
    const delay = hoursInputToSeconds(delayHours.trim() === '' ? '0' : delayHours)
    if (delay === null) {
      setError('Enter the wait in hours, or leave it empty for none')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const hash = await setSpendDelay(clients, { address: contractAddress, abi: DelegatableNotesAbi }, { noteId, delay })
      const receipt = await clients.publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('The spend delay update reverted')
      await onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the delay')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Paper sx={{ p: 2, mb: 3 }}>
      <Typography variant="subtitle2" gutterBottom>Wait before a spend completes</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        A delegate waits this long, and you can cancel until the spend completes. A spend already scheduled keeps the deadline it was given.
        {receipt ? ' A refund of this receipt comes back under this wait. The unspent fund is separate.' : ''}
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField size="small" label="Wait (hours)" value={delayHours} onChange={(event) => setDelayHours(event.target.value)} helperText="Empty means no wait. Zero pays immediately, and you cannot cancel it." />
        <Button variant="outlined" disabled={busy} onClick={() => { void saveDelay() }}>Save wait</Button>
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
    </Paper>
  )
}
