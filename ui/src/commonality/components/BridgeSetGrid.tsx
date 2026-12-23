import { Alert, Box, Button, Link, Paper, Stack, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { presentCampaignSummary } from '@ui/shared'
import type { BridgeSetProjection } from '../lib/bridgeSet'
import { statementPath } from '../lib/statementPaths'

export interface CellStats {
  signers: number | null
  funding: string | null
}

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

function StatementLine({
  kicker,
  cid,
  text,
  stats,
}: {
  kicker: string
  cid?: string
  text?: string
  stats?: CellStats
}) {
  if (!cid && !text) return null
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{kicker}</Typography>
      <Typography variant="body2">{presentCampaignSummary(text || cid || '')}</Typography>
      {cid && (
        <Link component={RouterLink} to={statementPath(cid)} variant="caption">
          Open statement
        </Link>
      )}
      {stats && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          {stats.signers === null ? 'Signers…' : `${stats.signers} signer${stats.signers === 1 ? '' : 's'}`}
          {stats.funding ? ` · ${stats.funding}` : ''}
          {cid && (
            <>
              {' · '}
              <Link component={RouterLink} to={`/statement/${encodeURIComponent(cid)}/funding`}>Funding</Link>
            </>
          )}
        </Typography>
      )}
    </Box>
  )
}

export function BridgeSetGrid({
  view,
  texts,
  statsFor,
  linkStatus,
  onStartBoard,
}: {
  view: BridgeSetProjection
  texts: ReadonlyMap<string, string>
  statsFor: (cid: string) => CellStats | undefined
  linkStatus: (fromCid: string, toCid: string) => string | null
  onStartBoard?: (camp: string, cids: string[]) => void
}) {
  return (
    <Stack spacing={2} data-testid="bridge-set-grid">
      <Box sx={{ overflowX: 'auto' }}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: `160px repeat(${Math.max(view.columns.length, 1)}, minmax(220px, 1fr))`,
            gap: 1,
            alignItems: 'stretch',
          }}
        >
          <Box />
          {view.columns.map((column) => (
            <Paper key={column.bridgeCid || column.topic} elevation={0} sx={{ p: 1.5, border: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{column.topic}</Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                Bridge author {shortAddress(column.author)}
              </Typography>
              {column.newerBridge && (
                <Alert severity="warning" sx={{ mt: 1, py: 0 }}>A newer version of this bridge exists.</Alert>
              )}
              {column.missing && (
                <Alert severity="error" sx={{ mt: 1, py: 0 }}>This column’s bridge could not be read.</Alert>
              )}
            </Paper>
          ))}
          {view.camps.map((camp) => (
            <Box key={camp} sx={{ display: 'contents' }}>
              <Stack spacing={1} justifyContent="center">
                <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{camp}</Typography>
                {onStartBoard && (
                  <Button
                    size="small"
                    sx={{ textTransform: 'none', alignSelf: 'flex-start' }}
                    onClick={() => {
                      const cids = view.columns
                        .map((column) => column.cells.find((cell) => cell.camp === camp)?.modifiedCid)
                        .filter((cid): cid is string => Boolean(cid))
                      onStartBoard(camp, cids)
                    }}
                  >
                    Start a cause board from this row
                  </Button>
                )}
              </Stack>
              {view.columns.map((column) => {
                const cell = column.cells.find((item) => item.camp === camp)
                return (
                  <Paper key={`${camp}-${column.bridgeCid}`} data-testid={`bridge-cell-${camp}`} elevation={0} sx={{ p: 1.5, border: '1px solid', borderColor: 'divider' }}>
                    {!cell || cell.empty ? (
                      <Typography variant="body2" color="text.secondary">Empty. Modified wording is often narrower than a whole platform.</Typography>
                    ) : (
                      <Stack spacing={1}>
                        {cell.naturalStale && (
                          <Alert severity="info" sx={{ py: 0 }}>This camp has updated their board since this bridge was written.</Alert>
                        )}
                        <StatementLine
                          kicker="Natural wording"
                          cid={cell.naturalCid}
                          text={cell.naturalCid ? texts.get(cell.naturalCid) : undefined}
                          stats={cell.naturalCid ? statsFor(cell.naturalCid) : undefined}
                        />
                        <StatementLine
                          kicker="Modified wording"
                          cid={cell.modifiedCid}
                          text={cell.modifiedCid ? texts.get(cell.modifiedCid) : undefined}
                          stats={cell.modifiedCid ? statsFor(cell.modifiedCid) : undefined}
                        />
                        {cell.naturalCid && cell.modifiedCid && (
                          <Typography variant="caption" color="text.secondary">
                            Nudge path: natural → modified. {linkStatus(cell.naturalCid, cell.modifiedCid) ?? 'Attester has not confirmed this direction.'}
                          </Typography>
                        )}
                        {cell.modifiedCid && column.commonGround && (
                          <Typography variant="caption" color="text.secondary">
                            Modified → common ground: {linkStatus(cell.modifiedCid, column.commonGround) ?? 'Not confirmed by the attester.'}
                          </Typography>
                        )}
                      </Stack>
                    )}
                  </Paper>
                )
              })}
            </Box>
          ))}
          <Typography variant="caption" sx={{ fontWeight: 700 }}>Common ground</Typography>
          {view.columns.map((column) => (
            <Paper key={`ground-${column.bridgeCid}`} elevation={0} sx={{ p: 1.5, border: '1px solid', borderColor: 'divider' }}>
              {column.commonGround ? (
                <StatementLine
                  kicker="Shared statement"
                  cid={column.commonGround}
                  text={texts.get(column.commonGround)}
                  stats={statsFor(column.commonGround)}
                />
              ) : (
                <Typography variant="body2" color="text.secondary">No common ground pinned.</Typography>
              )}
            </Paper>
          ))}
        </Box>
      </Box>
      <Typography variant="caption" color="text.secondary">
        Counts are per cell and per column. There is no total for the whole set — that would rebundle the issues.
      </Typography>
    </Stack>
  )
}
