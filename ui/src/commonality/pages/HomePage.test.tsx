import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomePage } from './HomePage'
import { followStorageKey } from '../lib/followBaseline'

const WALLET = '0x00000000000000000000000000000000000000ab'
const NEW_PROJECT = '0x1111111111111111111111111111111111111111'
const OLD_PROJECT = '0x2222222222222222222222222222222222222222'
const FUTURE = String(Math.floor(Date.now() / 1000) + 30 * 86400)

const mocks = vi.hoisted(() => ({
  useAccount: vi.fn(),
  useUserCauses: vi.fn(),
  useUserProjects: vi.fn(),
  useDonationSummary: vi.fn(),
  useAlignmentTrust: vi.fn(),
  useCauseProjects: vi.fn(),
}))

vi.mock('wagmi', () => ({ useAccount: mocks.useAccount }))
vi.mock('../hooks/useUserCauses', () => ({ useUserCauses: mocks.useUserCauses }))
vi.mock('../hooks/useUserProjects', () => ({ useUserProjects: mocks.useUserProjects }))
vi.mock('../hooks/useDonationSummary', () => ({ useDonationSummary: mocks.useDonationSummary }))
vi.mock('../hooks/useAlignmentTrust', () => ({ useAlignmentTrust: mocks.useAlignmentTrust }))
vi.mock('../hooks/useCauseProjects', () => ({ useCauseProjects: mocks.useCauseProjects }))
vi.mock('../hooks/useCauseMonthlyPledges', () => ({
  useCauseMonthlyPledges: () => ({ available: false, totalMonthly: 0n, symbol: 'USDC', decimals: 6 }),
}))
vi.mock('../hooks/useVolunteerSkillSummary', () => ({
  useVolunteerSkillSummary: () => ({ offers: 0, requests: 2, offerSkills: [], requestSkills: ['design', 'writing'] }),
}))
vi.mock('../hooks/useProjectRequestSummary', () => ({
  useProjectRequestSummary: () => ({ count: 1, items: [{ actor: '0xabc', slug: 'slide', outcome: 'A slide in the park' }] }),
}))
vi.mock('@ui/fundingportals', () => ({
  CauseBoard: ({ statementCids, preview }: { statementCids: string[]; preview?: { fullPageTo: string } }) => (
    <div data-testid="fundable-projects">{statementCids.join(',')}{preview ? `:${preview.fullPageTo}` : ''}</div>
  ),
}))

const ETH = { kind: 'native', symbol: 'ETH', decimals: 18, tokenAddress: null, tokenType: 0 }

function causeProject(address: string, createdAt = '1') {
  return { projectAddress: address, fundingCurrency: ETH, totalReceived: '0', threshold: '100', deadline: FUTURE, viaPlankCids: [], alignmentType: 'direct' as const, createdAt }
}

function renderHome({
  connected = false,
  boardCids = null as string[] | null,
  causes = [] as Array<Record<string, unknown>>,
  boardProjects = [] as string[],
  causeProjects = [] as string[],
  newAddresses = [] as string[],
  userProjects = [] as Array<Record<string, unknown>>,
  pledges = 1,
  projectsLoading = false,
  cardLoading = false,
  trustLoading = false,
} = {}) {
  mocks.useAccount.mockReturnValue({ isConnected: connected, address: connected ? WALLET : undefined })
  mocks.useUserCauses.mockReturnValue({ causes, loading: false })
  mocks.useUserProjects.mockReturnValue({ projects: userProjects, loading: projectsLoading })
  mocks.useDonationSummary.mockReturnValue({
    activePledgeCount: pledges,
    activeNoteCount: 0,
    monthlyPledgedLabel: pledges ? '50 USDC/month' : null,
    loading: false,
  })
  mocks.useAlignmentTrust.mockReturnValue({
    trustedAlignmentAttesters: undefined,
    showInitialTrustLoad: trustLoading,
    alignmentTrustUnavailable: false,
    trustError: null,
  })
  const recent = String(Math.floor(Date.now() / 1000))
  mocks.useCauseProjects.mockImplementation((cids: string[]) => ({
    projects: (cids.includes('board-cid') ? boardProjects : causeProjects).map((address) =>
      causeProject(address, newAddresses.includes(address) ? recent : '1'),
    ),
    loading: cardLoading,
  }))
  if (boardCids) {
    window.localStorage.setItem(`causestarter.personal-funding-board.v1:${WALLET}`, JSON.stringify({ statementCids: boardCids }))
  }
  return render(<MemoryRouter><HomePage /></MemoryRouter>)
}

