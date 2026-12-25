/**
 * Publish and read sealed bridges and bridge sets.
 * Documents come from published data. Counts are asked separately.
 */

import {
  MutableRefUpdaterAbi,
  PublishedDataAbi,
} from '@commonality/sdk/abis'
import {
  buildBridgeDocument,
  buildBridgeSetDocument,
  createDefaultDocumentStore,
  parseBridgeDocument,
  parseBridgeSetDocument,
  publishedDataCidForDocument,
  toCanonicalJson,
  validateBridgeFields,
  validateBridgeSetFields,
  validateDisplayableDocument,
  type BridgeFields,
  type BridgeSetFields,
  type DisplayableDocument,
} from '@commonality/sdk/displayable-documents'
import type { SDKMachinery } from '@commonality/sdk/machinery'
import { getUserRef } from '@commonality/sdk/mutable-refs'
import type { WriteClients } from '@commonality/sdk/utils'
import { toHex } from 'viem'
import { getRuntimeConfigValue } from '../../shared'
import {
  sendCallsPreferAtomic,
  validateSlug,
  type ContractCall,
} from './causeRoster'

export {
  BRIDGE_KIND,
  BRIDGE_SCHEMA_VERSION,
  BRIDGE_SET_KIND,
  BRIDGE_SET_SCHEMA_VERSION,
  NOT_IN_THIS_SET,
  buildBridgeDocument,
  buildBridgeSetDocument,
  linksABridgeNeeds,
  parseBridgeDocument,
  parseBridgeSetDocument,
  previewBridgeCid,
  previewBridgeSetCid,
  projectBridgeSet,
  projectSingleBridge,
  validateBridgeFields,
  validateBridgeSetFields,
  validateInclusionAgainstBridge,
} from '@commonality/sdk/displayable-documents'
export type {
  BridgeCamp,
  BridgeFields,
  BridgeHandle,
  BridgeInclusion,
  BridgeSetColumn,
  BridgeSetFields,
  BridgeSetProjection,
  NaturalSource,
  NeededLink,
} from '@commonality/sdk/displayable-documents'

function contractsFromMachinery(machinery: SDKMachinery) {
  const addresses = machinery.contractAddresses
  const mutableRefAddress = (addresses?.mutableRefUpdater
    || getRuntimeConfigValue('VITE_MUTABLE_REF_UPDATER_CONTRACT_ADDRESS')) as `0x${string}` | undefined
  const publishedDataAddress = (addresses?.publishedData
    || getRuntimeConfigValue('VITE_PUBLISHED_DATA_CONTRACT_ADDRESS')) as `0x${string}` | undefined
  return { mutableRefAddress, publishedDataAddress }
}

async function publishSealed(args: {
  machinery: SDKMachinery
  writeClients: WriteClients
  slug: string
  doc: DisplayableDocument
}): Promise<{ cid: string; batched: boolean }> {
  const slugError = validateSlug(args.slug)
  if (slugError) throw new Error(slugError)
  const { mutableRefAddress, publishedDataAddress } = contractsFromMachinery(args.machinery)
  if (!mutableRefAddress || !publishedDataAddress) {
    throw new Error('Contract addresses are missing. Redeploy Commonality to refresh config.json.')
  }
  const validation = validateDisplayableDocument(args.doc)
  if (!validation.valid) {
    throw new Error(`Invalid document: ${validation.errors.join(', ')}`)
  }
  const content = new TextEncoder().encode(toCanonicalJson(args.doc))
  const cid = publishedDataCidForDocument(args.doc)
  const calls: ContractCall[] = [
    {
      to: publishedDataAddress,
      abi: PublishedDataAbi as never,
      functionName: 'publishData',
      args: [toHex(content)],
    },
    {
      to: mutableRefAddress,
      abi: MutableRefUpdaterAbi as never,
      functionName: 'updateRef',
      args: [args.slug, cid],
    },
  ]
  const { hashes } = await sendCallsPreferAtomic(args.writeClients, calls)
  if (!hashes[0]) throw new Error('Publish returned no transaction.')
  return { cid, batched: hashes.length === 1 }
}

export async function publishBridge(args: {
  machinery: SDKMachinery
  writeClients: WriteClients | null | undefined
  slug: string
  fields: BridgeFields
}): Promise<{ bridgeCid: string }> {
  if (!args.writeClients) throw new Error('Please log in and try again.')
  const problem = validateBridgeFields(args.fields)
  if (problem) throw new Error(problem)
  const published = await publishSealed({
    machinery: args.machinery,
    writeClients: args.writeClients,
    slug: args.slug,
    doc: buildBridgeDocument(args.fields),
  })
  return { bridgeCid: published.cid }
}

export async function publishBridgeSet(args: {
  machinery: SDKMachinery
  writeClients: WriteClients | null | undefined
  slug: string
  fields: BridgeSetFields
}): Promise<{ setCid: string }> {
  if (!args.writeClients) throw new Error('Please log in and try again.')
  const problem = validateBridgeSetFields(args.fields)
  if (problem) throw new Error(problem)
  const published = await publishSealed({
    machinery: args.machinery,
    writeClients: args.writeClients,
    slug: args.slug,
    doc: buildBridgeSetDocument(args.fields),
  })
  return { setCid: published.cid }
}

export async function resolveHandleCid(
  machinery: SDKMachinery,
  owner: string,
  slug: string,
): Promise<string | null> {
  const ref = await getUserRef(machinery, owner, slug)
  const value = ref?.value?.trim()
  return value || null
}

export async function loadBridgeDocument(
  machinery: SDKMachinery,
  cid: string,
): Promise<BridgeFields | null> {
  const store = createDefaultDocumentStore(machinery)
  const read = await store.read(cid as never)
  if (read.status !== 'active') return null
  return parseBridgeDocument(read.document)
}

export async function loadBridgeSetDocument(
  machinery: SDKMachinery,
  cid: string,
): Promise<BridgeSetFields | null> {
  const store = createDefaultDocumentStore(machinery)
  const read = await store.read(cid as never)
  if (read.status !== 'active') return null
  return parseBridgeSetDocument(read.document)
}

export function bridgeSetPath(owner: string, slug: string, versionCid?: string): string {
  const base = `/bridges/${owner}/${encodeURIComponent(slug)}`
  return versionCid ? `${base}@${versionCid}` : base
}

export function singleBridgePath(owner: string, slug: string, versionCid?: string): string {
  const base = `/bridge/one/${owner}/${encodeURIComponent(slug)}`
  return versionCid ? `${base}@${versionCid}` : base
}

/** A bridge page URL, `owner/slug`, or a bare content id. */
export function parseBridgeLocator(raw: string): { owner?: `0x${string}`; slug?: string; cid?: string } | null {
  const value = raw.trim().replace(/^(?:https?:\/\/[^/]+)?(?:\/?#)?\/bridge\/one\//i, '')
  if (!value) return null
  const versioned = value.match(/^(0x[0-9a-fA-F]{40})\/([a-z0-9-]+)(?:@([^/?#\s]+))?$/)
  if (versioned) {
    return {
      owner: versioned[1]!.toLowerCase() as `0x${string}`,
      slug: versioned[2]!,
      cid: versioned[3],
    }
  }
  if (value.startsWith('bafy') || value.startsWith('Qm')) return { cid: value }
  return null
}
