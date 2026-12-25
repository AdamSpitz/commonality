import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const originalWindow = globalThis.window

describe('domain URL helpers', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    globalThis.window = originalWindow
  })

  it('falls back to the requested path when a domain URL is not configured', async () => {
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(resolveDomainUrlFromConfig({}, 'tally', '/statements')).toBe('/statements')
  })

  it('supports explicit placeholder fallbacks for domains that are not locally routable', async () => {
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(resolveDomainUrlFromConfig({}, 'tally', '/', { fallbackHref: '#' })).toBe('#')
  })

  it('appends paths to configured domain base URLs', async () => {
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: 'https://tally.example' },
        'tally',
        '/statements',
      ),
    ).toBe('https://tally.example/statements')
  })

  it('supports LazyGiving and Tally domain URL keys', async () => {
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(
      resolveDomainUrlFromConfig(
        { VITE_LAZYGIVING_URL: 'https://lazyGiving.example' },
        'lazyGiving',
        '/projects',
      ),
    ).toBe('https://lazyGiving.example/projects')
    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: 'https://tally.example' },
        'tally',
        '/statements',
      ),
    ).toBe('https://tally.example/statements')
  })

  it('preserves hash-router base URLs when appending paths', async () => {
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: 'http://localhost:8080/ipfs/bafy/tally-ui/#/' },
        'tally',
        '/statements',
      ),
    ).toBe('http://localhost:8080/ipfs/bafy/tally-ui/#/statements')
  })

  it('prefers explicit path-hosted URLs over same-naming-layer inference', async () => {
    vi.stubGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'commonality.eth.limo',
        port: '',
      },
    })
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: '../tally/#/' },
        'tally',
        '/statements',
      ),
    ).toBe('../tally/#/statements')
    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: 'https://commonality.eth.limo/testnet/tally/#/' },
        'tally',
        '/statements',
      ),
    ).toBe('https://commonality.eth.limo/testnet/tally/#/statements')
  })

  it('prefers a configured standalone branded domain over the commonality naming layer', async () => {
    vi.stubGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'testnet.commonality.works',
        port: '',
      },
    })
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: 'https://tally.works' },
        'tally',
        '/statements',
      ),
    ).toBe('https://tally.works/statements')
  })

  it('keeps cross-domain links on commonality.works when loaded from commonality.works', async () => {
    vi.stubGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'testnet.commonality.works',
        port: '',
      },
    })
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: 'https://tally.testnet.commonality.eth.limo' },
        'tally',
        '/statements',
      ),
    ).toBe('https://tally.testnet.commonality.works/statements')
  })

  it('keeps cross-domain links on commonality.eth.limo when loaded from commonality.eth.limo', async () => {
    vi.stubGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'tally.testnet.commonality.eth.limo',
        port: '',
      },
    })
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(
      resolveDomainUrlFromConfig(
        { VITE_TALLY_URL: 'https://tally.testnet.commonality.works' },
        'tally',
        '/statements',
      ),
    ).toBe('https://tally.testnet.commonality.eth.limo/statements')
  })

  it('uses hash routes for smart cross-domain links in IPFS mode', async () => {
    vi.stubEnv('VITE_ROUTER_MODE', 'hash')
    vi.stubGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'content-funding.testnet.commonality.eth.limo',
        port: '',
      },
    })
    const { resolveDomainUrlFromConfig, resolveLinkHref } = await import('./domainUrls')

    expect(resolveDomainUrlFromConfig({}, 'content-funding', '/content')).toBe(
      'https://content-funding.testnet.commonality.eth.limo/#/content',
    )
    expect(resolveDomainUrlFromConfig({}, 'common-sense-majority', '/tally')).toBe('/tally')
    expect(resolveLinkHref({ domain: 'tally', path: '/statements' })).toBe(
      'https://tally.testnet.commonality.eth.limo/#/statements',
    )
  })

  it('links from the eth.limo apex to subdomains under commonality.eth.limo', async () => {
    vi.stubGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'commonality.eth.limo',
        port: '',
      },
    })
    const { resolveDomainUrlFromConfig } = await import('./domainUrls')

    expect(resolveDomainUrlFromConfig({}, 'commonality', '/docs')).toBe('https://commonality.eth.limo/docs')
    expect(resolveDomainUrlFromConfig({}, 'tally', '/statements')).toBe('https://tally.commonality.eth.limo/statements')
  })
})
