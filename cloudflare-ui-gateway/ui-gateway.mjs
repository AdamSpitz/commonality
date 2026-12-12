const IPNS_BY_SUBDOMAIN = {
  testnet: 'IPNS_COMMONALITY',
  commonality: 'IPNS_COMMONALITY',
  lazygiving: 'IPNS_LAZYGIVING',
  tally: 'IPNS_TALLY',
  'content-funding': 'IPNS_CONTENT_FUNDING',
  civility: 'IPNS_CIVILITY',
  'common-sense-majority': 'IPNS_COMMON_SENSE_MAJORITY',
}

const CID_CACHE_TTL_SECONDS = 5 * 60
const CACHEABLE_STATUS_MIN = 200
const CACHEABLE_STATUS_MAX = 399
const EDGE_RESPONSE_TTL_SECONDS = 24 * 60 * 60
const BROWSER_RESPONSE_TTL_SECONDS = 60
const FALLBACK_GATEWAY_ORIGINS = ['https://ipfs.io', 'https://w3s.link']
const EDGE_CACHE_VERSION = 'v2'
const GATEWAY_FETCH_TIMEOUT_MS = 4_000

// Best-effort per-isolate cache. This is only a fallback/latency optimization;
// it is not shared globally across Worker isolates.
const inMemoryCidCache = new Map()

export default {
  async fetch(request, env, ctx) {
    return proxyUiRequest(request, env, ctx)
  },
}

export async function proxyUiRequest(request, env, ctx = undefined) {
  const requestUrl = new URL(request.url)
  const subdomain = requestUrl.hostname.split('.')[0]
  const ipnsKey = IPNS_BY_SUBDOMAIN[subdomain]

  if (!ipnsKey) {
    return new Response(`Unknown UI subdomain: ${subdomain}`, { status: 404 })
  }

  const servingTestData = requestUrl.pathname === '/test-data' || requestUrl.pathname.startsWith('/test-data/')
  const resolvedIpnsKey = servingTestData ? 'IPNS_TEST_DATA' : ipnsKey
  const ipnsName = env[resolvedIpnsKey]
  if (!isTestnetHost(requestUrl.hostname)) {
    // Production hostnames are not an IPNS deploy target. An empty pointer is
    // the pre-publish holding page. A filled one would serve mainnet through
    // the testnet mechanism; refuse it. See workflow/deployment.md.
    if (ipnsName) {
      return new Response('Mainnet UI is not served through this IPNS worker. See workflow/deployment.md.', { status: 500 })
    }
    return holdingPage(request)
  }
  if (!ipnsName) {
    return new Response(`Worker misconfigured: missing binding ${resolvedIpnsKey}`, { status: 500 })
  }

  const gatewayOrigins = getGatewayOrigins(env)
  if (gatewayOrigins.length === 0) {
    return new Response('Worker misconfigured: missing IPFS gateway origin', { status: 500 })
  }

  let cid
  try {
    cid = await resolveToCid(ipnsName, env)
  } catch (err) {
    return new Response(`Failed to resolve IPNS name: ${err.message}`, { status: 502 })
  }

  const upstreamPath = servingTestData
    ? (requestUrl.pathname.slice('/test-data'.length) || '/')
    : requestUrl.pathname
  const upstreamUrls = gatewayOrigins.map((origin) => buildUpstreamUrl(origin, cid, requestUrl, upstreamPath))
  return fetchThroughEdgeCache({ request, requestUrl, upstreamUrls, env, ctx })
}

function isTestnetHost(hostname) {
  return hostname === 'testnet.commonality.works' || hostname.endsWith('.testnet.commonality.works')
}

const TESTNET_SITE = 'https://testnet.commonality.works'

