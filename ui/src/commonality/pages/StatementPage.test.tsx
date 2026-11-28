import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCombinatorStatement } from '@commonality/sdk/displayable-documents'
import { StatementPage } from './StatementPage'
import { StatementFundingPage } from './StatementFundingPage'

const getStatementWithContent = vi.fn()
let connectedAddress: `0x${string}` | undefined = '0x1234567890123456789012345678901234567890'
let signedBeliefs: Array<{ cid: string }> = []

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: connectedAddress }),
}))

vi.mock('@commonality/sdk/conceptspace', () => ({
  getStatementWithContent: (...args: unknown[]) => getStatementWithContent(...args),
  getImplicationsTo: async () => [],
  getIndirectSupporters: async () => [],
  getStatement: async () => null,
}))

vi.mock('@ui/shared', () => ({
  useMachinery: () => ({}),
  useTrustedAttesters: () => [],
  StatementImagesSection: () => null,
  getRuntimeConfig: () => ({}),
  loadDisplayDenylist: async () => ({ deniedCids: [], honoredRetractors: [] }),
  isCidDeniedByDisplayDenylist: () => false,
}))

vi.mock('../hooks/useAlignmentTrust', () => ({
  useAlignmentTrust: () => ({ trustedAlignmentAttesters: new Set() }),
}))

vi.mock('../hooks/useUserStatements', () => ({
  useUserStatements: () => ({
    statements: signedBeliefs,
    loading: false,
    connected: Boolean(connectedAddress),
    error: null,
    refresh: vi.fn(),
  }),
}))

vi.mock('../hooks/useViewCounts', () => ({
  useViewCounts: () => ({
    perPlank: new Map(),
    loading: false,
    refresh: vi.fn(),
  }),
}))

vi.mock('../components/SupportButton', () => ({
  SupportButton: () => <button type="button">Sign</button>,
}))

vi.mock('../components/CauseFundingSummary', () => ({
  CauseFundingSummary: () => <div data-testid="funding-summary" />,
}))

vi.mock('@ui/content-funding', () => ({
  StatementSupportingContent: () => <div data-testid="supporting-content" />,
  ContentSubmissionForm: () => <div data-testid="content-submission-form" />,
}))

vi.mock('@ui/fundingportals', () => ({
  CauseBoard: () => <div data-testid="fundable-projects" />,
  CauseLeaderboard: () => <div data-testid="contributor-leaderboard" />,
  VolunteerDiscoverySection: () => <div data-testid="volunteer-discovery" />,
}))

vi.mock('../components/StarterNetworkFilterNotice', () => ({
  StarterNetworkFilterCopy: () => null,
}))

describe('StatementPage combinator operands', () => {
  const operandA = 'bafyoperandaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  const operandB = 'bafyoperandbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
    connectedAddress = '0x1234567890123456789012345678901234567890'
    signedBeliefs = []
  })

  function renderPage(entry = '/statement/stmt123') {
    return render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/statement/:statementCid" element={<StatementPage />} />
          <Route path="/statement/:statementCid/funding" element={<StatementFundingPage />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('shows the combinator statement before operand bodies resolve', async () => {
    const combinatorContent = createCombinatorStatement('all', [operandA, operandB])
    getStatementWithContent.mockImplementation(async (_machinery: unknown, cid: string) => {
      if (cid === 'stmt123') {
        return {
          statement: {
            cid: 'stmt123',
            believerCount: 1,
            title: 'All of these',
          },
          content: combinatorContent,
        }
      }
      return new Promise(() => {})
    })

    renderPage()

    await waitFor(() => {
      expect(screen.getByTestId('combinator-operands')).toBeInTheDocument()
    })
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.getByTestId('combinator-operands')).toHaveTextContent(operandA)
    expect(screen.getByTestId('combinator-operands')).toHaveTextContent(operandB)
  })

  it('shows only the statement side and links to the funding page', async () => {
    const combinatorContent = createCombinatorStatement('all', [operandA, operandB])
    getStatementWithContent.mockImplementation(async (_machinery: unknown, cid: string) => ({
      statement: { cid, believerCount: 1, title: 'Statement' },
      content: cid === 'stmt123' ? combinatorContent : { content: cid },
    }))

    renderPage()

    expect(await screen.findByRole('button', { name: 'Sign' })).toBeInTheDocument()
    expect(screen.queryByTestId('funding-summary')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add to my funding board' })).not.toBeInTheDocument()
    expect(screen.getByTestId('statement-funding-link')).toHaveAttribute('href', '/statement/stmt123/funding')
    expect(screen.queryByTestId('fundable-projects')).not.toBeInTheDocument()
    expect(screen.queryByTestId('contributor-leaderboard')).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Open statement' })[0]).toHaveAttribute(
      'href',
      `/statement/${operandA}`,
    )
  })

  it('adds the statement to the personal funding board without signing it', async () => {
    getStatementWithContent.mockResolvedValue({
      statement: { cid: 'stmt123', believerCount: 1, title: 'Statement' },
      content: { content: 'Fund local work' },
    })

    renderPage('/statement/stmt123/funding')

    const addButton = await screen.findByRole('button', { name: 'Add to my funding board' })
    fireEvent.click(addButton)

    expect(screen.getByRole('button', { name: 'Included in my funding board' })).toBeDisabled()
    expect(screen.getByText('Added to your funding board. Signing remains unchanged.')).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(
      'causestarter.personal-funding-board.v1:0x1234567890123456789012345678901234567890',
    ) ?? 'null')).toEqual({ version: 1, statementCids: ['stmt123'] })
  })

  it('seeds the first funding-board write from signed statements', async () => {
    signedBeliefs = [{ cid: 'signed-a' }, { cid: 'signed-b' }]
    getStatementWithContent.mockResolvedValue({
      statement: { cid: 'stmt123', believerCount: 1, title: 'Statement' },
      content: { content: 'Fund local work' },
    })

    renderPage('/statement/stmt123/funding')

    fireEvent.click(await screen.findByRole('button', { name: 'Add to my funding board' }))

    expect(JSON.parse(window.localStorage.getItem(
      'causestarter.personal-funding-board.v1:0x1234567890123456789012345678901234567890',
    ) ?? 'null')).toEqual({
      version: 1,
      statementCids: ['signed-a', 'signed-b', 'stmt123'],
    })
  })

  it('shows the funding side without signing', async () => {
    getStatementWithContent.mockResolvedValue({
      statement: { cid: 'stmt123', believerCount: 1, title: 'Statement' },
      content: { content: 'Fund local work' },
    })

    renderPage('/statement/stmt123/funding')

    expect(await screen.findByTestId('funding-summary')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign' })).not.toBeInTheDocument()
    expect(screen.getByTestId('fundable-projects')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Show' })).toHaveAttribute('href', '/statement/stmt123/leaderboard')
    expect(screen.getByRole('link', { name: /Statement & signing/ })).toHaveAttribute(
      'href',
      '/statement/stmt123',
    )
  })

  it.each(['?mode=fund', '?section=fundable-projects'])('redirects legacy %s links to the funding page', async (query) => {
    getStatementWithContent.mockResolvedValue({
      statement: { cid: 'stmt123', believerCount: 1, title: 'Statement' },
      content: { content: 'Fund local work' },
    })

    renderPage(`/statement/stmt123${query}`)

    expect(await screen.findByTestId('fundable-projects')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign' })).not.toBeInTheDocument()
  })
})
