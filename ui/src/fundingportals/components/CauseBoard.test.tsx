import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CauseBoard } from './CauseBoard'

vi.mock('react-router-dom', () => {
  function Link({ to, children, ...props }: any) {
    return <a href={to} {...props}>{children}</a>
  }
  return { Link, RouterLink: Link }
})

vi.mock('wagmi', () => ({
  useAccount: vi.fn(),
}))

vi.mock('@commonality/sdk/conceptspace', async () => {
  const actual = await vi.importActual('@commonality/sdk/conceptspace')
  return {
    ...actual,
    getStatementWithContent: vi.fn(),
  }
})

vi.mock('../../shared/hooks/useMachinery', () => ({
  useMachinery: vi.fn(),
}))

vi.mock('../../shared/hooks/useTrustedSet', () => ({
  useTrustedSet: vi.fn(),
}))

vi.mock('../../shared/hooks/useTrustedAttesters', () => ({
  useTrustedAttesters: vi.fn(),
}))

vi.mock('../../shared/hooks/useTrustedContentAttesters', () => ({
  useTrustedContentAttesters: vi.fn(() => []),
}))

vi.mock('../../shared/stores/foldCache', async () => {
  const actual = await vi.importActual<typeof import('../../shared/stores/foldCache')>(
    '../../shared/stores/foldCache',
  )
  return {
    ...actual,
    loadBoardMetricsSnapshot: vi.fn(async () => null),
    saveBoardMetricsSnapshot: vi.fn(async () => {}),
  }
})

vi.mock('../../content-funding', async () => {
  const actual = await vi.importActual<typeof import('../../content-funding')>('../../content-funding')
  return {
    ...actual,
    useContentFundingState: vi.fn(() => ({
      state: null,
      channels: [],
      contentAttestations: new Map(),
      loading: false,
    })),
    useUnmaterializedProspectiveRoundAddresses: () => [],
  }
})

vi.mock('./AlignedProjectsList', () => ({
  AlignedProjectsList: vi.fn(() => <div>Aligned Projects List</div>),
}))

vi.mock('./SuccessfulProjectsTab', () => ({
  SuccessfulProjectsTab: vi.fn(() => <div>Successful Projects Tab</div>),
}))

vi.mock('./AttestAlignmentForm', () => ({
  AttestAlignmentForm: vi.fn(() => <div>Attest Alignment Form</div>),
}))

import { getStatementWithContent } from '@commonality/sdk/conceptspace'
import { loadBoardMetricsSnapshot, useMachinery, useTrustedAttesters, useTrustedSet } from '../../shared'
import { useAccount } from 'wagmi'
import { SuccessfulProjectsTab } from './SuccessfulProjectsTab'

const USER_ADDRESS = '0x1111111111111111111111111111111111111111'

const mockMachinery = {
  eventCacheUrl: 'http://localhost:42069/api',
  contractAddresses: {
    recurringPledges: '0x9999999999999999999999999999999999999999',
    assuranceContractFactory: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  },
} as any

describe('CauseBoard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useAccount).mockReturnValue({ address: USER_ADDRESS } as any)
    vi.mocked(useMachinery).mockReturnValue(mockMachinery)
    vi.mocked(useTrustedSet).mockReturnValue({
      trustedSet: new Set([USER_ADDRESS]),
      isLoading: false,
    } as any)
    vi.mocked(useTrustedAttesters).mockReturnValue([])
    vi.mocked(loadBoardMetricsSnapshot).mockResolvedValue(null)
    vi.mocked(getStatementWithContent).mockResolvedValue({
      statement: { title: 'Live title', excerpt: 'Live excerpt' },
      content: null,
    } as any)
  })

  it('uses the same trust-filtered reimbursement view for previews and full boards', () => {
    render(<CauseBoard statementCid="QmTest" preview={{ open: 'reimbursement', limit: 2, fullPageTo: '/funding' }} />)

    expect(screen.getByText('Successful Projects Tab')).toBeInTheDocument()
    expect(vi.mocked(SuccessfulProjectsTab).mock.calls[0][0]).toMatchObject({
      statementCid: 'QmTest',
      reimbursement: 'outstanding',
      limit: 2,
    })
  })

  it('paints a cached title immediately while the live statement is in flight', async () => {
    vi.mocked(loadBoardMetricsSnapshot).mockResolvedValue({
      snapshotVersion: 1,
      title: 'Cached cause',
      summary: 'From last visit',
      totalRaised: [],
      remainingToThreshold: [],
      totalUnreimbursed: [],
      monthlyPledged: '0',
      projectCount: 4,
    })
    let resolveStatement: (value: unknown) => void = () => {}
    vi.mocked(getStatementWithContent).mockReturnValue(
      new Promise((resolve) => {
        resolveStatement = resolve
      }) as any,
    )

    render(<CauseBoard statementCid="QmTest" />)

    expect(await screen.findByText('Cached cause')).toBeInTheDocument()
    expect(screen.getByTestId('open-money-filter')).toBeInTheDocument()
    expect(screen.getByTestId('trust-network-refresh')).toHaveAttribute(
      'aria-label',
      'Updating this fundable-projects board from the latest events.',
    )

    resolveStatement({
      statement: { title: 'Live title', excerpt: 'Live excerpt' },
      content: null,
    })

    await waitFor(() => {
      expect(screen.getByText('Live title')).toBeInTheDocument()
    })
    expect(screen.queryByRole('tab', { name: 'Not yet funded' })).toBeNull()
  })

  it('lists open funding and reimbursement on the cause board, with closed projects collapsed', async () => {
    render(<CauseBoard statementCid="QmTest" embedded />)

    expect(await screen.findByTestId('open-money-filter')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All open' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Needs funding' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Needs reimbursement' })).toBeInTheDocument()
    expect(screen.getByTestId('closed-projects')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Not yet funded' })).toBeNull()
  })
})