function holdingPage(request) {
  const body = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Commonality</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 4rem auto; padding: 0 1.25rem; line-height: 1.5; color: #1a1a1a; }
  a { color: #0b57d0; }
</style>
<h1>Commonality is not live here yet</h1>
<p>This address is for the real network. Nothing has been published to it yet, so there is nothing to connect a wallet to.</p>
<p>The current site is on the test network: <a href="${TESTNET_SITE}">${TESTNET_SITE}</a></p>
`
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=60',
    },
  })
}

function getGatewayOrigins(env) {
  const configured = env.IPFS_GATEWAY_ORIGINS
    ? env.IPFS_GATEWAY_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
    : [env.PINATA_GATEWAY_ORIGIN].filter(Boolean)

  return [...new Set([...configured, ...FALLBACK_GATEWAY_ORIGINS])]
}

async function resolveToCid(ipnsName, env) {
  const now = Date.now()
  const inMemoryCached = inMemoryCidCache.get(ipnsName)
  if (inMemoryCached && now - inMemoryCached.resolvedAt < CID_CACHE_TTL_SECONDS * 1000) {
    return inMemoryCached.cid
  }

  const kvCache = env.CID_CACHE
  const kvKey = `ipns:${ipnsName}`
  if (kvCache) {
    const kvCid = await kvCache.get(kvKey)
    if (kvCid) {
      inMemoryCidCache.set(ipnsName, { cid: kvCid, resolvedAt: now })
      return kvCid
    }
  }

  const res = await fetch(`https://name.web3.storage/name/${ipnsName}`)
  if (!res.ok) throw new Error(`IPNS resolve failed: ${res.status}`)

  const { value } = await res.json()
  const cid = parseIpfsPathCid(value)
  if (!cid) throw new Error(`IPNS resolve returned unexpected value: ${value}`)

  inMemoryCidCache.set(ipnsName, { cid, resolvedAt: now })
  if (kvCache) {
    await kvCache.put(kvKey, cid, { expirationTtl: CID_CACHE_TTL_SECONDS })
  }
  return cid
}

function parseIpfsPathCid(value) {
  if (typeof value !== 'string') return undefined
  const match = value.match(/^\/ipfs\/([^/]+)/)
  return match?.[1]
}

function buildUpstreamUrl(gatewayOrigin, cid, requestUrl, pathname = requestUrl.pathname) {
  const upstreamUrl = new URL(`${gatewayOrigin}/ipfs/${cid}${pathname}`)
  upstreamUrl.search = requestUrl.search
  return upstreamUrl
}

async function fetchThroughEdgeCache({ request, requestUrl, upstreamUrls, env, ctx }) {
  if (!canUseEdgeCache(request)) {
    return fetchFromGateways({ request, requestUrl, upstreamUrls, env })
  }

  const edgeCache = globalThis.caches?.default
  if (!edgeCache) {
    return fetchFromGateways({ request, requestUrl, upstreamUrls, env })
  }

  const cacheKey = buildEdgeCacheKey(request, upstreamUrls[0])
  const cached = await edgeCache.match(cacheKey)
  if (cached) {
    return responseForOriginalMethod(request, cached)
  }

  let upstreamResponse = await fetchFromGateways({ request, requestUrl, upstreamUrls, env, forceGet: true })

  if (shouldTrySpaFallback(request, upstreamResponse, upstreamUrls[0])) {
    const fallbackUrls = upstreamUrls.map((upstreamUrl) => {
      const fallbackUrl = new URL(upstreamUrl)
      fallbackUrl.pathname = fallbackUrl.pathname.replace(/\/[^/]*$/, '/index.html')
      fallbackUrl.search = ''
      return fallbackUrl
    })
    const fallbackResponse = await fetchFromGateways({ request, requestUrl, upstreamUrls: fallbackUrls, env, forceGet: true })
    if (fallbackResponse.ok) {
      upstreamResponse = fallbackResponse
    }
  }

  if (isCacheable(upstreamResponse)) {
    const responseToCache = withCacheHeaders(upstreamResponse)
    const put = edgeCache.put(cacheKey, responseToCache.clone())
    if (ctx?.waitUntil) ctx.waitUntil(put)
    else await put
    return responseForOriginalMethod(request, responseToCache)
  }

  return responseForOriginalMethod(request, upstreamResponse)
}

function canUseEdgeCache(request) {
  return request.method === 'GET' || request.method === 'HEAD'
}

function buildEdgeCacheKey(request, upstreamUrl) {
  // Cache by immutable CID path, not by the gateway token-bearing upstream Request.
  // This keeps all hostnames out of the key except the actual CID/path being served.
  return new Request(`https://commonality-ui-cache.local/${EDGE_CACHE_VERSION}${upstreamUrl.pathname}${upstreamUrl.search}`, {
    method: 'GET',
    headers: {
      Accept: request.headers.get('Accept') ?? '',
    },
  })
}

async function fetchFromGateways({ request, requestUrl, upstreamUrls, env, forceGet = false }) {
  let lastResponse
  let lastError

  for (const upstreamUrl of upstreamUrls) {
    try {
      const response = await fetchFromGateway({ request, requestUrl, upstreamUrl, env, forceGet })
      console.log(JSON.stringify({ event: 'ipfsGatewayFetch', gateway: upstreamUrl.origin, path: upstreamUrl.pathname, status: response.status }))
      if (response.ok) return response
      lastResponse = response
      if (response.status === 404) return response
    } catch (err) {
      lastError = err
    }
  }

  if (lastResponse) return lastResponse
  throw lastError ?? new Error('No IPFS gateways configured')
}

async function fetchFromGateway({ request, requestUrl, upstreamUrl, env, forceGet = false }) {
  // Forward only the headers that matter for static content. In particular, do
  // not forward the browser Host/X-Forwarded-Host headers to public IPFS gateways:
  // if they receive alignment.testnet.commonality.works as the forwarded host,
  // they try DNSLink/IPNS for that host instead of serving the /ipfs/{cid} path
  // we constructed.
  const fetchUrl = new URL(upstreamUrl)
  const upstreamHeaders = new Headers()
  const accept = request.headers.get('Accept')
  if (accept) upstreamHeaders.set('Accept', accept)
  const range = request.headers.get('Range')
  if (range) upstreamHeaders.set('Range', range)
  upstreamHeaders.set('X-Commonality-Forwarded-Host', requestUrl.host)
  const pinataOriginHost = env.PINATA_GATEWAY_ORIGIN ? new URL(env.PINATA_GATEWAY_ORIGIN).hostname : ''
  const isPinataGateway = fetchUrl.hostname.endsWith('pinata.cloud') || fetchUrl.hostname === pinataOriginHost
  if (env.PINATA_GATEWAY_KEY && isPinataGateway) {
    upstreamHeaders.set('x-pinata-gateway-token', env.PINATA_GATEWAY_KEY)
    // Dedicated-gateway Host Origins match browser sites, not the mypinata host.
    upstreamHeaders.set('Origin', requestUrl.origin)
    upstreamHeaders.set('Referer', `${requestUrl.origin}/`)
  }

  return fetch(fetchUrl.toString(), {
    body: request.body,
    headers: upstreamHeaders,
    method: forceGet && request.method === 'HEAD' ? 'GET' : request.method,
    redirect: 'follow',
    signal: AbortSignal.timeout(GATEWAY_FETCH_TIMEOUT_MS),
  })
}

function shouldTrySpaFallback(request, response, upstreamUrl) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  if (response.ok) return false
  if (!request.headers.get('Accept')?.includes('text/html')) return false
  return !upstreamUrl.pathname.endsWith('/index.html')
}

function isCacheable(response) {
  return response.status >= CACHEABLE_STATUS_MIN && response.status <= CACHEABLE_STATUS_MAX
}

function withCacheHeaders(response) {
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', `public, max-age=${BROWSER_RESPONSE_TTL_SECONDS}, s-maxage=${EDGE_RESPONSE_TTL_SECONDS}`)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

function responseForOriginalMethod(request, response) {
  if (request.method !== 'HEAD') return response
  return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers })
}
