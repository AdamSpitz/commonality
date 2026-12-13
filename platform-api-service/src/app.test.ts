import assert from 'assert';
import { createServer } from 'http';
import type { Address, Hex } from 'viem';
import { createApp } from './app.js';
import type { PlatformApiServiceConfig } from './config.js';
import { HttpError } from './errors.js';
import type { PlatformApiService } from './service.js';
import {
  POLICY_BUNDLE_SCHEMA,
  PolicyBundleRuntime,
  canonicalJsonSha256,
  resolvedPolicyBundleDigest,
  type JsonValue,
} from '@commonality/sdk/policy-lists';

const VALID_STATEMENT_CID = 'bafybeidagx4zc6phhtjng6f3sjzlicqm2ssq4eb6wskinjtuvkt275fmpy' as const;
const POLICY_BLOCKED_CID = 'bafkreifzjut3te2nhyekklss27nh3k7232xplrvgnbo3wxj335rkr3v36m' as const;

describe('createApp CORS', () => {
  it('allows wildcard cross-origin health requests by default', async () => {
    const server = await startTestServer({
      configOverrides: {
        corsAllowedOrigins: '*',
      },
    });

    try {
      const response = await fetch(`${server.baseUrl}/health`, {
        headers: {
          Origin: 'https://ui.example',
        },
      });

      assert.strictEqual(response.status, 200);
      assert.strictEqual(response.headers.get('access-control-allow-origin'), '*');
      assert.strictEqual(response.headers.get('access-control-allow-methods'), 'GET,POST,OPTIONS');
      assert.strictEqual(
        response.headers.get('access-control-expose-headers'),
        'x-commonality-policy-digest, x-commonality-policy-status',
      );

      const body = await response.json();
      assert.deepStrictEqual(body, { ok: true });
    } finally {
      await server.close();
    }
  });

  it('allows any origin on public vertical routes even when an allowlist is set', async () => {
    const server = await startTestServer({
      configOverrides: {
        corsAllowedOrigins: ['https://ui.example'],
      },
    });

    try {
      const response = await fetch(`${server.baseUrl}/sponsored-gas/paymaster`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://civility.works',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type',
        },
      });

      assert.strictEqual(response.status, 204);
      assert.strictEqual(response.headers.get('access-control-allow-origin'), '*');
      assert.strictEqual(response.headers.get('vary'), 'Access-Control-Request-Headers');
    } finally {
      await server.close();
    }
  });

  it('responds to allowed onramp preflight requests for configured origins', async () => {
    const server = await startTestServer({
      configOverrides: {
        corsAllowedOrigins: ['https://ui.example'],
      },
    });

    try {
      const response = await fetch(`${server.baseUrl}/onramp/coinbase/session`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://ui.example',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,x-request-id',
        },
      });

      assert.strictEqual(response.status, 204);
      assert.strictEqual(response.headers.get('access-control-allow-origin'), 'https://ui.example');
      assert.strictEqual(response.headers.get('access-control-allow-methods'), 'GET,POST,OPTIONS');
      assert.strictEqual(
        response.headers.get('access-control-allow-headers'),
        'content-type,x-request-id',
      );

      const vary = response.headers.get('vary');
      assert.ok(vary?.includes('Origin'));
      assert.ok(vary?.includes('Access-Control-Request-Headers'));
    } finally {
      await server.close();
    }
  });

  it('rejects disallowed onramp preflight origins', async () => {
    const server = await startTestServer({
      configOverrides: {
        corsAllowedOrigins: ['https://ui.example'],
      },
    });

    try {
      const response = await fetch(`${server.baseUrl}/onramp/coinbase/session`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil.example',
          'Access-Control-Request-Method': 'POST',
        },
      });

      assert.strictEqual(response.status, 403);
      assert.strictEqual(response.headers.get('access-control-allow-origin'), null);

      const body = await response.json();
      assert.deepStrictEqual(body, {
        error: 'cors_origin_not_allowed',
        message: 'Origin is not allowed by CORS: https://evil.example',
      });
    } finally {
      await server.close();
    }
  });
});

