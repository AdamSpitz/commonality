import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isSectionExpanded, setSectionExpanded } from './homeCollapse'

beforeEach(() => localStorage.clear())

describe('homeCollapse', () => {
  it('defaults to collapsed', () => {
    expect(isSectionExpanded('unfunded')).toBe(false)
    expect(isSectionExpanded('money-pledges', 'c1')).toBe(false)
  })
  it('setting on a card sets the kind default for other cards', () => {
    setSectionExpanded('unfunded', true, 'c1')
    expect(isSectionExpanded('unfunded', 'c1')).toBe(true)
    expect(isSectionExpanded('unfunded', 'c2')).toBe(true)
    expect(isSectionExpanded('unfunded')).toBe(true)
    expect(isSectionExpanded('money-pledges', 'c1')).toBe(false)
  })
  it('per-card override beats later kind default', () => {
    setSectionExpanded('skill-requests', true, 'c1')
    setSectionExpanded('skill-requests', false, 'c2')
    expect(isSectionExpanded('skill-requests', 'c1')).toBe(true)
    expect(isSectionExpanded('skill-requests', 'c2')).toBe(false)
    expect(isSectionExpanded('skill-requests', 'c3')).toBe(false)
  })
  it('without cardId only sets kind default', () => {
    setSectionExpanded('money-pledges', true, 'c1')
    setSectionExpanded('money-pledges', false)
    expect(isSectionExpanded('money-pledges', 'c1')).toBe(true)
    expect(isSectionExpanded('money-pledges', 'c9')).toBe(false)
  })
  it('survives localStorage throwing', () => {
    const g = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('x') })
    const s = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('x') })
    expect(() => setSectionExpanded('unfunded', true, 'c1')).not.toThrow()
    expect(isSectionExpanded('unfunded', 'c1')).toBe(false)
    g.mockRestore(); s.mockRestore()
  })
})
