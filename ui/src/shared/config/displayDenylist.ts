import { getAddress, isAddress, type Address } from 'viem'
import type { DisplayPolicy } from '@commonality/sdk/published-data'
import { getRuntimeConfigValue } from './runtimeConfig'

export interface DisplayDenylist {
  /** Content/image CIDs the live UI must not render. */
  deniedCids: readonly string[]
  /** On-chain retractor addresses this UI honors as display policy. */
  honoredRetractors: readonly Address[]
  /** Project contract addresses this site must not list or offer funding for. */
  deniedProjects?: readonly string[]
  /** Beneficiary domains this site must not show projects for. */
  deniedDomains?: readonly string[]
}

let cachedDenylist: Promise<DisplayDenylist> | null = null

function isCivilityDomain(domain = import.meta.env.VITE_DOMAIN): boolean {
  return domain === 'civility'
}

function normalizeCid(value: string): string {
  return value.trim().replace(/^ipfs:\/\//i, '').split('/')[0].toLowerCase()
}

function parseDenylistPayload(payload: unknown): DisplayDenylist {
  const rawCids = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { deniedCids?: unknown }).deniedCids)
      ? (payload as { deniedCids: unknown[] }).deniedCids
      : []
  const rawHonoredRetractors = payload && typeof payload === 'object' && Array.isArray((payload as { honoredRetractors?: unknown }).honoredRetractors)
    ? (payload as { honoredRetractors: unknown[] }).honoredRetractors
    : []

  const rawProjects = stringList(payload, 'deniedProjects')
  const rawDomains = stringList(payload, 'deniedDomains')

  return {
    deniedCids: [...new Set(rawCids.filter((cid): cid is string => typeof cid === 'string').map(normalizeCid).filter(Boolean))],
    honoredRetractors: [...new Set(rawHonoredRetractors
      .filter((address): address is string => typeof address === 'string' && isAddress(address))
      .map((address) => getAddress(address)))],
    deniedProjects: [...new Set(rawProjects.map(normalizeProjectAddress).filter((address): address is string => address !== null))],
    deniedDomains: [...new Set(rawDomains.map(normalizeDomain).filter(Boolean))],
  }
}

function stringList(payload: unknown, field: string): string[] {
  if (!payload || typeof payload !== 'object') return []
  const value = (payload as Record<string, unknown>)[field]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function normalizeProjectAddress(value: string): string | null {
  try {
    return getAddress(value).toLowerCase()
  } catch {
    return null
  }
}

export function normalizeDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#]/)[0]
    .replace(/\.+$/, '')
}

export async function loadDisplayDenylist(domain?: string): Promise<DisplayDenylist> {
  // Civility uses the activated policy bundle exclusively. Keeping the legacy
  // denylist active here would create a second, unreported source of decisions.
  if (isCivilityDomain(domain)) return emptyDisplayDenylist()
  if (!cachedDenylist) {
    cachedDenylist = (async () => {
      const url = getRuntimeConfigValue('VITE_DISPLAY_DENYLIST_URL')
      if (!url) return emptyDisplayDenylist()

      const response = await fetch(url, { cache: 'no-store' })
      if (!response.ok) throw new Error(`Failed to load display denylist: HTTP ${response.status}`)
      return parseDenylistPayload(await response.json())
    })().catch((error) => {
      console.warn('Display denylist unavailable; rendering without additional CID suppression:', error)
      return emptyDisplayDenylist()
    })
  }
  return cachedDenylist
}

export function emptyDisplayDenylist(): DisplayDenylist {
  return { deniedCids: [], honoredRetractors: [], deniedProjects: [], deniedDomains: [] }
}

export function isCidDeniedByDisplayDenylist(cidOrUri: string | null | undefined, denylist: DisplayDenylist): boolean {
  if (!cidOrUri) return false
  return denylist.deniedCids.includes(normalizeCid(cidOrUri))
}

export function isProjectDeniedByDisplayDenylist(projectAddress: string | null | undefined, denylist: DisplayDenylist): boolean {
  if (!projectAddress || !isAddress(projectAddress)) return false
  return (denylist.deniedProjects ?? []).includes(getAddress(projectAddress).toLowerCase())
}

export function isDomainDeniedByDisplayDenylist(domain: string | null | undefined, denylist: DisplayDenylist): boolean {
  if (!domain) return false
  const normalized = normalizeDomain(domain)
  return normalized.length > 0 && (denylist.deniedDomains ?? []).includes(normalized)
}

export function displayPolicyFromDenylist(denylist: DisplayDenylist): DisplayPolicy | undefined {
  return denylist.honoredRetractors.length > 0 ? { honoredRetractors: denylist.honoredRetractors } : undefined
}
