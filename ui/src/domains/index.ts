import type { DomainManifest, DomainId } from './types'
import { commonalityManifest } from './commonality/manifest.tsx'
import { lazyGivingManifest } from './lazy-giving/manifest.tsx'
import { tallyManifest } from './tally/manifest.tsx'
import { contentFundingManifest } from './content-funding/manifest.tsx'

export * from './types'

/** Brands this repo still builds. Civility and CSM are external sites. */
export type BuiltDomainId = Exclude<DomainId, 'civility' | 'common-sense-majority'>

export const domainManifests: Record<BuiltDomainId, DomainManifest> = {
  commonality: commonalityManifest,
  lazyGiving: lazyGivingManifest,
  tally: tallyManifest,
  'content-funding': contentFundingManifest,
}

export function getDomainManifest(domainId: BuiltDomainId): DomainManifest {
  return domainManifests[domainId]
}

export { commonalityManifest }
export { lazyGivingManifest }
export { tallyManifest }
export { contentFundingManifest }