const foodCause = {
  id: 'food', founderAddress: '0x00000000000000000000000000000000000000de', slug: 'food', title: 'Local food',
  planks: [{ id: 'p', text: 't', origin: 'user', cid: 'food-cid' }],
}

describe('HomePage', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('explains arrival to a signed-out visitor', () => {
    renderHome()
    expect(screen.getByRole('heading', { name: 'There are enough of us. We just couldn’t work together.' })).toBeInTheDocument()
    expect(screen.getByText(/Following is a separate choice/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Read the short version' })).toHaveAttribute('href', '/docs')
  })

  it('shows only how-to-follow help when nothing is followed', () => {
    renderHome({ connected: true, pledges: 0 })
    expect(screen.getByRole('heading', { name: 'Following' })).toBeInTheDocument()
    expect(screen.queryByTestId('home-follows')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-you')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-how-to-follow')).toHaveTextContent(/Follow button/)
    expect(screen.getByTestId('home-follow-setup')).toHaveAttribute('href', '/dashboard')
  })

  it('shows the You strip with pledges and owned projects', () => {
    renderHome({
      connected: true,
      userProjects: [{ project: { id: OLD_PROJECT, totalReceived: '0', threshold: '1', deadline: FUTURE, fundingCurrency: ETH }, title: 'Mine', relations: ['created'] }],
    })
    const strip = screen.getByTestId('home-you')
    expect(within(strip).getByRole('link', { name: /50 USDC\/month/ })).toHaveAttribute('href', '/donate')
    expect(within(strip).getByRole('link', { name: '1 project you run' })).toHaveAttribute('href', '/work')
  })

  it('puts changed cards first and keeps levels on quiet cards', () => {
    renderHome({
      connected: true,
      boardCids: ['board-cid'],
      boardProjects: [OLD_PROJECT],
      causes: [foodCause],
      causeProjects: [NEW_PROJECT, OLD_PROJECT],
      newAddresses: [NEW_PROJECT],
    })
    const cards = screen.getAllByTestId('follow-card')
    const card = cards.find((el) => within(el).queryByRole('link', { name: 'Local food' }))!
    expect(within(card).getByRole('link', { name: 'Local food' })).toHaveAttribute('href', '/cause/0x00000000000000000000000000000000000000de/food')
    expect(within(card).getByTestId('follow-headline')).toHaveTextContent(/^1 new project · since/)
    expect(within(card).getByTestId('follow-section-unfunded')).toHaveTextContent('Not-yet-funded projects')
    expect(within(card).getByTestId('follow-section-unfunded')).toHaveTextContent('2')
    expect(within(card).getByTestId('follow-section-unfunded')).toHaveTextContent('1 new')
    expect(within(card).getByTestId('follow-section-project-requests')).toHaveTextContent('1')
    expect(within(card).getByTestId('follow-section-unreimbursed')).toHaveTextContent('0')
    expect(within(card).getByTestId('follow-section-skill-pledges')).toHaveTextContent('0')
    expect(within(card).getByTestId('follow-section-skill-requests')).toHaveTextContent('2')
    expect(within(card).queryByText('Supply')).not.toBeInTheDocument()
    expect(within(card).queryByText('Demand')).not.toBeInTheDocument()

    const quiet = cards.find((el) => el.getAttribute('data-quiet') === 'true')!
    expect(within(quiet).getByRole('link', { name: 'Your personal board' })).toHaveAttribute('href', '/dashboard')
    expect(within(quiet).getByTestId('follow-headline')).toHaveTextContent(/No new projects since/)
    expect(within(quiet).getByTestId('follow-section-unfunded')).toHaveTextContent('1')
    expect(within(quiet).getByTestId('follow-section-project-requests')).toHaveTextContent('1')
    // Changed card sorts ahead of the quiet card.
    expect(card.parentElement).toHaveStyle({ order: '-10' })
  })

  it('shows spinners instead of empty levels while follow data is still loading', () => {
    renderHome({ connected: true, causes: [foodCause], pledges: 0, projectsLoading: true, cardLoading: true })
    expect(screen.getByTestId('home-you')).toHaveTextContent('Loading your activity')
    expect(screen.getByTestId('follow-headline')).toHaveTextContent('Checking what changed')
    expect(screen.getByTestId('follow-section-unfunded')).toHaveTextContent('Loading projects')
    expect(screen.queryByText(/No new projects/)).not.toBeInTheDocument()
    expect(screen.queryByText('0 fundable')).not.toBeInTheDocument()
  })

  it('does not mark a card seen when the title is followed', () => {
    renderHome({ connected: true, causes: [foodCause], causeProjects: [NEW_PROJECT], newAddresses: [NEW_PROJECT] })
    const seenKey = followStorageKey(WALLET, { kind: 'cause', id: `${foodCause.founderAddress}/food` })
    fireEvent.click(screen.getByRole('link', { name: 'Local food' }))
    expect(window.localStorage.getItem(seenKey)).toBeNull()
  })

  it('keeps project levels pending until trust is ready even when the project hook is idle', () => {
    renderHome({ connected: true, causes: [foodCause], trustLoading: true })
    expect(screen.getByTestId('follow-headline')).toHaveTextContent('Checking what changed')
    expect(screen.getByTestId('follow-section-unfunded')).toHaveTextContent('Loading projects')
    expect(screen.queryByText(/No new projects/)).not.toBeInTheDocument()
  })

  it('uses the new wallet baseline when switching accounts on the same page', () => {
    const view = renderHome({ connected: true, causes: [foodCause] })
    mocks.useCauseProjects.mockReturnValue({
      projects: [causeProject(NEW_PROJECT, String(Math.floor(Date.now() / 1000) - 86400))],
      loading: false,
    })
    view.rerender(<MemoryRouter><HomePage /></MemoryRouter>)
    expect(screen.getByTestId('follow-headline')).toHaveTextContent('1 new project')

    const nextWallet = '0x00000000000000000000000000000000000000cd'
    const recent = Date.now() - 2 * 3600_000
    localStorage.setItem(followStorageKey(nextWallet, { kind: 'cause', id: `${foodCause.founderAddress}/food` }), JSON.stringify({ lastSeenAt: recent, previousSeenAt: recent }))
    mocks.useAccount.mockReturnValue({ isConnected: true, address: nextWallet })
    view.rerender(<MemoryRouter><HomePage /></MemoryRouter>)
    expect(screen.getByTestId('follow-headline')).toHaveTextContent('No new projects')
  })

  it('expanding a section shows the project preview, remembers it, and marks the card seen', () => {
    renderHome({ connected: true, causes: [foodCause], causeProjects: [NEW_PROJECT], newAddresses: [NEW_PROJECT] })
    const seenKey = followStorageKey(WALLET, { kind: 'cause', id: `${foodCause.founderAddress}/food` })
    expect(window.localStorage.getItem(seenKey)).toBeNull()
    expect(screen.queryByTestId('fundable-projects')).not.toBeInTheDocument()

    fireEvent.click(within(screen.getByTestId('follow-section-unfunded')).getByRole('button'))
    expect(screen.getByTestId('fundable-projects')).toHaveTextContent('food-cid')
    expect(within(screen.getByTestId('follow-section-unfunded')).getByRole('link', { name: 'More' })).toHaveAttribute('href', expect.stringContaining('focus=funding'))
    expect(window.localStorage.getItem(seenKey)).not.toBeNull()

    cleanup()
    renderHome({ connected: true, causes: [foodCause], causeProjects: [NEW_PROJECT], newAddresses: [NEW_PROJECT] })
    expect(screen.getByTestId('fundable-projects')).toBeInTheDocument()
  })
})
