import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { MediatorPage } from './MediatorPage'

vi.mock('../components/ClusterMediatorOptIn', () => ({
  ClusterMediatorOptIn: () => <div>Opt in to mediator</div>,
}))

describe('MediatorPage', () => {
  it('offers opt-in for the address and does not list clusters', () => {
    const mediator = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    render(
      <MemoryRouter initialEntries={[`/mediator/${mediator}`]}>
        <Routes>
          <Route path="/mediator/:address" element={<MediatorPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('Opt in to mediator')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Bridge cluster' })).toBeNull()
  })
})
