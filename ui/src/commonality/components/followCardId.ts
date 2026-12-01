import type { FollowKey } from '../lib/followBaseline'

/** Stable per-card id for collapse overrides and home ordering. */
export function followCardId(key: FollowKey): string {
  return `${key.kind}:${key.id.toLowerCase()}`
}
