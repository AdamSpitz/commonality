/** Headline text + salience for home-page follow cards (specs/product/home-page.md). */

export interface DeltaInput { newProjects: number; fundedProjects: number; pledgedDeltaLabel?: string; ownItemChanges: number }
export interface Headline { parts: string[]; quiet: boolean; salience: number }

const W_OWN = 1000
const W_FUNDED = 100
const W_NEW = 10
const W_MONEY = 1

const n = (x: number) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0)
const plural = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`

/** Parts ordered by salience: own changes, funded, new, money. */
export function buildHeadline(d: DeltaInput): Headline {
  const own = n(d.ownItemChanges)
  const funded = n(d.fundedProjects)
  const fresh = n(d.newProjects)
  const money = d.pledgedDeltaLabel?.trim() ?? ''
  const parts: string[] = []
  if (own) parts.push(plural(own, 'update to your items', 'updates to your items'))
  if (funded) parts.push(`${plural(funded, 'project', 'projects')} funded`)
  if (fresh) parts.push(`${plural(fresh, 'new project', 'new projects')}`)
  if (money) parts.push(`${money} pledged`)
  const salience = own * W_OWN + funded * W_FUNDED + fresh * W_NEW + (money ? W_MONEY : 0)
  return { parts, quiet: parts.length === 0, salience }
}
