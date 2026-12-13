import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CauseDraft } from '../lib/causeStore'

const machinery = {}
vi.mock('../../shared', () => ({ useMachinery: () => machinery }))

const store = { local: undefined as CauseDraft | undefined }
vi.mock('../lib/causeStore', () => ({
  findCauseByStable: () => store.local,
  getCause: (id: string) => (store.local?.id === id ? store.local : undefined),
}))

vi.mock('../lib/causeRoster', async () => {
  const actual = await vi.importActual<typeof import('../lib/causeRoster')>('../lib/causeRoster')
  return {
    ...actual,
    resolveRosterCid: vi.fn(),
    loadRosterDocument: vi.fn(),
    loadPlankTexts: vi.fn(async () => new Map()),
  }
})

import { loadRosterDocument, resolveRosterCid } from '../lib/causeRoster'
import { useCauseFromRoute } from './useCauseFromRoute'

const OWNER = '0x1111111111111111111111111111111111111111'

function rosterWithMediator(name: string) {
  return {
    document: {} as never,
    fields: { title: `Title ${name}`, summary: '', plankCids: [], mediator: { name } } as never,
  }
}

function wrapperAt(path: string) {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cause/:owner/:slugPart/mediator" element={children} />
        <Route path="/cause/local/:causeId" element={children} />
      </Routes>
    </MemoryRouter>
  )
}

const localCopy: CauseDraft = {
  id: 'local-1',
  slug: 'water',
  founderAddress: OWNER,
  title: 'Local title',
  planks: [],
  mediator: { name: 'local mediator' } as never,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
} as CauseDraft

describe('useCauseFromRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.local = undefined
  })

  it('shows the pinned version even when this device has a local copy', async () => {
    store.local = localCopy
    vi.mocked(loadRosterDocument).mockImplementation(async (_m, cid) => (
      cid === 'bafypinned' ? rosterWithMediator('pinned mediator') : rosterWithMediator('latest mediator')
    ))
    const { result } = renderHook(() => useCauseFromRoute(), {
      wrapper: wrapperAt(`/cause/${OWNER}/water@bafypinned/mediator`),
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(resolveRosterCid).not.toHaveBeenCalled()
    expect(result.current.cause?.mediator).toEqual({ name: 'pinned mediator' })
    expect(result.current.cause?.rosterCid).toBe('bafypinned')
    // Local id is kept so organizer edits still patch the local row.
    expect(result.current.cause?.id).toBe('local-1')
  })

  it('lets published fields win on an unpinned link', async () => {
    store.local = localCopy
    vi.mocked(resolveRosterCid).mockResolvedValue('bafylatest')
    vi.mocked(loadRosterDocument).mockResolvedValue(rosterWithMediator('latest mediator'))
    const { result } = renderHook(() => useCauseFromRoute(), {
      wrapper: wrapperAt(`/cause/${OWNER}/water/mediator`),
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.cause?.title).toBe('Title latest mediator')
  })

  it('hides the previous cause while a different pinned version is loading', async () => {
    store.local = localCopy
    let resolveNext!: (roster: ReturnType<typeof rosterWithMediator>) => void
    const next = new Promise<ReturnType<typeof rosterWithMediator>>((resolve) => { resolveNext = resolve })
    vi.mocked(loadRosterDocument).mockImplementation(async (_machinery, cid) => (
      cid === 'bafypinned' ? rosterWithMediator('first') : next
    ))
    const { result } = renderHook(() => ({ ...useCauseFromRoute(), navigate: useNavigate() }), {
      wrapper: wrapperAt(`/cause/${OWNER}/water@bafypinned/mediator`),
    })
    await waitFor(() => expect(result.current.cause?.title).toBe('Title first'))
    const updatePreviousCause = result.current.setCause

    act(() => result.current.navigate(`/cause/${OWNER}/water@bafynext/mediator`))
    expect(result.current.loading).toBe(true)
    expect(result.current.cause).toBeUndefined()
    act(() => updatePreviousCause(localCopy))
    expect(result.current.cause).toBeUndefined()

    resolveNext(rosterWithMediator('second'))
    await waitFor(() => expect(result.current.cause?.title).toBe('Title second'))
    expect(result.current.cause?.rosterCid).toBe('bafynext')
  })

  it('falls back to the local copy when nothing is published', async () => {
    store.local = localCopy
    vi.mocked(resolveRosterCid).mockResolvedValue(null)
    const { result } = renderHook(() => useCauseFromRoute(), {
      wrapper: wrapperAt(`/cause/${OWNER}/water/mediator`),
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.cause).toBe(localCopy)
  })

  it('reports an error when neither a local copy nor a published one exists', async () => {
    vi.mocked(resolveRosterCid).mockResolvedValue(null)
    const { result } = renderHook(() => useCauseFromRoute(), {
      wrapper: wrapperAt(`/cause/${OWNER}/water/mediator`),
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.cause).toBeUndefined()
    expect(result.current.error).toMatch(/No published cause/)
  })
})