describe('operator policy content gateway', () => {
  it('does not mount an unconfigured serving route', async () => {
    const server = await startTestServer();
    try {
      const response = await fetch(`${server.baseUrl}/policy-content/${VALID_STATEMENT_CID}`);
      assert.strictEqual(response.status, 404);
    } finally {
      await server.close();
    }
  });

  it('refuses a listed CID before fetching upstream and reports the active digest', async () => {
    const runtime = policyRuntimeBlocking(POLICY_BLOCKED_CID);
    const server = await startTestServer({
      configOverrides: {
        policyBundleUrl: 'https://operator.example/bundle.json',
        policyContentGatewayUrl: 'https://ipfs.example/ipfs',
      },
      policyRuntime: runtime,
    });
    try {
      const response = await fetch(`${server.baseUrl}/policy-content/${POLICY_BLOCKED_CID}`);
      assert.strictEqual(response.status, 451);
      assert.strictEqual(response.headers.get('x-commonality-policy-status'), 'current');
      assert.strictEqual(
        response.headers.get('x-commonality-policy-digest'),
        runtime.snapshot().bundle?.digest,
      );
      assert.deepStrictEqual(await response.json(), { error: 'content_refused_by_policy' });
    } finally {
      await server.close();
    }
  });

  it('fails closed on an unavailable policy cold start', async () => {
    const server = await startTestServer({
      configOverrides: {
        policyBundleUrl: 'https://operator.example/bundle.json',
        policyContentGatewayUrl: 'https://ipfs.example/ipfs',
      },
      policyRuntime: new PolicyBundleRuntime(),
    });
    try {
      const response = await fetch(`${server.baseUrl}/policy-content/${POLICY_BLOCKED_CID}`);
      assert.strictEqual(response.status, 503);
      assert.strictEqual(response.headers.get('x-commonality-policy-status'), 'unavailable');
      assert.strictEqual(response.headers.get('x-commonality-policy-digest'), null);
      assert.deepStrictEqual(await response.json(), { error: 'policy_unavailable' });
    } finally {
      await server.close();
    }
  });
});

