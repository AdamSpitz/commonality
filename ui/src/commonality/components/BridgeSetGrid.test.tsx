import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { projectSingleBridge } from '../lib/bridgeSet'
import { BridgeSetGrid } from './BridgeSetGrid'

const AUTHOR = `0x${'a'.repeat(40)}` as const

describe('BridgeSetGrid', () => {
  afterEach(() => {
    cleanup()
  })

  it('reports attester status for modified → common ground only, never natural → modified', () => {
    const view = projectSingleBridge({
      topic: 'Cutoff',
      author: AUTHOR,
      commonGround: 'common',
      camps: [{ label: 'left', natural: 'natural', modified: 'modified' }],
    }, 'bridge')
    render(
      <MemoryRouter>
        <BridgeSetGrid
          view={view}
          texts={new Map([['natural', 'What we say'], ['modified', 'What we could sign']])}
          statsFor={() => undefined}
          linkStatus={(from, to) => (from === 'modified' && to === 'common' ? 'Attester confirmed.' : null)}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('What we say')).toBeInTheDocument()
    expect(screen.getByText('What we could sign')).toBeInTheDocument()
    expect(screen.getByText(/Attester confirmed/)).toBeInTheDocument()
    // Natural → modified is where a nudge goes, not an implication claim.
    expect(screen.queryByText(/nudge path|not confirmed/i)).not.toBeInTheDocument()
  })
})
