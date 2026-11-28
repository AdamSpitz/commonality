import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StatementFundingPortalPage } from './StatementFundingPortalPage'

vi.mock('react-router-dom', () => ({
  Link: vi.fn(({ to, children, ...props }: any) => (
    <a href={to} {...props}>
      {children}
    </a>
  )),
  useParams: vi.fn(),
}))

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

vi.mock('@commonality/sdk/delegation', async () => {
  const actual = await vi.importActual('@commonality/sdk/delegation')
  return {
    ...actual,
    getMonthlyPledgedByCause: vi.fn(),
  }
})

vi.mock('@commonality/sdk/fundingportals', async () => {
  const actual = await vi.importActual('@commonality/sdk/fundingportals')
  return {
    ...actual,
    getAllAlignedProjectsForCause: vi.fn(),
    foldAlignedProjectFunding: vi.fn(),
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
  }
})


vi.mock('../components/AlignedProjectsList', () => ({
  AlignedProjectsList: vi.fn(() => <div>Aligned Projects List</div>),
}))

vi.mock('../components/SuccessfulProjectsTab', () => ({
  SuccessfulProjectsTab: vi.fn(({ statementCid, trustedImplicationAttesters }) => (
    <div>
      Successful Projects Tab
      <span data-testid="tab-statement-cid">{statementCid}</span>
      <span data-testid="tab-implication-attesters">
        {trustedImplicationAttesters ? Array.from(trustedImplicationAttesters).join(',') : 'undefined'}
      </span>
    </div>
  )),
}))

vi.mock('../components/AttestAlignmentForm', () => ({
  AttestAlignmentForm: vi.fn(() => <div>Attest Alignment Form</div>),
}))


import { useParams } from 'react-router-dom'
import { useAccount } from 'wagmi'
import { getStatementWithContent } from '@commonality/sdk/conceptspace'
import { useMachinery } from '../../shared'
import { useTrustedSet } from '../../shared'
import { useTrustedAttesters } from '../../shared'
import { AlignedProjectsList } from '../components/AlignedProjectsList'
import { SuccessfulProjectsTab } from '../components/SuccessfulProjectsTab'

const STATEMENT_CID = 'bafysubjectivstatement'
const USER_ADDRESS = '0x1111111111111111111111111111111111111111'
const TRUSTED_ADDRESS = '0x2222222222222222222222222222222222222222'
const OTHER_TRUSTED_ADDRESS = '0x3333333333333333333333333333333333333333'
const TRUSTED_IMPLICATION_ATTESTER = '0x4444444444444444444444444444444444444444'
const OTHER_TRUSTED_IMPLICATION_ATTESTER = '0x5555555555555555555555555555555555555555'

const mockMachinery = {
  contractAddresses: {
    recurringPledges: '0x9999999999999999999999999999999999999999',
  },
} as any

