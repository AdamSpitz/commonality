import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ReimbursementSection } from './ReimbursementSection'
import { BeneficiaryProceedsSection } from './BeneficiaryProceedsSection'
import { donateRetroactive, forgoAllReimbursement, withdrawReimbursement } from '@commonality/sdk/lazy-giving'
import type { Project, ProjectReimbursementState, ContributorReimbursementState } from '@commonality/sdk/lazy-giving'
import { ETH_CURRENCY } from '@commonality/sdk/utils'

vi.mock('@commonality/sdk/lazy-giving', () => ({
  donateRetroactive: vi.fn().mockResolvedValue('0x1'), forgoReimbursement: vi.fn(),
  claimIdentityProceeds: vi.fn(), refuseIdentityProceeds: vi.fn(), reclaimUnclaimedProceeds: vi.fn(), noteIdentityProceedsSuccess: vi.fn(),
  forgoAllReimbursement: vi.fn().mockResolvedValue('0x1'), withdrawReimbursement: vi.fn().mockResolvedValue('0x1'),
}))
vi.mock('../../shared', () => ({ useWriteClients: () => ({}), humanizeTxError: (error: Error) => error.message }))

const project = { id: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } as Project
const state: ProjectReimbursementState = {
  accountingVersion: 2, potState: 'open', projectAddress: project.id, currency: ETH_CURRENCY,
  totalEarlyContributions: '10000000000000000000', totalRetroactiveDonations: '0',
  outstandingReimbursement: '10000000000000000000', totalReimbursementsWithdrawn: '0', totalReimbursementsForgone: '0',
}
const contributor: ContributorReimbursementState = { projectAddress: project.id, contributor: project.id,
  currency: ETH_CURRENCY, earlyContribution: '1', futureReimbursementClaim: '0', scoutShares: '1',
  reimbursableAmount: '1', withdrawnAmount: '0', forgoneAmount: '0' }

describe('pool reimbursement controls', () => {
  beforeEach(() => vi.clearAllMocks())
  for (const [potState, amount, enabled] of [['claimed','0',false], ['released','0',false], ['released','1',true]] as const) {
    it(`offers principal recovery only for an actual released balance (${potState}/${amount})`, () => {
      render(<BeneficiaryProceedsSection projectAddress={project.id as `0x${string}`} address={project.id} succeeded hasBeneficiaryId={false}
        potState={potState} redeemableAmount={amount} onRefresh={vi.fn()} />)
      expect(screen.getByRole('button', { name: 'Claim this project' })).toBeDisabled()
      const button = screen.getByRole('button', { name: 'Take back remaining principal' })
      if (enabled) expect(button).toBeEnabled()
      else expect(button).toBeDisabled()
    })
  }
  for (const claimed of [false, true]) it(`submits the intended claim guard when claimed=${claimed}`, async () => {
    render(<ReimbursementSection project={project} projectState={{ ...state, potState: claimed ? 'claimed' : 'open' }} address={project.id} onRefresh={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Donation (ETH)'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Donate to close the loop' }))
    await waitFor(() => expect(donateRetroactive).toHaveBeenCalledWith(expect.anything(), expect.anything(), 10n ** 18n, { requirePotOpen: !claimed }))
    if (claimed) expect(screen.getByText(/irrevocable donation/)).toBeInTheDocument()
  })
  it('offers full forgo for zero displayed balance with retained exposure', async () => {
    render(<ReimbursementSection project={project} projectState={state} contributorState={contributor} address={project.id} onRefresh={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Stop paying me back' }))
    await waitFor(() => expect(forgoAllReimbursement).toHaveBeenCalledOnce())
  })
  it('hides both forgo controls after claim and keeps withdrawals available', () => {
    render(<ReimbursementSection project={project} projectState={{ ...state, potState: 'claimed' }} contributorState={contributor} address={project.id} onRefresh={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Forgo reimbursement' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop paying me back' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Withdraw reimbursement' })).toBeEnabled()
  })
  it('keeps earned withdrawals available after all shares are sold', async () => {
    render(<ReimbursementSection project={project} projectState={state} contributorState={{ ...contributor, scoutShares: '0' }} address={project.id} onRefresh={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw reimbursement' }))
    await waitFor(() => expect(withdrawReimbursement).toHaveBeenCalledOnce())
  })
  it('suppresses reimbursement after effective release', () => {
    render(<ReimbursementSection project={project} projectState={{ ...state, potState: 'released' }} contributorState={contributor} address={project.id} onRefresh={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Donate to close the loop' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop paying me back' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Withdraw reimbursement' })).toBeEnabled()
  })
})
