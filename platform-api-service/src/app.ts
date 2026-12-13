import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { createRateLimiter } from './rateLimit.js';
import { toErrorResponse } from './errors.js';
import type { PlatformApiService } from './service.js';
import type { PlatformApiServiceConfig } from './config.js';
import { parseContentSubmission } from './submissions.js';
import { handleSponsoredGasPaymasterRpc } from './sponsoredGasPaymaster.js';
import { relayClaimTicket } from './claimTicketRelay.js';
import { createClaimTicketRelayChain } from './claimTicketChain.js';
import type { PolicyBundleRuntime } from '@commonality/sdk/policy-lists';
import { createPolicyContentGatewayHandler } from './policyContentGateway.js';

export function createApp(
  service: PlatformApiService,
  config: PlatformApiServiceConfig,
  policyRuntime?: PolicyBundleRuntime,
): express.Express {
  const app = express();
  app.use(createCorsMiddleware(config));
  app.use(express.json());

  if (policyRuntime && config.policyContentGatewayUrl) {
    const policyContentLimiter = createRateLimiter({
      windowMs: config.policyContentRateLimitWindowMs ?? 60_000,
      maxRequests: config.policyContentRateLimitMaxRequests ?? 60,
      message: 'Too many content gateway requests. Please wait before trying again.',
    });
    app.get('/policy-content/:cid', policyContentLimiter, handleRoute(createPolicyContentGatewayHandler({
      runtime: policyRuntime,
      upstreamGatewayUrl: config.policyContentGatewayUrl,
      maxContentBytes: config.policyContentMaxBytes,
      timeoutMs: config.policyContentTimeoutMs,
    })));
  }

  const resolveLimiter = createRateLimiter({
    windowMs: config.resolveRateLimitWindowMs,
    maxRequests: config.resolveRateLimitMaxRequests,
    message: 'Too many resolution requests. Please wait before trying again.',
  });

  const verifyLimiter = createRateLimiter({
    windowMs: config.verifyRateLimitWindowMs,
    maxRequests: config.verifyRateLimitMaxRequests,
    message: 'Too many verification requests. Please wait before trying again.',
  });

  const submissionLimiter = createRateLimiter({
    windowMs: config.submissionRateLimitWindowMs,
    maxRequests: config.submissionRateLimitMaxRequests,
    message: 'Too many content submission requests. Please wait before trying again.',
  });

  const onrampLimiter = createRateLimiter({
    windowMs: config.onrampRateLimitWindowMs,
    maxRequests: config.onrampRateLimitMaxRequests,
    message: 'Too many on-ramp requests. Please wait before trying again.',
  });

  app.post('/resolve/channel', resolveLimiter, handleRoute(async (req: Request, res: Response) => {
    const { platform, handle } = req.body as {
      platform?: string;
      handle?: string;
    };

    if (typeof platform !== 'string' || typeof handle !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required fields: platform, handle',
      });
      return;
    }

    res.json(await service.resolveChannel(platform, handle));
  }));

  app.post('/resolve/website-beneficiary', resolveLimiter, handleRoute(async (req: Request, res: Response) => {
    const { domain } = req.body as { domain?: string };
    if (typeof domain !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required field: domain',
      });
      return;
    }

    res.json(await service.resolveWebsiteBeneficiary(domain));
  }));

  app.post('/resolve/content', resolveLimiter, handleRoute(async (req: Request, res: Response) => {
    const { url, fresh } = req.body as { url?: string; fresh?: boolean };
    if (fresh !== undefined && typeof fresh !== 'boolean') {
      res.status(400).json({ error: 'invalid_request', message: 'fresh must be a boolean' });
      return;
    }
    if (typeof url !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required field: url',
      });
      return;
    }

    res.json(await service.resolveContent(url, { fresh }));
  }));

  app.post('/context/local', resolveLimiter, handleRoute(async (req: Request, res: Response) => {
    const { url, canonicalId, authorRecentLimit, threadLimit, repliesLimit } = req.body as {
      url?: string;
      canonicalId?: string;
      authorRecentLimit?: number;
      threadLimit?: number;
      repliesLimit?: number;
    };

    if (typeof url !== 'string' && typeof canonicalId !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required field: url or canonicalId',
      });
      return;
    }

    res.json(await service.getLocalContentContext(removeUndefinedValues({
      url,
      canonicalId,
      authorRecentLimit,
      threadLimit,
      repliesLimit,
    })));
  }));

  app.get('/content-submission', submissionLimiter, handleRoute(async (_req: Request, res: Response) => {
    res.json(await service.listContentSubmissions());
  }));

  app.post('/content-submission', submissionLimiter, handleRoute(async (req: Request, res: Response) => {
    const submission = parseContentSubmission(req.body);
    const created = await service.submitContent(submission);
    res.status(201).json(created);
  }));

  app.post('/onramp/coinbase/session', onrampLimiter, handleRoute(async (req: Request, res: Response) => {
    const { address, clientIp, presetFiatAmount, fiatCurrency } = req.body as {
      address?: string;
      clientIp?: string;
      presetFiatAmount?: string;
      fiatCurrency?: string;
    };

    if (typeof address !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required field: address',
      });
      return;
    }

    res.json(await service.createCoinbaseOnrampSession(removeUndefinedValues({
      address,
      clientIp,
      presetFiatAmount,
      fiatCurrency,
    })));
  }));

  app.get('/onramp/base-usdc-balance', onrampLimiter, handleRoute(async (req: Request, res: Response) => {
    const address = req.query.address;
    if (typeof address !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required query parameter: address',
      });
      return;
    }

    res.json(await service.getBaseUsdcBalance(address));
  }));

  const claimRelayLimiter = createRateLimiter({
    windowMs: config.resolveRateLimitWindowMs,
    maxRequests: config.resolveRateLimitMaxRequests,
    message: 'Too many claim relay requests. Please wait before trying again.',
  });

  app.post('/claim-ticket/redeem', claimRelayLimiter, handleRoute(async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (JSON.stringify(body).length > 16_384) {
      res.status(400).json({ error: 'invalid_request', message: 'Claim relay request is too large.' });
      return;
    }
    const result = await relayClaimTicket({
      chainId: config.claimTicketChainId,
      factoryAddress: config.claimTicketFactoryAddress,
      maxGas: config.claimTicketMaxGas,
      minSignerBalance: config.claimTicketMinSignerBalance,
    }, {
      project: typeof body.project === 'string' ? body.project : undefined,
      destination: typeof body.destination === 'string' ? body.destination : undefined,
      transitAddress: typeof body.transitAddress === 'string' ? body.transitAddress : undefined,
      transitSignature: typeof body.transitSignature === 'string' ? body.transitSignature : undefined,
      destinationSignature: typeof body.destinationSignature === 'string' ? body.destinationSignature : undefined,
      deadline: typeof body.deadline === 'string' ? body.deadline : undefined,
    }, createClaimTicketRelayChain(config));
    res.json(result);
  }));

  app.post('/sponsored-gas/paymaster', onrampLimiter, (req: Request, res: Response) => {
    res.json(handleSponsoredGasPaymasterRpc(req.body, {
      deployerGasTankAddress: config.deployerGasTankAddress,
      deployerGasTankPaymasterV06Address: config.deployerGasTankPaymasterV06Address,
      statementGasTankAddress: config.statementGasTankAddress,
      statementGasTankPaymasterV06Address: config.statementGasTankPaymasterV06Address,
      beliefsAddress: config.beliefsAddress,
    }));
  });

  app.post('/verify/challenge', verifyLimiter, handleRoute(async (req: Request, res: Response) => {
    const { platform, handle, claimantAddress } = req.body as {
      platform?: string;
      handle?: string;
      claimantAddress?: string;
    };

    if (
      typeof platform !== 'string' ||
      typeof handle !== 'string' ||
      typeof claimantAddress !== 'string'
    ) {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required fields: platform, handle, claimantAddress',
      });
      return;
    }

    res.json(await service.createVerificationChallenge({
      platform,
      handle,
      claimantAddress,
    }));
  }));

  app.post('/verify/confirm', verifyLimiter, handleRoute(async (req: Request, res: Response) => {
    const { nonce } = req.body as { nonce?: string };
    if (typeof nonce !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Missing required field: nonce',
      });
      return;
    }

    res.json(await service.confirmVerification({ nonce }));
  }));

  app.get('/health', (_req: Request, res: Response) => {
    res.json(service.health());
  });

  return app;
}

