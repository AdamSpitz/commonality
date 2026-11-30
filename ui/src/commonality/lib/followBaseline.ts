/**
 * Per-wallet "last seen" baselines for home-page follow cards
 * (specs/product/home-page.md, "Deltas and baseline"). Local-only storage.
 */

export type FollowKind = 'board' | 'cause' | 'project'
/** id: 'personal' for board, `${owner}/${slug}` lowercased for cause, lowercased address for project. */
export interface FollowKey { kind: FollowKind; id: string }

export const FLOOR_MS = 12 * 3600_000
export const CAP_MS = 30 * 86400_000
export const DEFAULT_MS = 7 * 86400_000
export const FOLLOW_BASELINE_EVENT = 'causestarter:follow-baseline'

const STORAGE_PREFIX = 'causestarter.follow-baseline.v1'

interface SeenRecord { lastSeenAt: number; previousSeenAt?: number }

export function followStorageKey(wallet: string, key: FollowKey): string {
  return `${STORAGE_PREFIX}:${wallet.toLowerCase()}:${key.kind}:${key.id.toLowerCase()}`
}

function readRecord(wallet: string, key: FollowKey): SeenRecord | null {
  try {
    const raw = localStorage.getItem(followStorageKey(wallet, key))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SeenRecord>
    if (typeof parsed?.lastSeenAt !== 'number' || !Number.isFinite(parsed.lastSeenAt)) return null
    const prev = typeof parsed.previousSeenAt === 'number' && Number.isFinite(parsed.previousSeenAt)
      ? parsed.previousSeenAt : undefined
    return { lastSeenAt: parsed.lastSeenAt, previousSeenAt: prev }
  } catch {
    return null
  }
}

export function readSeenRecord(wallet: string, key: FollowKey): SeenRecord | null {
  return readRecord(wallet, key)
}

/**
 * Effective baseline: never seen -> now - DEFAULT; seen within FLOOR -> previous
 * baseline (or lastSeen - DEFAULT if none); otherwise lastSeenAt. Clamped to
 * no older than now - CAP and no later than now.
 */
export function getBaseline(wallet: string, key: FollowKey, now: number = Date.now()): number {
  const rec = readRecord(wallet, key)
  let baseline: number
  if (!rec) baseline = now - DEFAULT_MS
  else if (now - rec.lastSeenAt < FLOOR_MS) baseline = rec.previousSeenAt ?? rec.lastSeenAt - DEFAULT_MS
  else baseline = rec.lastSeenAt
  return Math.min(now, Math.max(now - CAP_MS, baseline))
}

/** Mark seen. Within the floor window of the last mark, nothing changes (keeps previous baseline). */
export function markSeen(wallet: string, key: FollowKey, now: number = Date.now()): void {
  const rec = readRecord(wallet, key)
  if (rec && now - rec.lastSeenAt >= 0 && now - rec.lastSeenAt < FLOOR_MS) return
  const next: SeenRecord = { lastSeenAt: now, previousSeenAt: rec ? rec.lastSeenAt : now - DEFAULT_MS }
  try {
    localStorage.setItem(followStorageKey(wallet, key), JSON.stringify(next))
  } catch {
    return
  }
  try {
    window.dispatchEvent(new CustomEvent(FOLLOW_BASELINE_EVENT, { detail: { wallet: wallet.toLowerCase(), key } }))
  } catch { /* no window */ }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * "since 3h ago" (< 24h, min 1h; "since just now" under 1h), "since Tue" (< 7 days),
 * else "since Oct 12". Uses local time.
 */
export function formatSince(baseline: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - baseline)
  if (diff < 3600_000) return 'since just now'
  if (diff < 86400_000) return `since ${Math.floor(diff / 3600_000)}h ago`
  const d = new Date(baseline)
  if (diff < 7 * 86400_000) return `since ${WEEKDAYS[d.getDay()]}`
  return `since ${MONTHS[d.getMonth()]} ${d.getDate()}`
}
