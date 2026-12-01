import { useEffect, useState } from 'react'
import { Button, Snackbar } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { useAccount } from 'wagmi'
import {
  includeStatementsOnPersonalFundingBoard,
  readPersonalFundingBoard,
} from '../lib/personalFundingBoard'

export function WatchProjectsButton({ statementCids }: { statementCids: string[] }) {
  const { address } = useAccount()
  const cids = [...new Set(statementCids.filter(Boolean))]
  const [watching, setWatching] = useState(false)
  const [justAdded, setJustAdded] = useState(false)

  useEffect(() => {
    const refresh = () => {
      const board = readPersonalFundingBoard(address)
      setWatching(Boolean(address && cids.length > 0 && cids.every((cid) => board?.statementCids.includes(cid))))
    }
    refresh()
    window.addEventListener('causestarter:personal-funding-board', refresh)
    return () => window.removeEventListener('causestarter:personal-funding-board', refresh)
  }, [address, cids.join(',')])

  if (!address) {
    return (
      <Button size="small" component={RouterLink} to="/dashboard" sx={{ textTransform: 'none' }}>
        Watch projects for these
      </Button>
    )
  }

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        disabled={watching || cids.length === 0}
        onClick={() => {
          includeStatementsOnPersonalFundingBoard(address, cids)
          setWatching(true)
          setJustAdded(true)
        }}
        sx={{ textTransform: 'none' }}
      >
        {watching ? 'Watching these projects' : 'Watch projects for these'}
      </Button>
      <Snackbar
        open={justAdded}
        autoHideDuration={2500}
        onClose={() => setJustAdded(false)}
        message="Watching projects for these statements. Signing is unchanged."
      />
    </>
  )
}