describe('StatementFundingPortalPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useParams).mockReturnValue({ statementCid: STATEMENT_CID })
    vi.mocked(useAccount).mockReturnValue({ address: USER_ADDRESS } as any)
    vi.mocked(useMachinery).mockReturnValue(mockMachinery)
    vi.mocked(useTrustedSet).mockReturnValue({
      trustedSet: new Set([TRUSTED_ADDRESS]),
      isLoading: false,
    } as any)
    vi.mocked(useTrustedAttesters).mockReturnValue([])
    vi.mocked(getStatementWithContent).mockResolvedValue({
      statement: {
        title: 'Subjectiv Cause',
        excerpt: 'A short summary',
      },
      content: {
        content: '# Subjectiv Cause',
      },
    } as any)
  })

  it('threads trusted implication attesters into aligned-project filtering and leaves alignment discovery to the tab', async () => {
    const trustedSet = new Set([TRUSTED_ADDRESS, OTHER_TRUSTED_ADDRESS])
    const trustedImplicationAttesters = [TRUSTED_IMPLICATION_ATTESTER, OTHER_TRUSTED_IMPLICATION_ATTESTER]
    vi.mocked(useTrustedSet).mockReturnValue({
      trustedSet,
      isLoading: false,
    } as any)
    vi.mocked(useTrustedAttesters).mockReturnValue(trustedImplicationAttesters)

    render(<StatementFundingPortalPage />)

    await waitFor(() => {
      expect(screen.getByText('Subjectiv Cause')).toBeInTheDocument()
    })

    const alignedProjectsProps = vi.mocked(AlignedProjectsList).mock.calls[0]?.[0]
    expect(alignedProjectsProps).toEqual(
      expect.objectContaining({
        statementCid: STATEMENT_CID,
        trustedImplicationAttesters,
      })
    )
  })

  it('leaves implication attesters unfiltered when no trusted implication attesters are configured', async () => {
    render(<StatementFundingPortalPage />)

    await waitFor(() => {
      expect(screen.getByText('Subjectiv Cause')).toBeInTheDocument()
    })

    expect(vi.mocked(AlignedProjectsList).mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        statementCid: STATEMENT_CID,
        trustedImplicationAttesters: undefined,
      }),
    )
  })

  it('shows partial trust-network progress while filtering is still filling in', async () => {
    vi.mocked(useTrustedSet).mockReturnValue({
      trustedSet: new Set([TRUSTED_ADDRESS, OTHER_TRUSTED_ADDRESS]),
      isLoading: true,
    } as any)

    render(<StatementFundingPortalPage />)

    await waitFor(() => {
      expect(
        screen.getByLabelText(
          'Refreshing your trust network. This fundable-projects board is currently filtered using 2 accounts in your network. Results may still change as more are discovered.'
        )
      ).toBeInTheDocument()
    })
  })

  it('shows the empty-progress trust-network message before any trusted accounts are known', async () => {
    vi.mocked(useTrustedSet).mockReturnValue({
      trustedSet: undefined,
      isLoading: true,
    } as any)

    render(<StatementFundingPortalPage />)

    await waitFor(() => {
      expect(
        screen.getByLabelText(
          'Refreshing your trust network. Until any trusted accounts are found, this fundable-projects board still shows all project vouches.'
        )
      ).toBeInTheDocument()
    })
  })

  it('shows projects that need reimbursement in the open list', async () => {
    const trustedImplicationAttesters = [TRUSTED_IMPLICATION_ATTESTER]
    vi.mocked(useTrustedAttesters).mockReturnValue(trustedImplicationAttesters)

    render(<StatementFundingPortalPage />)

    await waitFor(() => {
      expect(screen.getByText('Subjectiv Cause')).toBeInTheDocument()
    })

    expect(await screen.findByText('Successful Projects Tab')).toBeInTheDocument()
    expect(vi.mocked(SuccessfulProjectsTab).mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        statementCid: STATEMENT_CID,
        trustedImplicationAttesters,
        reimbursement: 'outstanding',
      }),
    )
    expect(screen.queryByRole('tab', { name: 'Not yet reimbursed' })).toBeNull()
  })

  it('keeps fully reimbursed projects in the collapsed Closed row', async () => {
    const userEvent = (await import('@testing-library/user-event')).default
    const user = userEvent.setup()
    const trustedImplicationAttesters = [TRUSTED_IMPLICATION_ATTESTER]
    vi.mocked(useTrustedAttesters).mockReturnValue(trustedImplicationAttesters)

    render(<StatementFundingPortalPage />)

    await waitFor(() => {
      expect(screen.getByText('Subjectiv Cause')).toBeInTheDocument()
    })

    expect(vi.mocked(SuccessfulProjectsTab).mock.calls.every((call) => call[0].reimbursement !== 'reimbursed')).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Closed' }))

    await waitFor(() => {
      expect(vi.mocked(SuccessfulProjectsTab).mock.calls.some((call) => call[0].reimbursement === 'reimbursed')).toBe(true)
    })
    expect(vi.mocked(SuccessfulProjectsTab).mock.calls.find((call) => call[0].reimbursement === 'reimbursed')?.[0]).toEqual(
      expect.objectContaining({
        statementCid: STATEMENT_CID,
        trustedImplicationAttesters,
        reimbursement: 'reimbursed',
      }),
    )
    expect(vi.mocked(AlignedProjectsList).mock.calls.every((call) => call[0].statusFilterLock !== 'succeeded')).toBe(true)
  })
})
