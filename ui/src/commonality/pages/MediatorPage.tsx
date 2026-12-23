import { Paper, Stack, Typography } from '@mui/material'
import { useParams } from 'react-router-dom'
import { ClusterMediatorOptIn } from '../components/ClusterMediatorOptIn'

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

/** Opt in to a mediator address. Sets are opened by their own links; this page does not crawl them. */
export function MediatorPage() {
  const params = useParams<{ address: string }>()
  const address = params.address?.toLowerCase()
  if (!address || !/^0x[0-9a-f]{40}$/.test(address)) {
    return <Typography color="text.secondary">That is not a mediator address.</Typography>
  }

  return (
    <Stack spacing={2.5}>
      <Stack spacing={0.5}>
        <Typography variant="overline" sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main' }}>
          Mediator
        </Typography>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 800 }}>{shortAddress(address)}</Typography>
        <Typography variant="body2" color="text.secondary">{address}</Typography>
      </Stack>
      <ClusterMediatorOptIn
        fields={{
          mediatorAddress: address as `0x${string}`,
          mediatorName: shortAddress(address),
          mediatorNote: 'Suggests modified wordings. Signing stays your choice.',
        }}
      />
      <Paper elevation={0} sx={{ p: 2, borderRadius: 2, border: '1px solid', borderColor: 'divider' }}>
        <Typography variant="body2" color="text.secondary">
          A bridge set is a link you already have (`/bridges/{address}/…`). This page does not list them.
        </Typography>
      </Paper>
    </Stack>
  )
}
