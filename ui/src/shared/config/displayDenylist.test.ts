import { beforeEach, describe, expect, it, vi } from 'vitest'
import { displayPolicyFromDenylist, isCidDeniedByDisplayDenylist, loadDisplayDenylist } from './displayDenylist'
import { loadRuntimeConfig } from './runtimeConfig'

describe('display denylist', () => {
  beforeEach(async () => {
    vi.resetModules()
    vi.unstubAllGlobals()
    await loadRuntimeConfig('/missing-config.json')
  })

  it('does not load the legacy standalone denylist for Civility', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(loadDisplayDenylist('civility')).resolves.toEqual({
      deniedCids: [],
      honoredRetractors: [],
      deniedProjects: [],
      deniedDomains: [],
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('normalizes ipfs URIs when checking denied CIDs', () => {
    expect(isCidDeniedByDisplayDenylist('ipfs://BAFYDENIED/path', { deniedCids: ['bafydenied'], honoredRetractors: [], deniedProjects: [], deniedDomains: [] })).toBe(true)
    expect(isCidDeniedByDisplayDenylist('ipfs://bafyallowed', { deniedCids: ['bafydenied'], honoredRetractors: [], deniedProjects: [], deniedDomains: [] })).toBe(false)
  })

  it('loads the denylist from runtime config', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/config.json') {
        return new Response(JSON.stringify({ VITE_DISPLAY_DENYLIST_URL: '/denylist.json' }), { status: 200 })
      }
      return new Response(JSON.stringify({ deniedCids: ['ipfs://BAFYDENIED'] }), { status: 200 })
    }))

    await loadRuntimeConfig('/config.json')
    const denylist = await loadDisplayDenylist()

    expect(denylist.deniedCids).toEqual(['bafydenied'])
    expect(denylist.honoredRetractors).toEqual([])
    expect(denylist.deniedProjects).toEqual([])
    expect(denylist.deniedDomains).toEqual([])
  })

  it('hides a project address or beneficiary domain from the operator list', async () => {
    vi.resetModules()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/config.json') {
        return new Response(JSON.stringify({ VITE_DISPLAY_DENYLIST_URL: '/denylist.json' }), { status: 200 })
      }
      return new Response(JSON.stringify({
        deniedProjects: ['0xaaaa000000000000000000000000000000000001'],
        deniedDomains: ['https://www.RedCross.org/donate'],
      }), { status: 200 })
    }))

    const runtime = await import('./runtimeConfig')
    const denylistModule = await import('./displayDenylist')
    await runtime.loadRuntimeConfig('/config.json')
    const denylist = await denylistModule.loadDisplayDenylist('commonality')

    expect(denylistModule.isProjectDeniedByDisplayDenylist('0xaaaa000000000000000000000000000000000001', denylist)).toBe(true)
    expect(denylistModule.isDomainDeniedByDisplayDenylist('redcross.org', denylist)).toBe(true)
    expect(denylistModule.isDomainDeniedByDisplayDenylist('other.org', denylist)).toBe(false)
  })

  it('normalizes honored retractors for CID-first read policy', () => {
    const retractor = '0xaaaa000000000000000000000000000000000001'
    const denylist = {
      deniedCids: [],
      honoredRetractors: [retractor as `0x${string}`],
      deniedProjects: [],
      deniedDomains: [],
    }

    expect(displayPolicyFromDenylist(denylist)).toEqual({
      honoredRetractors: ['0xaaaa000000000000000000000000000000000001'],
    })
  })
})
