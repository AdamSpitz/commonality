import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ProjectRequestsPage } from './ProjectRequestsPage'

vi.mock('../hooks/useProjectRequests', () => ({
  useProjectRequests: () => ({
    loading: false,
    error: null,
    reload: () => undefined,
    board: {
      requests: [{
        actor: '0xabc',
        slug: 'cedarvale-playground',
        current: { body: { outcome: 'An accessible playground in Cedarvale Park' } },
        versions: [{}, {}],
      }],
      offers: [],
      responses: [],
      acceptances: [],
      decisions: [],
      contributionLinks: [],
      backing: [],
    },
  }),
}))

describe('ProjectRequestsPage', () => {
  it('lists a request for work and links to its page', () => {
    render(
      <MemoryRouter>
        <ProjectRequestsPage />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('project-requests')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'An accessible playground in Cedarvale Park' }))
      .toHaveAttribute('href', '/project-requests/0xabc/cedarvale-playground')
  })
})