describe('createApp routes', () => {
  it('forwards resolve/channel requests to the service', async () => {
    const seenRequests: Array<{ platform: string; handle: string }> = [];
    const server = await startTestServer({
      service: createStubService({
        resolveChannel: async (platform, handle) => {
          seenRequests.push({ platform, handle });
          return {
            platform: 'twitter',
            channelId: 'twitter:uid:12345678',
            handle,
            displayName: 'Alice',
          };
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/resolve/channel`, {
        platform: 'twitter',
        handle: '@alice',
      });

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        platform: 'twitter',
        channelId: 'twitter:uid:12345678',
        handle: '@alice',
        displayName: 'Alice',
      });
      assert.deepStrictEqual(seenRequests, [
        {
          platform: 'twitter',
          handle: '@alice',
        },
      ]);
    } finally {
      await server.close();
    }
  });

  it('forwards resolve/website-beneficiary requests to the service', async () => {
    const seen: string[] = [];
    const server = await startTestServer({
      service: createStubService({
        resolveWebsiteBeneficiary: async (domain) => {
          seen.push(domain);
          return {
            namespace: 'dns',
            canonicalIdentifier: 'example.org',
            reachable: true,
          };
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/resolve/website-beneficiary`, {
        domain: 'https://www.example.org/',
      });
      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        namespace: 'dns',
        canonicalIdentifier: 'example.org',
        reachable: true,
      });
      assert.deepStrictEqual(seen, ['https://www.example.org/']);
    } finally {
      await server.close();
    }
  });

  it('forwards resolve/content requests to the service', async () => {
    const seenRequests: string[] = [];
    const url = 'https://x.com/alice/status/18347';
    const server = await startTestServer({
      service: createStubService({
        resolveContent: async (requestUrl) => {
          seenRequests.push(requestUrl);
          return {
            platform: 'twitter',
            channelId: 'twitter:uid:12345678',
            contentSuffix: '18347',
            canonicalId: 'twitter:uid:12345678:18347',
            metadata: {
              authorHandle: '@alice',
            },
          };
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/resolve/content`, { url });

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        platform: 'twitter',
        channelId: 'twitter:uid:12345678',
        contentSuffix: '18347',
        canonicalId: 'twitter:uid:12345678:18347',
        metadata: {
          authorHandle: '@alice',
        },
      });
      assert.deepStrictEqual(seenRequests, [url]);
    } finally {
      await server.close();
    }
  });

  it('forwards Coinbase on-ramp session requests to the service', async () => {
    const seenRequests: Array<{
      address: string;
      presetFiatAmount?: string;
      fiatCurrency?: string;
    }> = [];
    const destination = '0x1234567890123456789012345678901234567890' as Address;
    const server = await startTestServer({
      service: createStubService({
        createCoinbaseOnrampSession: async (request) => {
          seenRequests.push(request);
          return {
            destinationAddress: destination,
            url: 'https://pay.coinbase.com/buy/select-asset?sessionToken=test',
          };
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/onramp/coinbase/session`, {
        address: destination,
        presetFiatAmount: '25',
        fiatCurrency: 'usd',
      });

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        destinationAddress: destination,
        url: 'https://pay.coinbase.com/buy/select-asset?sessionToken=test',
      });
      assert.deepStrictEqual(seenRequests, [{
        address: destination,
        presetFiatAmount: '25',
        fiatCurrency: 'usd',
      }]);
    } finally {
      await server.close();
    }
  });

  it('requires an address for Coinbase on-ramp session requests', async () => {
    const server = await startTestServer();

    try {
      const response = await postJson(`${server.baseUrl}/onramp/coinbase/session`, {
        presetFiatAmount: '25',
      });

      assert.strictEqual(response.status, 400);
      assert.deepStrictEqual(await response.json(), {
        error: 'invalid_request',
        message: 'Missing required field: address',
      });
    } finally {
      await server.close();
    }
  });

  it('forwards Base USDC balance lookups to the service', async () => {
    const seenAddresses: string[] = [];
    const destination = '0x1234567890123456789012345678901234567890' as Address;
    const server = await startTestServer({
      service: createStubService({
        getBaseUsdcBalance: async (address) => {
          seenAddresses.push(address);
          return {
            address: destination,
            rawBalance: '1230000',
            formattedBalance: '1.23',
            addressDeployed: false,
          };
        },
      }),
    });

    try {
      const response = await fetch(`${server.baseUrl}/onramp/base-usdc-balance?address=${destination}`);

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        address: destination,
        rawBalance: '1230000',
        formattedBalance: '1.23',
        addressDeployed: false,
      });
      assert.deepStrictEqual(seenAddresses, [destination]);
    } finally {
      await server.close();
    }
  });

  it('forwards local context requests to the service', async () => {
    const seenRequests: Array<{
      url?: string;
      canonicalId?: string;
      authorRecentLimit?: number;
      threadLimit?: number;
      repliesLimit?: number;
    }> = [];
    const server = await startTestServer({
      service: createStubService({
        getLocalContentContext: async (request) => {
          seenRequests.push(request);
          return {
            target: {
              platform: 'twitter',
              canonicalId: 'twitter:uid:12345678:18347',
              channelId: 'twitter:uid:12345678',
              relationship: 'target',
              text: 'Target post',
            },
            parentPosts: [],
            quotedPosts: [],
            thread: [],
            replies: [],
            authorRecentPosts: [],
          };
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/context/local`, {
        url: 'https://x.com/alice/status/18347',
        authorRecentLimit: 5,
      });

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        target: {
          platform: 'twitter',
          canonicalId: 'twitter:uid:12345678:18347',
          channelId: 'twitter:uid:12345678',
          relationship: 'target',
          text: 'Target post',
        },
        parentPosts: [],
        quotedPosts: [],
        thread: [],
        replies: [],
        authorRecentPosts: [],
      });
      assert.deepStrictEqual(seenRequests, [
        {
          url: 'https://x.com/alice/status/18347',
          authorRecentLimit: 5,
        },
      ]);
    } finally {
      await server.close();
    }
  });

  it('lists queued content submissions', async () => {
    const submissions = [
      {
        contentUrl: 'https://x.com/alice/status/18347',
        statementCid: VALID_STATEMENT_CID,
      },
    ];
    const server = await startTestServer({
      service: createStubService({
        listContentSubmissions: async () => submissions,
      }),
    });

    try {
      const response = await fetch(`${server.baseUrl}/content-submission`);

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), submissions);
    } finally {
      await server.close();
    }
  });

  it('forwards content-submission requests to the service', async () => {
    const seenRequests: Array<{
      contentUrl: string;
      statementCid: string;
      declaredPerspective?: string;
    }> = [];
    const submission = {
      contentUrl: 'https://x.com/alice/status/18347',
      statementCid: VALID_STATEMENT_CID,
      declaredPerspective: 'supportive',
    };
    const server = await startTestServer({
      service: createStubService({
        submitContent: async (request) => {
          seenRequests.push(request);
          return request;
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/content-submission`, submission);

      assert.strictEqual(response.status, 201);
      assert.deepStrictEqual(await response.json(), submission);
      assert.deepStrictEqual(seenRequests, [submission]);
    } finally {
      await server.close();
    }
  });

  it('forwards verify/challenge requests to the service', async () => {
    const seenRequests: Array<{
      platform: string;
      handle: string;
      claimantAddress: string;
    }> = [];
    const server = await startTestServer({
      service: createStubService({
        createVerificationChallenge: async (request) => {
          seenRequests.push(request);
          return {
            nonce: '0x1111111111111111111111111111111111111111111111111111111111111111' as Hex,
            challengeCode: 'challenge',
            beneficiaryId: 'twitter:uid:12345678',
            handle: request.handle,
            displayName: 'Alice',
            verificationPostTemplate: 'Claiming',
            deadline: 1_700_000_000,
          };
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/verify/challenge`, {
        platform: 'twitter',
        handle: '@alice',
        claimantAddress: '0x1234567890123456789012345678901234567890',
      });

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        nonce: '0x1111111111111111111111111111111111111111111111111111111111111111',
        challengeCode: 'challenge',
        beneficiaryId: 'twitter:uid:12345678',
        handle: '@alice',
        displayName: 'Alice',
        verificationPostTemplate: 'Claiming',
        deadline: 1_700_000_000,
      });
      assert.deepStrictEqual(seenRequests, [
        {
          platform: 'twitter',
          handle: '@alice',
          claimantAddress: '0x1234567890123456789012345678901234567890',
        },
      ]);
    } finally {
      await server.close();
    }
  });

  it('forwards verify/confirm requests to the service', async () => {
    const seenRequests: Array<{ nonce: string }> = [];
    const nonce = '0x1111111111111111111111111111111111111111111111111111111111111111';
    const server = await startTestServer({
      service: createStubService({
        confirmVerification: async (request) => {
          seenRequests.push(request);
          return {
            proof: {
              beneficiaryId: 'twitter:uid:12345678',
              claimant: '0x1234567890123456789012345678901234567890' as Address,
              nonce: request.nonce as Hex,
              deadline: 1_700_000_000,
              proofHash: '0x22' as Hex,
              verifierSignature: '0x11' as Hex,
            },
            observedPostId: 'tweet-1',
          };
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/verify/confirm`, { nonce });

      assert.strictEqual(response.status, 200);
      assert.deepStrictEqual(await response.json(), {
        proof: {
          beneficiaryId: 'twitter:uid:12345678',
          claimant: '0x1234567890123456789012345678901234567890',
          nonce,
          deadline: 1_700_000_000,
          proofHash: '0x22',
          verifierSignature: '0x11',
        },
        observedPostId: 'tweet-1',
      });
      assert.deepStrictEqual(seenRequests, [{ nonce }]);
    } finally {
      await server.close();
    }
  });

  it('returns 400s for missing required request fields', async () => {
    const server = await startTestServer();

    try {
      const resolveChannelResponse = await postJson(`${server.baseUrl}/resolve/channel`, {
        platform: 'twitter',
      });
      assert.strictEqual(resolveChannelResponse.status, 400);
      assert.deepStrictEqual(await resolveChannelResponse.json(), {
        error: 'invalid_request',
        message: 'Missing required fields: platform, handle',
      });

      const resolveWebsiteResponse = await postJson(`${server.baseUrl}/resolve/website-beneficiary`, {});
      assert.strictEqual(resolveWebsiteResponse.status, 400);
      assert.deepStrictEqual(await resolveWebsiteResponse.json(), {
        error: 'invalid_request',
        message: 'Missing required field: domain',
      });

      const resolveContentResponse = await postJson(`${server.baseUrl}/resolve/content`, {});
      assert.strictEqual(resolveContentResponse.status, 400);
      assert.deepStrictEqual(await resolveContentResponse.json(), {
        error: 'invalid_request',
        message: 'Missing required field: url',
      });

      const submissionResponse = await postJson(`${server.baseUrl}/content-submission`, {
        contentUrl: 'https://x.com/alice/status/18347',
      });
      assert.strictEqual(submissionResponse.status, 400);
      assert.deepStrictEqual(await submissionResponse.json(), {
        error: 'invalid_request',
        message: 'Missing required field: statementCid',
      });

      const challengeResponse = await postJson(`${server.baseUrl}/verify/challenge`, {
        platform: 'twitter',
        handle: '@alice',
      });
      assert.strictEqual(challengeResponse.status, 400);
      assert.deepStrictEqual(await challengeResponse.json(), {
        error: 'invalid_request',
        message: 'Missing required fields: platform, handle, claimantAddress',
      });

      const confirmResponse = await postJson(`${server.baseUrl}/verify/confirm`, {});
      assert.strictEqual(confirmResponse.status, 400);
      assert.deepStrictEqual(await confirmResponse.json(), {
        error: 'invalid_request',
        message: 'Missing required field: nonce',
      });
    } finally {
      await server.close();
    }
  });

  it('serializes service HttpErrors through the route layer', async () => {
    const server = await startTestServer({
      service: createStubService({
        resolveChannel: async () => {
          throw new HttpError(
            503,
            'service_unavailable',
            'twitter channel resolution is unavailable because the platform API credentials are not configured',
          );
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/resolve/channel`, {
        platform: 'twitter',
        handle: '@alice',
      });

      assert.strictEqual(response.status, 503);
      assert.deepStrictEqual(await response.json(), {
        error: 'service_unavailable',
        message: 'twitter channel resolution is unavailable because the platform API credentials are not configured',
      });
    } finally {
      await server.close();
    }
  });

  it('returns 500s for unexpected route-layer errors', async () => {
    const server = await startTestServer({
      service: createStubService({
        resolveContent: async () => {
          throw new Error('kaboom');
        },
      }),
    });

    try {
      const response = await postJson(`${server.baseUrl}/resolve/content`, {
        url: 'https://x.com/alice/status/18347',
      });

      assert.strictEqual(response.status, 500);
      assert.deepStrictEqual(await response.json(), {
        error: 'internal_error',
        message: 'kaboom',
      });
    } finally {
      await server.close();
    }
  });

  it('applies separate rate limits to resolve and verify routes', async () => {
    const server = await startTestServer({
      configOverrides: {
        resolveRateLimitMaxRequests: 1,
        verifyRateLimitMaxRequests: 1,
        submissionRateLimitMaxRequests: 1,
        resolveRateLimitWindowMs: 60_000,
        verifyRateLimitWindowMs: 60_000,
        submissionRateLimitWindowMs: 60_000,
      },
    });

    try {
      const firstResolve = await postJson(`${server.baseUrl}/resolve/channel`, {
        platform: 'twitter',
        handle: '@alice',
      });
      assert.strictEqual(firstResolve.status, 200);

      const secondResolve = await postJson(`${server.baseUrl}/resolve/content`, {
        url: 'https://x.com/alice/status/18347',
      });
      assert.strictEqual(secondResolve.status, 429);
      assert.deepStrictEqual(await secondResolve.json(), {
        error: 'rate_limit_exceeded',
        message: 'Too many resolution requests. Please wait before trying again.',
        retryAfter: 60,
      });

      const firstVerify = await postJson(`${server.baseUrl}/verify/challenge`, {
        platform: 'twitter',
        handle: '@alice',
        claimantAddress: '0x1234567890123456789012345678901234567890',
      });
      assert.strictEqual(firstVerify.status, 200);

      const secondVerify = await postJson(`${server.baseUrl}/verify/confirm`, {
        nonce: '0x1111111111111111111111111111111111111111111111111111111111111111',
      });
      assert.strictEqual(secondVerify.status, 429);
      assert.deepStrictEqual(await secondVerify.json(), {
        error: 'rate_limit_exceeded',
        message: 'Too many verification requests. Please wait before trying again.',
        retryAfter: 60,
      });

      const firstSubmission = await fetch(`${server.baseUrl}/content-submission`);
      assert.strictEqual(firstSubmission.status, 200);

      const secondSubmission = await postJson(`${server.baseUrl}/content-submission`, {
        contentUrl: 'https://x.com/alice/status/18347',
        statementCid: VALID_STATEMENT_CID,
      });
      assert.strictEqual(secondSubmission.status, 429);
      assert.deepStrictEqual(await secondSubmission.json(), {
        error: 'rate_limit_exceeded',
        message: 'Too many content submission requests. Please wait before trying again.',
        retryAfter: 60,
      });
    } finally {
      await server.close();
    }
  });
});

async function startTestServer(options: {
  configOverrides?: Partial<PlatformApiServiceConfig>;
  service?: PlatformApiService;
  policyRuntime?: PolicyBundleRuntime;
} = {}) {
  const app = createApp(options.service ?? createStubService(), {
    port: 3001,
    corsAllowedOrigins: '*',
    commonalityTwitterHandle: '@commonality',
    claimPageBaseUrl: undefined,
    contentSubmissionsFilePath: './platform-api-content-submissions.json',
    xApiBearerToken: 'token',
    xApiBaseUrl: 'https://api.x.com',
    youtubeApiKey: 'key',
    youtubeApiBaseUrl: 'https://www.googleapis.com/youtube/v3',
    verifierPrivateKey: undefined,
    ethereumRpcUrl: undefined,
    beneficiaryRegistryAddress: undefined,
    beneficiaryVerifierAddress: undefined,
    chainId: undefined,
    submitVerificationTx: false,
    challengeTtlSeconds: 1800,
    contentCacheTtlSeconds: 3600,
    resolveRateLimitWindowMs: 60_000,
    resolveRateLimitMaxRequests: 60,
    verifyRateLimitWindowMs: 60_000,
    verifyRateLimitMaxRequests: 5,
    submissionRateLimitWindowMs: 60_000,
    submissionRateLimitMaxRequests: 5,
    onrampRateLimitWindowMs: 60_000,
    onrampRateLimitMaxRequests: 10,
    coinbaseCdpApiKeyId: undefined,
    coinbaseCdpApiKeySecret: undefined,
    baseRpcUrl: undefined,
    policyBundleUrl: undefined,
    policyContentGatewayUrl: undefined,
    ...options.configOverrides,
  }, options.policyRuntime);

  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', (error?: Error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to determine test server address');
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
  };
}

function policyRuntimeBlocking(cid: `b${string}`): PolicyBundleRuntime {
  const document = {
    schema: 'commonality.policy-list-local/v1' as const,
    entries: [{ subject: { type: 'cid' as const, value: cid } }],
  };
  const withoutDigest = {
    schema: POLICY_BUNDLE_SCHEMA,
    layers: [{
      id: 'starter',
      onError: 'closed' as const,
      ref: {
        source: 'https://lists.example/starter.json',
        contentHash: canonicalJsonSha256(document as JsonValue),
        document,
      },
    }],
    actions: { starter: { cid: ['refuse-serve' as const] } },
    honoredRetractors: [],
    sequence: '1',
  };
  const runtime = new PolicyBundleRuntime();
  runtime.activate({ ...withoutDigest, digest: resolvedPolicyBundleDigest(withoutDigest) });
  return runtime;
}

function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function createStubService(overrides: Partial<{
  resolveChannel: (platform: string, handle: string) => ReturnType<PlatformApiService['resolveChannel']>;
  resolveWebsiteBeneficiary: (input: string) => ReturnType<PlatformApiService['resolveWebsiteBeneficiary']>;
  resolveContent: (url: string) => ReturnType<PlatformApiService['resolveContent']>;
  getLocalContentContext: (
    request: Parameters<PlatformApiService['getLocalContentContext']>[0],
  ) => ReturnType<PlatformApiService['getLocalContentContext']>;
  listContentSubmissions: () => ReturnType<PlatformApiService['listContentSubmissions']>;
  submitContent: (
    request: Parameters<PlatformApiService['submitContent']>[0],
  ) => ReturnType<PlatformApiService['submitContent']>;
  createCoinbaseOnrampSession: (
    request: Parameters<PlatformApiService['createCoinbaseOnrampSession']>[0],
  ) => ReturnType<PlatformApiService['createCoinbaseOnrampSession']>;
  getBaseUsdcBalance: (
    address: string,
  ) => ReturnType<PlatformApiService['getBaseUsdcBalance']>;
  createVerificationChallenge: (
    request: {
      platform: string;
      handle: string;
      claimantAddress: string;
    },
  ) => ReturnType<PlatformApiService['createVerificationChallenge']>;
  confirmVerification: (
    request: { nonce: string },
  ) => ReturnType<PlatformApiService['confirmVerification']>;
  health: () => ReturnType<PlatformApiService['health']>;
}> = {}): PlatformApiService {
  return {
    resolveChannel: overrides.resolveChannel ?? (async () => ({
      platform: 'twitter',
      channelId: 'twitter:uid:12345678',
      handle: '@alice',
      displayName: 'Alice',
    })),
    resolveWebsiteBeneficiary: overrides.resolveWebsiteBeneficiary ?? (async (domain) => ({
      namespace: 'dns' as const,
      canonicalIdentifier: domain,
      reachable: true,
    })),
    resolveContent: overrides.resolveContent ?? (async () => ({
      platform: 'twitter',
      channelId: 'twitter:uid:12345678',
      contentSuffix: '18347',
      canonicalId: 'twitter:uid:12345678:18347',
      metadata: {},
    })),
    getLocalContentContext: overrides.getLocalContentContext ?? (async () => ({
      target: {
        platform: 'twitter',
        canonicalId: 'twitter:uid:12345678:18347',
        channelId: 'twitter:uid:12345678',
        relationship: 'target',
      },
      parentPosts: [],
      quotedPosts: [],
      thread: [],
      replies: [],
      authorRecentPosts: [],
    })),
    listContentSubmissions: overrides.listContentSubmissions ?? (async () => []),
    submitContent: overrides.submitContent ?? (async (request) => request),
    createCoinbaseOnrampSession: overrides.createCoinbaseOnrampSession ?? (async (request) => ({
      destinationAddress: request.address as Address,
      url: 'https://pay.coinbase.com/buy/select-asset?sessionToken=test',
    })),
    getBaseUsdcBalance: overrides.getBaseUsdcBalance ?? (async (address) => ({
      address: address as Address,
      rawBalance: '0',
      formattedBalance: '0',
      addressDeployed: false,
    })),
    createVerificationChallenge: overrides.createVerificationChallenge ?? (async () => ({
      nonce: '0x1111111111111111111111111111111111111111111111111111111111111111' as Hex,
      challengeCode: 'challenge',
      beneficiaryId: 'twitter:uid:12345678',
      handle: '@alice',
      displayName: 'Alice',
      verificationPostTemplate: 'Claiming',
      deadline: 1_700_000_000,
    })),
    confirmVerification: overrides.confirmVerification ?? (async () => ({
      proof: {
        beneficiaryId: 'twitter:uid:12345678',
        claimant: '0x1234567890123456789012345678901234567890' as Address,
        nonce: '0x1111111111111111111111111111111111111111111111111111111111111111' as Hex,
        deadline: 1_700_000_000,
        proofHash: '0x22' as Hex,
        verifierSignature: '0x11' as Hex,
      },
    })),
    health: overrides.health ?? (() => ({ ok: true })),
  } as unknown as PlatformApiService;
}
