import { useState } from 'react'
import { Alert, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'
import { Link as RouterLink, useNavigate } from 'react-router-dom'
import { useAccount } from 'wagmi'
import { ConnectWalletHint } from '../components/ConnectWalletHint'
import { useMachinery, useWriteClients } from '../../shared'
import { normalizeSlug, validateSlug } from '../lib/causeRoster'
import {
  NOT_IN_THIS_SET,
  bridgeSetPath,
  loadBridgeDocument,
  parseBridgeLocator,
  publishBridgeSet,
  resolveHandleCid,
  validateInclusionAgainstBridge,
  type BridgeFields,
  type BridgeInclusion,
} from '../lib/bridgeSet'

interface ColumnDraft {
  id: string
  locator: string
  cid: string
  fields: BridgeFields | null
  campMap: Record<string, string>
  error: string | null
}

function emptyColumn(): ColumnDraft {
  return { id: crypto.randomUUID(), locator: '', cid: '', fields: null, campMap: {}, error: null }
}

export function BridgeSetDraftPage() {
  const machinery = useMachinery()
  const { address, isConnected } = useAccount()
  const writeClients = useWriteClients(address)
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [slug, setSlug] = useState('')
  const [campsText, setCampsText] = useState('left, right')
  const [columns, setColumns] = useState<ColumnDraft[]>([emptyColumn()])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  const camps = campsText.split(',').map((camp) => camp.trim()).filter(Boolean)

  const loadColumn = async (column: ColumnDraft) => {
    const locator = parseBridgeLocator(column.locator)
    if (!locator) {
      setColumns((current) => current.map((item) => item.id === column.id
        ? { ...item, error: 'Paste a bridge page URL, owner/slug, or a content ID.' }
        : item))
      return
    }
    setBusy(true)
    try {
      const cid = locator.cid ?? (locator.owner && locator.slug
        ? await resolveHandleCid(machinery, locator.owner, locator.slug)
        : null)
      if (!cid) throw new Error('No published bridge at that link.')
      const fields = await loadBridgeDocument(machinery, cid)
      if (!fields) throw new Error('That publication is not a sealed bridge.')
      const campMap: Record<string, string> = {}
      fields.camps.forEach((camp, index) => {
        campMap[camp.label] = camps[index] ?? NOT_IN_THIS_SET
      })
      setColumns((current) => current.map((item) => item.id === column.id
        ? { ...item, cid, fields, campMap, error: null }
        : item))
    } catch (error) {
      setColumns((current) => current.map((item) => item.id === column.id
        ? { ...item, error: error instanceof Error ? error.message : String(error) }
        : item))
    } finally {
      setBusy(false)
    }
  }

  const publish = async () => {
    if (!address || !writeClients) {
      setStatus('Connect the mediator wallet first.')
      return
    }
    const setSlug = normalizeSlug(slug || title || 'bridge-set')
    const slugError = validateSlug(setSlug)
    if (slugError) {
      setStatus(slugError)
      return
    }
    const inclusions: BridgeInclusion[] = []
    for (const column of columns) {
      if (!column.fields || !column.cid) {
        setStatus('Load each column before publishing.')
        return
      }
      const inclusion: BridgeInclusion = { bridgeCid: column.cid, campMap: column.campMap }
      if (column.fields.handle) inclusion.sourceHandle = column.fields.handle
      const problem = validateInclusionAgainstBridge(inclusion, column.fields, camps)
      if (problem) {
        setStatus(problem)
        return
      }
      inclusions.push(inclusion)
    }
    setBusy(true)
    setStatus('Publishing the bridge set…')
    try {
      await publishBridgeSet({
        machinery,
        writeClients,
        slug: setSlug,
        fields: {
          title,
          note,
          author: address.toLowerCase() as `0x${string}`,
          camps,
          bridges: inclusions,
        },
      })
      navigate(bridgeSetPath(address.toLowerCase(), setSlug))
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack spacing={2.5} data-testid="bridge-set-draft">
      <Stack spacing={0.75}>
        <Typography variant="overline" sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main' }}>
          Bridge set
        </Typography>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 800 }}>Start a bridge set</Typography>
        <Typography color="text.secondary">
          Columns are bridges, pinned to the exact version you include. Rows are the camps for this set.
          Including someone else’s bridge does not make them an author.
          {' '}
          <RouterLink to="/bridge/triple">Write a new bridge</RouterLink>
          {' '}first if you do not have one to paste.
        </Typography>
      </Stack>
      {!isConnected && <ConnectWalletHint>Connect the wallet that should be named as the author.</ConnectWalletHint>}
      <TextField label="Title" value={title} onChange={(event) => setTitle(event.target.value)} fullWidth />
      <TextField label="Note" value={note} onChange={(event) => setNote(event.target.value)} fullWidth multiline minRows={2} />
      <TextField label="URL slug" value={slug} onChange={(event) => setSlug(event.target.value)} fullWidth helperText="Owner + slug is the handle. The set itself stays pinned to the bridges you include." />
      <TextField label="Camps, comma-separated" value={campsText} onChange={(event) => setCampsText(event.target.value)} fullWidth />
      {columns.map((column, index) => (
        <Paper key={column.id} elevation={0} sx={{ p: 2, border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Column {index + 1}</Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1 }}>
            <TextField
              label="Bridge link or content ID"
              value={column.locator}
              disabled={busy}
              onChange={(event) => setColumns((current) => current.map((item) => item.id === column.id
                ? { ...item, locator: event.target.value, cid: '', fields: null, campMap: {}, error: null }
                : item))}
              fullWidth
              size="small"
            />
            <Button sx={{ textTransform: 'none' }} disabled={busy} onClick={() => void loadColumn(column)}>Load</Button>
          </Stack>
          {column.error && <Alert severity="warning" sx={{ mt: 1 }}>{column.error}</Alert>}
          {column.fields && (
            <Stack spacing={1} sx={{ mt: 1.5 }}>
              <Typography variant="body2">{column.fields.topic} · author {column.fields.author}</Typography>
              {column.fields.camps.map((camp) => (
                <TextField
                  key={camp.label}
                  select
                  size="small"
                  label={`Map “${camp.label}”`}
                  value={column.campMap[camp.label] ?? NOT_IN_THIS_SET}
                  onChange={(event) => setColumns((current) => current.map((item) => item.id === column.id
                    ? { ...item, campMap: { ...item.campMap, [camp.label]: event.target.value } }
                    : item))}
                >
                  {camps.map((setCamp) => <MenuItem key={setCamp} value={setCamp}>{setCamp}</MenuItem>)}
                  <MenuItem value={NOT_IN_THIS_SET}>Not in this set</MenuItem>
                </TextField>
              ))}
            </Stack>
          )}
        </Paper>
      ))}
      <Stack direction="row" spacing={1}>
        <Button sx={{ textTransform: 'none' }} onClick={() => setColumns((current) => [...current, emptyColumn()])}>Add column</Button>
        <Button variant="contained" sx={{ textTransform: 'none' }} disabled={busy} onClick={() => void publish()}>Publish bridge set</Button>
      </Stack>
      {status && <Alert severity="info">{status}</Alert>}
    </Stack>
  )
}
