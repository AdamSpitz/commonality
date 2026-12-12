import type { ReactElement } from 'react'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { TallyLandingPage } from './tally/LandingPage'

function renderDomainLanding(page: ReactElement) {
  render(<MemoryRouter>{page}</MemoryRouter>)
}

describe('domain landing explanatory affordances', () => {
  describe('Tally', () => {
    it('explains indirect counts as conservative implication-derived support, not magic totals', () => {
      renderDomainLanding(<TallyLandingPage />)

      expect(screen.getByRole('heading', { name: /how does counting indirect support work/i })).toBeInTheDocument()
      expect(screen.getByText(/people sign statements in their own words/i)).toBeInTheDocument()
      expect(screen.getByText(/ai implication service finds statements that clearly imply each other/i)).toBeInTheDocument()
      expect(screen.getByText(/it is deliberately strict/i)).toBeInTheDocument()
      expect(screen.getByText(/find genuine overlap, not manufacture it/i)).toBeInTheDocument()
    })

    it('tells users they can choose which implication sources to trust', () => {
      renderDomainLanding(<TallyLandingPage />)

      expect(screen.getByRole('heading', { name: /don't trust our implication service/i })).toBeInTheDocument()
      expect(screen.getByText(/anyone can run their own implication attester/i)).toBeInTheDocument()
      expect(screen.getByText(/users can choose to trust whichever one\(s\) they prefer/i)).toBeInTheDocument()
      expect(screen.getByText(/anyone can contribute to or verify/i)).toBeInTheDocument()
    })
  })

})
