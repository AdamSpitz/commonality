import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isSectionExpanded, setSectionExpanded } from './homeCollapse'

beforeEach(() => localStorage.clear())

describe('homeCollapse', () => {
  it('defaults to collapsed', () => {
    expect(isSectionExpanded('projects')).toBe(false)
    expect(isSectionExpanded('money', 'c1')).toBe(false)
  })
  it('setting on a card sets the kind default for other cards', () => {
    setSectionExpanded('projects', true, 'c1')
    expect(isSectionExpanded('projects', 'c1')).toBe(true)
    expect(isSectionExpanded('projects', 'c2')).toBe(true)
    expect(isSectionExpanded('projects')).toBe(true)
    expect(isSectionExpanded('money', 'c1')).toBe(false)
  })
  it('per-card override beats later kind default', () => {
    setSectionExpanded('work', true, 'c1')
    setSectionExpanded('work', false, 'c2')
    expect(isSectionExpanded('work', 'c1')).toBe(true)
    expect(isSectionExpanded('work', 'c2')).toBe(false)
    expect(isSectionExpanded('work', 'c3')).toBe(false)
  })
  it('without cardId only sets kind default', () => {
    setSectionExpanded('money', true, 'c1')
    setSectionExpanded('money', false)
    expect(isSectionExpanded('money', 'c1')).toBe(true)
    expect(isSectionExpanded('money', 'c9')).toBe(false)
  })
  it('survives localStorage throwing', () => {
    const g = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('x') })
    const s = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('x') })
    expect(() => setSectionExpanded('projects', true, 'c1')).not.toThrow()
    expect(isSectionExpanded('projects', 'c1')).toBe(false)
    g.mockRestore(); s.mockRestore()
  })
})
