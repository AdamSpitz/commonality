import { useEffect, useState } from 'react'
import { Link, Stack, Typography } from '@mui/material'
import { getUserSocialData } from '@commonality/sdk/signer-profiles'
import { useMachinery } from '@ui/shared'
import { parseContactUrl } from '../lib/causeRoster'

function contactLabel(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'mailto:') {
      return parsed.pathname || url.replace(/^mailto:/i, '')
    }
    return parsed.hostname.replace(/^www\./, '') + (parsed.pathname === '/' ? '' : parsed.pathname)
  } catch {
    return url
  }
}

function explorerAddressUrl(address: string): string {
  const base = (import.meta.env.VITE_BLOCK_EXPLORER_URL || 'https://etherscan.io').replace(/\/$/, '')
  return `${base}/address/${address}`
}

function organizerLabel(ensName: string | null | undefined, twitterHandle: string | null | undefined): string | null {
  if (ensName) return ensName
  if (twitterHandle) return twitterHandle.startsWith('@') ? twitterHandle : `@${twitterHandle}`
  return null
}

interface OrganizerIdentityProps {
  address: string
  contactUrl?: string
}

/**
 * Public organizer identity: a name when one exists, otherwise just the word
 * "Organizer". The raw address stays in the link target and tooltip.
 * Not an inbox — Commonality does not send (ADR 0011).
 */
export function OrganizerIdentity({ address, contactUrl }: OrganizerIdentityProps) {
  const machinery = useMachinery()
  const [name, setName] = useState<string | null>(null)
  const contact = parseContactUrl(contactUrl)

  useEffect(() => {
    let cancelled = false
    setName(null)
    getUserSocialData(machinery, address)
      .then((data) => {
        if (!cancelled) setName(organizerLabel(data?.ensName, data?.twitterHandle))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [machinery, address])

  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="baseline"
      flexWrap="wrap"
      useFlexGap
      data-testid="organizer-identity"
      sx={{ mt: 0.5 }}
    >
      <Typography variant="body2" component="span">
        <Link
          href={explorerAddressUrl(address)}
          data-testid="organizer-link"
          title={address}
          underline="hover"
          rel="noopener noreferrer"
          target="_blank"
          color="text.secondary"
        >
          {name ? `Organizer: ${name}` : 'Organizer'}
        </Link>
      </Typography>
      {contact && (
        <Link
          href={contact}
          data-testid="organizer-contact-url"
          underline="hover"
          rel="noopener noreferrer"
          target={contact.startsWith('mailto:') ? undefined : '_blank'}
          sx={{ fontSize: '0.875rem' }}
        >
          {contactLabel(contact)}
        </Link>
      )}
    </Stack>
  )
}
