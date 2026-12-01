import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrganizerIdentity } from './OrganizerIdentity'

const getUserSocialData = vi.fn()

vi.mock('@ui/shared', () => ({
  useMachinery: () => ({}),
}))

vi.mock('@commonality/sdk/signer-profiles', () => ({
  getUserSocialData: (...args: unknown[]) => getUserSocialData(...args),
}))

afterEach(() => {
  cleanup()
  getUserSocialData.mockReset()
})

describe('OrganizerIdentity', () => {
  const address = '0x1111111111111111111111111111111111111111'

  it('links the word Organizer without printing a raw address', async () => {
    getUserSocialData.mockResolvedValue(null)
    render(<OrganizerIdentity address={address} />)
    const link = screen.getByTestId('organizer-link')
    expect(link).toHaveTextContent('Organizer')
    expect(link).not.toHaveTextContent(address)
    expect(link).toHaveAttribute('title', address)
    expect(link.getAttribute('href')).toContain(`/address/${address}`)
    expect(screen.queryByTestId('organizer-contact-url')).toBeNull()
  })

  it('shows an ENS name in the organizer line', async () => {
    getUserSocialData.mockResolvedValue({ ensName: 'ada.eth', twitterHandle: null })
    render(<OrganizerIdentity address={address} />)
    await waitFor(() => {
      expect(screen.getByTestId('organizer-link')).toHaveTextContent('Organizer: ada.eth')
    })
  })

  it('links a published https pointer', () => {
    getUserSocialData.mockResolvedValue(null)
    render(<OrganizerIdentity address={address} contactUrl="https://example.com/me" />)
    const link = screen.getByTestId('organizer-contact-url')
    expect(link).toHaveAttribute('href', 'https://example.com/me')
  })

  it('drops javascript URLs', () => {
    getUserSocialData.mockResolvedValue(null)
    render(<OrganizerIdentity address={address} contactUrl="javascript:alert(1)" />)
    expect(screen.queryByTestId('organizer-contact-url')).toBeNull()
  })
})