function isOperatorOnlyCorsPath(path: string): boolean {
  return path === '/onramp' || path.startsWith('/onramp/');
}

function createCorsMiddleware(config: PlatformApiServiceConfig) {
  const allowAnyOrigin = config.corsAllowedOrigins === '*';
  const allowedOrigins = allowAnyOrigin ? undefined : new Set(config.corsAllowedOrigins);

  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const requestHeaders = req.headers['access-control-request-headers'];
    // Vertical sites call resolve, policy, verify, claim relay, and sponsored gas
    // from hostnames this operator does not control. The allowlist only gates
    // Coinbase onramp, which uses operator credentials. Other abuse limits are
    // rate limits and the paymaster's call restrictions, not Origin.
    const unrestricted = allowAnyOrigin || !isOperatorOnlyCorsPath(req.path);
    const isAllowedOrigin = typeof origin === 'string' &&
      (unrestricted || allowedOrigins?.has(origin) === true);

    if (isAllowedOrigin && typeof origin === 'string') {
      res.setHeader('Access-Control-Allow-Origin', unrestricted ? '*' : origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        typeof requestHeaders === 'string' && requestHeaders.trim()
          ? requestHeaders
          : 'Content-Type',
      );
      res.setHeader('Access-Control-Max-Age', '600');
      res.setHeader(
        'Access-Control-Expose-Headers',
        'x-commonality-policy-digest, x-commonality-policy-status',
      );

      if (!unrestricted) {
        res.setHeader('Vary', appendVaryHeader(res.getHeader('Vary'), 'Origin'));
      }
      if (typeof requestHeaders === 'string' && requestHeaders.trim()) {
        res.setHeader(
          'Vary',
          appendVaryHeader(res.getHeader('Vary'), 'Access-Control-Request-Headers'),
        );
      }
    }

    if (req.method === 'OPTIONS') {
      if (typeof origin === 'string' && !isAllowedOrigin) {
        res.status(403).json({
          error: 'cors_origin_not_allowed',
          message: `Origin is not allowed by CORS: ${origin}`,
        });
        return;
      }

      res.status(204).end();
      return;
    }

    next();
  };
}

function handleRoute(
  handler: (req: Request, res: Response) => Promise<void>,
) {
  return async (req: Request, res: Response) => {
    try {
      await handler(req, res);
    } catch (error) {
      const response = toErrorResponse(error);
      res.status(response.status).json(response.body);
    }
  };
}

function removeUndefinedValues<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}

function appendVaryHeader(
  existing: number | string | string[] | undefined,
  value: string,
): string {
  const varyValues = new Set(
    (Array.isArray(existing) ? existing.join(',') : typeof existing === 'string' ? existing : '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
  varyValues.add(value);
  return [...varyValues].join(', ');
}
