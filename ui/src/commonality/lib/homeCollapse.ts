/** Remembered collapse state for home-page card sections (specs/product/home-page.md). */

export type SectionKind =
  | 'unfunded'
  | 'unreimbursed'
  | 'project-requests'
  | 'skill-pledges'
  | 'skill-requests'
  | 'money-pledges'

const PREFIX = 'causestarter.home-collapse.v1'
const kindKey = (s: SectionKind) => `${PREFIX}:kind:${s}`
const cardKey = (s: SectionKind, cardId: string) => `${PREFIX}:card:${cardId.toLowerCase()}:${s}`

function read(k: string): boolean | null {
  try {
    const v = localStorage.getItem(k)
    return v === '1' ? true : v === '0' ? false : null
  } catch {
    return null
  }
}

function write(k: string, v: boolean): void {
  try { localStorage.setItem(k, v ? '1' : '0') } catch { /* ignore */ }
}

/** Per-card override, else per-kind default, else false. */
export function isSectionExpanded(section: SectionKind, cardId?: string): boolean {
  if (cardId) {
    const c = read(cardKey(section, cardId))
    if (c !== null) return c
  }
  return read(kindKey(section)) ?? false
}

/** Sets the per-card override (if cardId) and the per-kind default. */
export function setSectionExpanded(section: SectionKind, expanded: boolean, cardId?: string): void {
  if (cardId) write(cardKey(section, cardId), expanded)
  write(kindKey(section), expanded)
}
