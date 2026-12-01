/** Query that opens a followed board on one activity, not a role bucket. */

export type BoardFocus =
  | 'funding'
  | 'reimbursement'
  | 'project-requests'
  | 'skill-pledges'
  | 'skill-requests'
  | 'pledges'

const FOCUS_IDS: Record<BoardFocus, string> = {
  funding: 'fundable-projects',
  reimbursement: 'fundable-projects',
  'project-requests': 'project-requests',
  'skill-pledges': 'skill-pledges',
  'skill-requests': 'skill-requests',
  pledges: 'pledged-money',
}

export function withBoardFocus(path: string, focus: BoardFocus): string {
  const hashAt = path.indexOf('#')
  const withoutHash = hashAt === -1 ? path : path.slice(0, hashAt)
  const qAt = withoutHash.indexOf('?')
  const pathname = qAt === -1 ? withoutHash : withoutHash.slice(0, qAt)
  const params = new URLSearchParams(qAt === -1 ? '' : withoutHash.slice(qAt + 1))
  params.set('focus', focus)
  return `${pathname}?${params.toString()}`
}

export function boardFocusId(focus: string | null): string | null {
  if (!focus || !(focus in FOCUS_IDS)) return null
  return FOCUS_IDS[focus as BoardFocus]
}

export function openMoneyFilter(focus: string | null): 'all' | 'funding' | 'reimbursement' {
  if (focus === 'funding' || focus === 'reimbursement') return focus
  return 'all'
}
