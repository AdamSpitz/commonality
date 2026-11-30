import { describe, expect, it } from 'vitest'
import { buildHeadline } from './followHeadline'

const z = { newProjects: 0, fundedProjects: 0, ownItemChanges: 0 }

describe('buildHeadline', () => {
  it('is quiet when nothing changed', () => {
    expect(buildHeadline(z)).toEqual({ parts: [], quiet: true, salience: 0 })
    expect(buildHeadline({ ...z, pledgedDeltaLabel: '  ' }).quiet).toBe(true)
    expect(buildHeadline({ ...z, newProjects: -2, fundedProjects: NaN }).quiet).toBe(true)
  })
  it('builds parts in salience order with pluralization', () => {
    const h = buildHeadline({ newProjects: 3, fundedProjects: 1, ownItemChanges: 2, pledgedDeltaLabel: '+$1,400' })
    expect(h.parts).toEqual(['2 updates to your items', '1 project funded', '3 new projects', '+$1,400 pledged'])
    expect(h.quiet).toBe(false)
    expect(buildHeadline({ ...z, newProjects: 1 }).parts).toEqual(['1 new project'])
  })
  it('weights own > funded > new > money', () => {
    const own = buildHeadline({ ...z, ownItemChanges: 1 }).salience
    const funded = buildHeadline({ ...z, fundedProjects: 9 }).salience
    const fresh = buildHeadline({ ...z, newProjects: 9 }).salience
    const money = buildHeadline({ ...z, pledgedDeltaLabel: '+$5' }).salience
    expect(own).toBeGreaterThan(funded)
    expect(buildHeadline({ ...z, fundedProjects: 1 }).salience).toBeGreaterThan(fresh)
    expect(buildHeadline({ ...z, newProjects: 1 }).salience).toBeGreaterThan(money)
    expect(money).toBeGreaterThan(0)
  })
})
