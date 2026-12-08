import { useEffect, useState } from 'react'
import { Alert, Box, Button, Paper, TextField, Typography } from '@mui/material'
import { useParams } from 'react-router-dom'
import { useAccount, usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { RecurringPledgesAbi } from '@commonality/sdk/abis'
import { updatePledgeSpendPolicy } from '@commonality/sdk/delegation'
import { useWriteClients } from '../../shared'
import { hoursInputToSeconds, secondsToHourInput } from '../spendClass'

function pledgeContract() {
  const addr = import.meta.env.VITE_RECURRING_PLEDGES_CONTRACT_ADDRESS
  if (!addr) return null
  return { address: addr as Address, abi: RecurringPledgesAbi }
}

export function PledgePage() {
  const { pledgeId: pledgeIdParam } = useParams()
  const pledgeId = pledgeIdParam && /^\d+$/.test(pledgeIdParam) ? BigInt(pledgeIdParam) : null
  const { address } = useAccount()
  const publicClient = usePublicClient()
  const clients = useWriteClients(address)
  const [owner, setOwner] = useState<Address | null>(null)
  const [active, setActive] = useState(true)
  const [waitHours, setWaitHours] = useState('0')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!publicClient || pledgeId === null) return
    const contract = pledgeContract()
    if (!contract) return
    let cancelled = false
    ;(async () => {
      const pledge = await publicClient.readContract({
        ...contract,
        functionName: 'pledges',
        args: [pledgeId],
      })
      if (cancelled) return
      setOwner(pledge[0])
      setActive(pledge[8])
      setWaitHours(secondsToHourInput(pledge[9]))
      setLoaded(true)
    })().catch(() => {
      if (!cancelled) setError('Could not read this pledge')
    })
    return () => { cancelled = true }
  }, [publicClient, pledgeId, busy])

  if (pledgeId === null) {
    return <Alert severity="error">This pledge link is not valid.</Alert>
  }

  const contract = pledgeContract()
  const canEdit = Boolean(clients && contract && address && owner && address.toLowerCase() === owner.toLowerCase() && active)

  async function saveTemplate() {
    if (!clients || !contract || !canEdit || pledgeId === null) return
    const wait = hoursInputToSeconds(waitHours.trim() === '' ? '0' : waitHours)
    if (wait === null) {
      setError('Enter the wait in hours, or leave it empty for none')
      return
    }
    const spendDelay: bigint = wait
    setBusy(true)
    setError(null)
    try {
      await updatePledgeSpendPolicy(clients, contract, { pledgeId, spendDelay })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this pledge')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom>Monthly pledge #{pledgeId.toString()}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        A save applies to notes minted afterward, not to notes already minted. Change a note that already exists from that note's page.
      </Typography>
      {!contract && <Alert severity="error">Recurring pledges are not configured.</Alert>}
      {loaded && !active && <Alert severity="info" sx={{ mb: 2 }}>This pledge is cancelled. Future notes will not be minted.</Alert>}
      {loaded && address && owner && address.toLowerCase() !== owner.toLowerCase() && (
        <Alert severity="info" sx={{ mb: 2 }}>Only the donor can edit what future notes inherit.</Alert>
      )}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" gutterBottom>Wait before a spend completes</Typography>
        <TextField
          size="small"
          label="Wait (hours)"
          value={waitHours}
          onChange={(event) => setWaitHours(event.target.value)}
          disabled={!canEdit || busy}
          helperText="This is the wait stored on the pledge, not a suggestion. Empty means no wait."
          sx={{ mb: 1 }}
        />
        <Box>
          <Button variant="contained" disabled={!canEdit || busy} onClick={() => { void saveTemplate() }}>Save for future notes</Button>
        </Box>
        {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
      </Paper>
    </Box>
  )
}
