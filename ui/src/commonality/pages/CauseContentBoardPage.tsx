import { useCauseFromRoute } from '../hooks/useCauseFromRoute'
import {
  Alert, Box, Button, CircularProgress, Link as MuiLink, Paper, Stack, Typography,
} from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import { getChannelDisplayLabels, useContentFundingState } from '@ui/content-funding'
import { useTrustedContentAttesters } from '@ui/shared'
import {
  contentChannelPath,
  contentItemPublicUrl,
  selectAlignedContentItems,
} from '../lib/alignedContent'
import {
  causePath,
  publishedPlanks,
} from '../lib/causeStore'

export function CauseContentBoardPage() {
  const { channels, contentAttestations, channelDisplayMetadata, loading: contentLoading, error: contentError } =
    useContentFundingState()
  const trustedContentAttesters = useTrustedContentAttesters()

  const { cause, loading: loadingCause, error: loadError } = useCauseFromRoute()

  if (loadingCause && !cause) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (!cause) {
    return (
      <Stack spacing={2}>
        <Alert severity="warning" sx={{ borderRadius: 2 }}>
          {loadError || 'Cause not found on this device.'}
        </Alert>
        <Button component={RouterLink} to="/causes" sx={{ textTransform: 'none' }}>
          Back to cause boards
        </Button>
      </Stack>
    )
  }

  const plankCids = publishedPlanks(cause).map((plank) => plank.cid!).filter(Boolean)
  const items = selectAlignedContentItems(
    channels,
    contentAttestations,
    plankCids,
    trustedContentAttesters.map((entry) => entry.address),
  )
  const backTo = causePath(cause)

  return (
    <Stack spacing={2.5} data-testid="cause-content-board">
      <Button component={RouterLink} to={backTo} sx={{ textTransform: 'none', alignSelf: 'flex-start' }}>
        ← Back to cause board
      </Button>

      <Box>
        <Typography variant="overline" sx={{ letterSpacing: '0.14em', fontWeight: 700, color: 'primary.main' }}>
          Content board
        </Typography>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 800 }}>
          Social-media content aligned with this cause
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Posts, videos, and essays attested as advancing one of this cause&apos;s published
          statements — not a sitewide creator directory.
        </Typography>
      </Box>

      {plankCids.length === 0 && (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          Publish a statement before a content board can show aligned social-media work.
        </Alert>
      )}

      {contentError && <Alert severity="warning" sx={{ borderRadius: 2 }}>{contentError}</Alert>}

      {plankCids.length > 0 && contentLoading && (
        <Stack direction="row" spacing={1} alignItems="center">
          <CircularProgress size={18} />
          <Typography variant="body2" color="text.secondary">Loading aligned content…</Typography>
        </Stack>
      )}

      {plankCids.length > 0 && !contentLoading && items.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No social-media content is attested to these statements yet.
        </Typography>
      )}

      <Stack spacing={1.25}>
        {items.map((item) => {
          const publicUrl = contentItemPublicUrl(item.canonicalId)
          const channelPath = contentChannelPath(item.channelCanonicalId)
          const labels = getChannelDisplayLabels(
            item.channelCanonicalId,
            item.channelCanonicalId ? channelDisplayMetadata.get(item.channelCanonicalId) : undefined,
          )
          return (
            <Paper
              key={`${item.canonicalId}:${item.contractAddress}`}
              elevation={0}
              sx={{ p: 1.75, borderRadius: 2, border: '1px solid', borderColor: 'divider' }}
            >
              <Typography variant="subtitle2" sx={{ fontWeight: 700, wordBreak: 'break-all' }}>
                {item.canonicalId}
              </Typography>
              {labels.primary && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                  {labels.primary}
                  {labels.secondary ? ` · ${labels.secondary}` : ''}
                </Typography>
              )}
              <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                {publicUrl && (
                  <MuiLink href={publicUrl} target="_blank" rel="noopener noreferrer" variant="body2">
                    View post
                  </MuiLink>
                )}
                {channelPath && (
                  <MuiLink component={RouterLink} to={channelPath} variant="body2">
                    Channel contract
                  </MuiLink>
                )}
              </Stack>
            </Paper>
          )
        })}
      </Stack>
    </Stack>
  )
}
