/**
 * A statement has two pages:
 *   - `/statement/<cid>`: the statement itself (text, Sign, images, bridges).
 *   - `/statement/<cid>/funding`: an ownerless, immutable view of the funding
 *     side for just that statement (projects, pledges, volunteers, content,
 *     leaderboard). Unlike a cause board it has no owner, title or framing.
 */
export function statementPath(statementCid: string): string {
  return `/statement/${statementCid}`
}

export function statementFundingPath(statementCid: string): string {
  return `/statement/${statementCid}/funding`
}

export function statementLeaderboardPath(statementCid: string): string {
  return `/statement/${statementCid}/leaderboard`
}
