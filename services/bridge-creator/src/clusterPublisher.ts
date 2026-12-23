import { MutableRefUpdaterAbi, PublishedDataAbi } from '@commonality/sdk/abis';
import { createDefaultDocumentStore, type DisplayableDocument } from '@commonality/sdk/displayable-documents';
import type { SDKMachinery } from '@commonality/sdk/machinery';
import { updateRef } from '@commonality/sdk/mutable-refs';
import type { WriteClients } from '@commonality/sdk/utils';
import type { Abi } from 'viem';
import {
  bridgeDocumentFromPlan,
  bridgeSetDocumentFromPlan,
  type TickBridgeSetPlan,
} from './clusterFromTick.js';

export interface ClusterPublisherOptions {
  clients: WriteClients;
  publishedDataContractAddress: `0x${string}`;
  mutableRefUpdaterContractAddress: `0x${string}`;
}

export async function publishTickClusterDocuments(
  machinery: SDKMachinery,
  plan: TickBridgeSetPlan,
  options: ClusterPublisherOptions,
): Promise<{ setCid: string; bridgeCids: string[] }> {
  const store = createDefaultDocumentStore(machinery, {
    clients: options.clients,
    publishedDataContract: {
      address: options.publishedDataContractAddress,
      abi: PublishedDataAbi as Abi,
    },
  });
  const refContract = {
    address: options.mutableRefUpdaterContractAddress,
    abi: MutableRefUpdaterAbi as Abi,
  };

  const bridgeCids: string[] = [];
  for (const bridge of plan.bridges) {
    const published = await store.publish(bridgeDocumentFromPlan(bridge) as unknown as DisplayableDocument);
    bridgeCids.push(published.cid);
    await updateRef(options.clients, refContract, bridge.slug, published.cid);
  }

  const setPublished = await store.publish(
    bridgeSetDocumentFromPlan(plan, bridgeCids) as unknown as DisplayableDocument,
  );
  await updateRef(options.clients, refContract, plan.setSlug, setPublished.cid);
  return { setCid: setPublished.cid, bridgeCids };
}
