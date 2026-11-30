import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CAP_MS, DEFAULT_MS, FLOOR_MS, FOLLOW_BASELINE_EVENT,
  followStorageKey, formatSince, getBaseline, markSeen, type FollowKey,
} from './followBaseline'

const W = '0xABCdef'
const P: FollowKey = { kind: 'project', id: '0xproj' }
const H = 3600_000
const D = 86400_000
const T0 = new Date(2026, 10, 25, 12, 0, 0).getTime() // Wed Nov 25 2026 local

beforeEach(() => localStorage.clear())

describe('getBaseline', () => {
  it('defaults to now - 7d when never seen', () => {
    expect(getBaseline(W, P, T0)).toBe(T0 - DEFAULT_MS)
  })
  it('uses lastSeenAt once outside the floor', () => {
    markSeen(W, P, T0)
    expect(getBaseline(W, P, T0 + FLOOR_MS)).toBe(T0)
    expect(getBaseline(W, P, T0 + 2 * D)).toBe(T0)
  })
  it('floor: within 12h of first-ever mark falls back to the default window', () => {
    markSeen(W, P, T0)
    expect(getBaseline(W, P, T0 + H)).toBe(T0 - DEFAULT_MS)
  })
  it('floor: within 12h keeps the previous baseline', () => {
    markSeen(W, P, T0)
    markSeen(W, P, T0 + 2 * D)
    expect(getBaseline(W, P, T0 + 2 * D + H)).toBe(T0)
  })
  it('markSeen within the floor is a no-op (reloads do not zero news)', () => {
    markSeen(W, P, T0)
    markSeen(W, P, T0 + 2 * D)
    markSeen(W, P, T0 + 2 * D + H)
    markSeen(W, P, T0 + 2 * D + 11 * H)
    expect(getBaseline(W, P, T0 + 2 * D + 11 * H)).toBe(T0)
    expect(getBaseline(W, P, T0 + 2 * D + 13 * H)).toBe(T0 + 2 * D)
  })
  it('caps at 30 days', () => {
    markSeen(W, P, T0)
    expect(getBaseline(W, P, T0 + 90 * D)).toBe(T0 + 90 * D - CAP_MS)
  })
  it('caps previous baseline too', () => {
    markSeen(W, P, T0)
    const t = T0 + 60 * D
    markSeen(W, P, t)
    expect(getBaseline(W, P, t + H)).toBe(t + H - CAP_MS)
  })
  it('never returns a baseline in the future (clock skew)', () => {
    markSeen(W, P, T0 + 20 * D)
    expect(getBaseline(W, P, T0)).toBeLessThanOrEqual(T0)
  })
  it('is keyed per wallet (case-insensitive) and per key', () => {
    markSeen(W, P, T0)
    expect(getBaseline(W.toLowerCase(), P, T0 + D)).toBe(T0)
    expect(getBaseline('0xother', P, T0 + D)).toBe(T0 + D - DEFAULT_MS)
    expect(getBaseline(W, { kind: 'cause', id: '0xproj' }, T0 + D)).toBe(T0 + D - DEFAULT_MS)
    expect(getBaseline(W, { kind: 'project', id: '0xPROJ' }, T0 + D)).toBe(T0)
  })
  it('ignores corrupt storage', () => {
    localStorage.setItem(followStorageKey(W, P), '{not json')
    expect(getBaseline(W, P, T0)).toBe(T0 - DEFAULT_MS)
    localStorage.setItem(followStorageKey(W, P), JSON.stringify({ lastSeenAt: 'x' }))
    expect(getBaseline(W, P, T0)).toBe(T0 - DEFAULT_MS)
  })
  it('survives localStorage throwing', () => {
    const g = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('x') })
    const s = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('x') })
    expect(() => markSeen(W, P, T0)).not.toThrow()
    expect(getBaseline(W, P, T0)).toBe(T0 - DEFAULT_MS)
    g.mockRestore(); s.mockRestore()
  })
})

describe('markSeen event', () => {
  it('dispatches on change but not on floor no-op', () => {
    const fn = vi.fn()
    window.addEventListener(FOLLOW_BASELINE_EVENT, fn)
    markSeen(W, P, T0)
    markSeen(W, P, T0 + H)
    window.removeEventListener(FOLLOW_BASELINE_EVENT, fn)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('formatSince', () => {
  it('formats recent as just now / hours', () => {
    expect(formatSince(T0 - 10 * 60_000, T0)).toBe('since just now')
    expect(formatSince(T0 - 3 * H - 5, T0)).toBe('since 3h ago')
    expect(formatSince(T0 + H, T0)).toBe('since just now')
  })
  it('formats within a week as weekday', () => {
    expect(formatSince(T0 - D, T0)).toBe('since Tue')
    expect(formatSince(T0 - 6 * D, T0)).toBe('since Thu')
  })
  it('formats older as month day', () => {
    expect(formatSince(T0 - 7 * D, T0)).toBe('since Nov 18')
    expect(formatSince(T0 - CAP_MS, T0)).toBe('since Oct 26')
  })
})
