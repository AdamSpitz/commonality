import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { CauseBridgesSection } from './CauseBridgesSection'
import type { CauseDraft } from '../lib/causeStore'

function cause(partial: Partial<CauseDraft> = {}): CauseDraft {
  return {
    id: 'cause-1',
    planks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    title: 'Faithful neighbors',
    slug: 'faithful-neighbors',
    founderAddress: '0x1111111111111111111111111111111111111111',
    ...partial,
  }
}

describe('CauseBridgesSection', () => {
  it('points at a bridge set instead of a cluster editor', () => {
    render(
      <MemoryRouter>
        <CauseBridgesSection cause={cause()} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('cause-bridges-empty')).toBeInTheDocument()
    expect(screen.getByTestId('cause-create-bridge')).toHaveAttribute('href', '/bridges/new')
    expect(screen.getByTestId('cause-attach-mediator')).toHaveAttribute(
      'href',
      '/cause/0x1111111111111111111111111111111111111111/faithful-neighbors/mediator',
    )
  })
})
