import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomePage } from './HomePage'

const mocks = vi.hoisted(() => ({
  useAccount: vi.fn(),
  useUserCauses: vi.fn(),
  useUserProjects: vi.fn(),
  useUserStatements: vi.fn(),
  useDonationSummary: vi.fn(),
  useAlignmentTrust: vi.fn(),
}))

vi.mock('wagmi', () => ({ useAccount: mocks.useAccount }))
vi.mock('../hooks/useUserCauses', () => ({ useUserCauses: mocks.useUserCauses }))
vi.mock('../hooks/useUserProjects', () => ({ useUserProjects: mocks.useUserProjects }))
vi.mock('../hooks/useUserStatements', () => ({ useUserStatements: mocks.useUserStatements }))
vi.mock('../hooks/useDonationSummary', () => ({ useDonationSummary: mocks.useDonationSummary }))
vi.mock('../hooks/useAlignmentTrust', () => ({ useAlignmentTrust: mocks.useAlignmentTrust }))
vi.mock('@ui/fundingportals', () => ({
  CauseBoard: ({ statementCids, preview }: { statementCids: string[]; preview?: { fullPageTo: string } }) => (
    <div data-testid="fundable-projects">{statementCids.join(',')}{preview ? `:${preview.fullPageTo}` : ''}</div>
  ),
}))

function renderHome({
  connected = false,
  statements = 0,
  boardCids = null as string[] | null,
  causes = [] as Array<{ id: string; founderAddress?: string; slug?: string; title?: string; planks: [] }>,
} = {}) {
  mocks.useAccount.mockReturnValue({ isConnected: connected, address: connected ? '0xabc' : undefined })
  mocks.useUserCauses.mockReturnValue({ causes, loading: false })
  mocks.useUserProjects.mockReturnValue({
    projects: [{ relations: ['created'] }, { relations: ['contributed'] }],
    loading: false,
  })
  mocks.useUserStatements.mockReturnValue({
    statements: Array.from({ length: statements }, (_, index) => ({ cid: `cid-${index}` })),
    loading: false,
  })
  mocks.useDonationSummary.mockReturnValue({
    activePledgeCount: 1,
    activeNoteCount: 2,
    monthlyPledgedLabel: '50 USDC/month',
    loading: false,
  })
  mocks.useAlignmentTrust.mockReturnValue({
    trustedAlignmentAttesters: undefined,
    showInitialTrustLoad: false,
    alignmentTrustUnavailable: false,
    trustError: null,
  })
  if (boardCids) {
    window.localStorage.setItem('causestarter.personal-funding-board.v1:0xabc', JSON.stringify({ statementCids: boardCids }))
  }
  render(<MemoryRouter><HomePage /></MemoryRouter>)
}

describe('HomePage landing', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('explains arrival to a signed-out visitor without role cards', () => {
    renderHome()
    expect(screen.getByRole('heading', { name: 'There are enough of us. We just couldn’t work together.' })).toBeInTheDocument()
    expect(screen.getByText(/Watching is a separate choice/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'What would you like to do?' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Read the short version' })).toHaveAttribute('href', '/docs')
  })

  it('does not list projects from signed statements until the user watches them', () => {
    renderHome({ connected: true, statements: 3 })
    expect(screen.queryByTestId('fundable-projects')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-watch-setup')).toHaveAttribute('href', '/dashboard')
    expect(screen.getByRole('link', { name: /Signed statements/ })).toHaveTextContent('3 statements')
  })

  it('shows the explicit watch list, activity, and saved boards', () => {
    renderHome({
      connected: true,
      statements: 3,
      boardCids: ['watched'],
      causes: [
        { id: 'saved', founderAddress: '0xdef', slug: 'food', title: 'Local food', planks: [] },
        { id: 'mine', founderAddress: '0xabc', slug: 'mine', title: 'My board', planks: [] },
      ],
    })
    expect(screen.getByTestId('fundable-projects')).toHaveTextContent('watched:/dashboard')
    expect(screen.getByRole('link', { name: 'Local food' })).toHaveAttribute('href', '/cause/0xdef/food')
    expect(screen.queryByRole('link', { name: 'My board' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Notes and pledges/ })).toHaveTextContent('50 USDC/month')
    expect(screen.getByRole('link', { name: /Projects/ })).toHaveAttribute('href', '/work')
  })
})
