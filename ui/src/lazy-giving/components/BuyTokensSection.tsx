import { Paper, Typography, Stack, Box, TextField, Button, Alert, FormControlLabel, Switch, MenuItem, Select, FormControl, InputLabel, CircularProgress, Card, CardActionArea, Chip, Link, Radio, RadioGroup } from '@mui/material'
import type { AlertColor } from '@mui/material'
import type { Note } from '@commonality/sdk/delegation'
import type { Project, ProjectToken, AssuranceContract } from '@commonality/sdk/lazy-giving'
import { AssuranceContractAbi, DelegatableNotesAbi } from '@commonality/sdk/abis'
import { getNotesByOwner, getDelegationChain, purchaseFromPrimaryMarketWithNotes } from '@commonality/sdk/delegation'
import { buyProjectTokens, donateNormally } from '@commonality/sdk/lazy-giving'
import { ETH_CURRENCY, getWriteClientCapabilities } from '@commonality/sdk/utils'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useMachinery } from '../../shared'
import { useWriteClients } from '../../shared'
import { formatCurrencyAmount, MoneyText } from '../../shared/funding'
import { getDomainUrl } from '../../shared'
import { AccountAddress, humanizeTxError } from '../../shared'
import { isDelegate, noteScopedKey } from '../../delegation'
import { parseUnits } from 'viem'
import { allocatePurchaseAmount } from '../purchaseAllocation'
import { ContributionNotificationEmail } from './ContributionNotificationEmail'
import { createCoinbaseOnrampSession, getBaseUsdcBalance } from '../onrampClient'
import { WalletButton } from '../../shared/components/WalletButton'
import { getRuntimeConfigValue } from '../../shared'
import { givingOptionLabel } from '../utils'

interface BuyTokensSectionProps {
  project: Project
  tokens: ProjectToken[]
  address: string | undefined
  onProjectRefresh: () => void | Promise<void>
  tokenImages?: Record<string, string>
  tokenLabels?: Record<string, string>
  preferredMoneySourceKey?: string
  donationOnly?: boolean
}

function getDelegatableNotesContract(address?: string) {
  const addr = address ?? import.meta.env.VITE_DELEGATABLE_NOTES_CONTRACT_ADDRESS
  if (!addr) return null
  return { address: addr as `0x${string}`, abi: DelegatableNotesAbi }
}

export function BuyTokensSection({ project, tokens, address, onProjectRefresh, tokenImages = {}, tokenLabels = {}, preferredMoneySourceKey, donationOnly = false }: BuyTokensSectionProps) {
  const writeClients = useWriteClients(address)
  const machinery = useMachinery()

  // Direct purchase state
  const [giveAmount, setGiveAmount] = useState('')
  const [selectedAddOns, setSelectedAddOns] = useState<Record<string, boolean>>({})
  const [buying, setBuying] = useState(false)
  const [buyError, setBuyError] = useState<string | null>(null)
  const [buySuccess, setBuySuccess] = useState<string | null>(null)
  const [buyTxUrl, setBuyTxUrl] = useState<string | null>(null)
  const [selectedKind, setContributionKind] = useState<'scout' | 'donation'>('scout')
  const contributionKind = donationOnly ? 'donation' : selectedKind
  const [refreshingContributionStatus, setRefreshingContributionStatus] = useState(false)
  const [onrampLoading, setOnrampLoading] = useState(false)
  const [onrampPolling, setOnrampPolling] = useState(false)
  const [onrampUrl, setOnrampUrl] = useState<string | null>(null)
  const [onrampStatus, setOnrampStatus] = useState<string | null>(null)
  const [onrampStatusSeverity, setOnrampStatusSeverity] = useState<AlertColor>('info')
  const [onrampError, setOnrampError] = useState<string | null>(null)
  const [onrampBalanceRaw, setOnrampBalanceRaw] = useState<bigint | null>(null)

  // "Fund with delegatable note" state
  const [selectedUseNote, setUseNote] = useState(Boolean(preferredMoneySourceKey))
  const useNote = !donationOnly && selectedUseNote
  const [notes, setNotes] = useState<Note[]>([])
  const [notesLoading, setNotesLoading] = useState(false)
  const [selectedNoteId, setSelectedNoteId] = useState<string>('')
  const [noteQuantities, setNoteQuantities] = useState<Record<string, string>>({})
  const [moneySourceNotice, setMoneySourceNotice] = useState<string | null>(null)

  const delegatableNotesEnabled = !!getDelegatableNotesContract()
  const fundingCurrency = useMemo(() => project.fundingCurrency ?? ETH_CURRENCY, [project.fundingCurrency])

  useEffect(() => {
    if (preferredMoneySourceKey) setUseNote(true)
  }, [preferredMoneySourceKey])

  useEffect(() => {
    if (useNote && address) {
      void loadNotes()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useNote, address, preferredMoneySourceKey])

  const loadNotes = async () => {
    if (!address) return
    try {
      setNotesLoading(true)
      const allNotes = await getNotesByOwner(machinery, address)
      const fundingCurrency = project.fundingCurrency ?? ETH_CURRENCY
      const settlementToken = fundingCurrency.tokenAddress ?? '0x0000000000000000000000000000000000000000'
      const settlementNotes = allNotes.filter(n =>
        n.active &&
        n.tokenType === fundingCurrency.tokenType &&
        n.token.toLowerCase() === settlementToken.toLowerCase()
      )
      setNotes(settlementNotes)
      const sessionKey = address ? window.sessionStorage.getItem(`causestarter.last-money-source:${address.toLowerCase()}`) : null
      const wantedKey = preferredMoneySourceKey ?? sessionKey
      const preferred = wantedKey ? settlementNotes.find((note) => noteScopedKey(note) === wantedKey) : undefined
      if (preferred) {
        setSelectedNoteId(noteScopedKey(preferred))
        setMoneySourceNotice(preferredMoneySourceKey
          ? `Using your funding board’s preferred fund #${preferred.id}.`
          : `Using fund #${preferred.id}, selected earlier in this session.`)
      } else if (preferredMoneySourceKey) {
        setMoneySourceNotice('Your funding board’s preferred fund is not eligible for this project’s currency. Choose another fund.')
      }
    } catch (err) {
      console.error('Error loading notes:', err)
    } finally {
      setNotesLoading(false)
    }
  }

  const handleNoteQuantityChange = (tokenId: string, value: string) => {
    setNoteQuantities(prev => ({ ...prev, [tokenId]: value }))
  }

  const getClients = () => {
    if (!writeClients || !address) return null
    return writeClients
  }

  const { requestedDirectAmount, directAllocationPreview } = useMemo((): {
    requestedDirectAmount: bigint | null
    directAllocationPreview: ReturnType<typeof allocatePurchaseAmount> | null
  } => {
    try {
      const requested = parseUnits(giveAmount || '0', fundingCurrency.decimals)
      return {
        requestedDirectAmount: requested,
        directAllocationPreview: requested > 0n
          ? allocatePurchaseAmount(tokens, requested, {
            addOns: Object.fromEntries(Object.entries(selectedAddOns).filter(([, selected]) => selected).map(([tokenId]) => [tokenId, 1n])),
          })
          : null,
      }
    } catch {
      return { requestedDirectAmount: null, directAllocationPreview: null }
    }
  }, [fundingCurrency.decimals, giveAmount, selectedAddOns, tokens])

  const handleBuy = async () => {
    if (!writeClients || !address) {
      setBuyError('Please log in again and try again.')
      return
    }

    let requestedAmount: bigint
    try {
      requestedAmount = parseUnits(giveAmount || '0', fundingCurrency.decimals)
    } catch {
      setBuyError('Enter a valid contribution amount.')
      return
    }

    const allocation = allocatePurchaseAmount(tokens, requestedAmount, {
      addOns: Object.fromEntries(Object.entries(selectedAddOns).filter(([, selected]) => selected).map(([tokenId]) => [tokenId, 1n])),
    })

    if (allocation.status === 'impossible' || allocation.tokenIds.length === 0) {
      setBuyError(allocation.message ?? 'Choose a contribution amount that matches the available giving options.')
      return
    }

    if (allocation.status === 'snapped' && allocation.totalCost !== requestedAmount) {
      setBuyError(`That exact amount is not available. Try ${formatCurrencyAmount(allocation.totalCost, fundingCurrency)} instead.`)
      return
    }

    try {
      setBuying(true)
      setBuyError(null)
      setBuySuccess(null)
      setBuyTxUrl(null)

      const assuranceContract: AssuranceContract = {
        address: project.id as `0x${string}`,
        abi: AssuranceContractAbi,
      }

      const clients = writeClients!

      const contributionParams = {
        buyer: address as `0x${string}`,
        tokenAddress: project.erc1155Address as `0x${string}`,
        tokenIds: allocation.tokenIds,
        tokenCounts: allocation.tokenCounts,
        totalCost: allocation.totalCost,
        batchApproval: (await getWriteClientCapabilities(clients)).atomicBatches,
        paymasterUrl: getRuntimeConfigValue('VITE_SPONSORED_GAS_PAYMASTER_URL'),
      }
      const txHash = contributionKind === 'donation'
        ? await donateNormally(clients, assuranceContract, contributionParams)
        : await buyProjectTokens(clients, assuranceContract, contributionParams)

      const explorerUrl = clients.walletClient.chain?.blockExplorers?.default?.url
      setBuyTxUrl(explorerUrl ? `${explorerUrl}/tx/${txHash}` : null)
      setBuySuccess(contributionKind === 'donation'
        ? 'Contribution sent successfully as a normal donation. Your recognition receipt remains in your wallet, but this contribution has no reimbursement claim.'
        : 'Contribution sent successfully as scout funding. Your recognition receipt remains in your wallet, and you can be reimbursed at cost if later donors close the loop.')
      setGiveAmount('')
      setSelectedAddOns({})
      onProjectRefresh()
    } catch (err) {
      console.error('Error sending contribution:', err)
      setBuyError(humanizeTxError(err, 'Failed to send contribution'))
    } finally {
      setBuying(false)
    }
  }

  const handleStartOnramp = async () => {
    if (!address) {
      setOnrampError('Create an account or use a wallet you already have before starting a card contribution.')
      return
    }

    try {
      setOnrampLoading(true)
      setOnrampError(null)
      setOnrampStatus(null)
      const session = await createCoinbaseOnrampSession({
        address: address as `0x${string}`,
        presetFiatAmount: giveAmount || undefined,
        fiatCurrency: 'USD',
      })
      setOnrampUrl(session.url)
      window.open(session.url, '_blank', 'noopener,noreferrer')
      setOnrampStatusSeverity('info')
      setOnrampStatus(`Coinbase Onramp opened. After checkout, return here and check whether ${fundingCurrency.symbol} arrived.`)
      void checkOnrampBalance({ quiet: true })
    } catch (err) {
      console.error('Error starting card contribution:', err)
      setOnrampError(err instanceof Error ? err.message : 'Failed to start card contribution')
    } finally {
      setOnrampLoading(false)
    }
  }

  const checkOnrampBalance = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!address) {
      setOnrampError('Create an account or use a wallet you already have before checking for on-ramp funds.')
      return null
    }

    try {
      setOnrampPolling(true)
      if (!quiet) setOnrampError(null)
      const balance = await getBaseUsdcBalance(address as `0x${string}`)
      const rawBalance = BigInt(balance.rawBalance)
      setOnrampBalanceRaw(rawBalance)
      const deployedText = balance.addressDeployed ? 'Your smart wallet is deployed.' : 'Your smart wallet address is still counterfactual; that is expected before the first sponsored transaction.'
      const hasEnoughBalance = requestedDirectAmount != null && requestedDirectAmount > 0n && rawBalance >= requestedDirectAmount
      setOnrampStatusSeverity(hasEnoughBalance ? 'success' : 'info')
      setOnrampStatus(hasEnoughBalance
        ? `Detected ${balance.formattedBalance} USDC in your wallet. ${deployedText} You can now use Give to send the onchain contribution.`
        : `Detected ${balance.formattedBalance} USDC in your wallet. ${deployedText} Waiting for ${requestedDirectAmount != null && requestedDirectAmount > 0n ? formatCurrencyAmount(requestedDirectAmount, fundingCurrency) : 'your selected contribution amount'} before enabling the onchain contribution.`)
      return rawBalance
    } catch (err) {
      console.error('Error checking on-ramp balance:', err)
      if (!quiet) setOnrampError(err instanceof Error ? err.message : 'Failed to check on-ramp balance')
      return null
    } finally {
      setOnrampPolling(false)
    }
  }, [address, fundingCurrency, requestedDirectAmount])

  const handleCheckOnrampBalance = async () => {
    await checkOnrampBalance()
  }

  const handleRefreshContributionStatus = async () => {
    try {
      setRefreshingContributionStatus(true)
      await onProjectRefresh()
    } finally {
      setRefreshingContributionStatus(false)
    }
  }

  const handleBuyWithNote = async () => {
    const clients = getClients()
    if (!clients || !selectedNoteId) return

    const selectedNote = notes.find(n => noteScopedKey(n) === selectedNoteId)
    if (!selectedNote) return

    const contract = getDelegatableNotesContract(selectedNote.contractAddress)
    if (!contract) return

    const tokenIds: bigint[] = []
    const tokenCounts: bigint[] = []
    let totalCost = 0n

    for (const token of tokens) {
      const qty = parseInt(noteQuantities[token.tokenId] || '0', 10)
      if (qty > 0) {
        tokenIds.push(BigInt(token.tokenId))
        tokenCounts.push(BigInt(qty))
        totalCost += BigInt(qty) * BigInt(token.price)
      }
    }

    if (tokenIds.length === 0) {
      setBuyError('Please enter a quantity for one token')
      return
    }

    if (tokenIds.length > 1) {
      setBuyError('Delegatable-note purchases can buy only one token type at a time')
      return
    }

    if (totalCost > BigInt(selectedNote.amount)) {
      setBuyError('Insufficient note balance for this purchase')
      return
    }

    try {
      setBuying(true)
      setBuyError(null)
      setBuySuccess(null)
      setBuyTxUrl(null)

      // Get delegation chain for the note (leaf-first, root-last for the contract)
      const chain = await getDelegationChain(machinery, noteScopedKey(selectedNote))
      const owners = chain
        .sort((a, b) => b.position - a.position)
        .map(link => link.address as `0x${string}`)

      const txHash = await purchaseFromPrimaryMarketWithNotes(clients, contract, {
        purchaseShares: [{ noteId: BigInt(selectedNote.id), chain: owners, shares: tokenCounts[0] }],
        primaryMarket: project.id as `0x${string}`,
        erc1155Contract: project.erc1155Address as `0x${string}`,
        tokenId: tokenIds[0],
        count: tokenCounts[0],
      })

      const explorerUrl = clients.walletClient.chain?.blockExplorers?.default?.url
      setBuyTxUrl(explorerUrl ? `${explorerUrl}/tx/${txHash}` : null)
      setBuySuccess('Contribution sent successfully via delegatable note. Your wallet now holds onchain receipt tokens for this project. Project totals and the contributor leaderboard are refreshing from the indexer.')
      setNoteQuantities({})
      setSelectedNoteId('')
      onProjectRefresh()
    } catch (err) {
      console.error('Error sending contribution with note:', err)
      setBuyError(humanizeTxError(err, 'Failed to send contribution with note'))
    } finally {
      setBuying(false)
    }
  }

  const selectedNote = notes.find(n => noteScopedKey(n) === selectedNoteId)
  const noteTotalCost = tokens.reduce((sum, token) => {
    const qty = parseInt(noteQuantities[token.tokenId] || '0', 10)
    return sum + BigInt(qty) * BigInt(token.price)
  }, 0n)
  const noteBalanceSufficient = selectedNote ? noteTotalCost <= BigInt(selectedNote.amount) : true
  const cheapestTokenPrice = tokens.reduce<bigint | null>((min, token) => {
    const price = BigInt(token.price)
    return min == null || price < min ? price : min
  }, null)
  const addOnTokens = tokens.filter(token => cheapestTokenPrice != null && BigInt(token.price) > cheapestTokenPrice)
  const cardOnrampSupported = fundingCurrency.kind === 'erc20' && fundingCurrency.symbol.toUpperCase() === 'USDC' && fundingCurrency.decimals === 6
  const onrampHasEnoughBalance = cardOnrampSupported && requestedDirectAmount != null && requestedDirectAmount > 0n && onrampBalanceRaw != null && onrampBalanceRaw >= requestedDirectAmount
  const waitingForOnrampFunds = cardOnrampSupported && !!onrampUrl && requestedDirectAmount != null && requestedDirectAmount > 0n && !onrampHasEnoughBalance

  useEffect(() => {
    if (!waitingForOnrampFunds || !address) return

    const interval = window.setInterval(() => {
      void checkOnrampBalance({ quiet: true })
    }, 10_000)
    return () => window.clearInterval(interval)
  }, [address, checkOnrampBalance, waitingForOnrampFunds])

  // The Coinbase session URL and detected balance are tied to a specific
  // destination wallet. If the connected wallet changes, discard them so a
  // checkout minted for the previous address can't be reopened (which would
  // send the new user's card payment to the old wallet) and so the Give button
  // is never gated on a different wallet's balance.
  useEffect(() => {
    setOnrampUrl(null)
    setOnrampBalanceRaw(null)
    setOnrampStatus(null)
    setOnrampStatusSeverity('info')
    setOnrampError(null)
  }, [address])

  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Typography variant="h5" component="h2" gutterBottom>
        Give to this project
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2, maxWidth: 720 }}>
        Buying a token is how you fund this project. Both options count toward the goal and leave a permanent recognition receipt in your wallet. If the project misses its goal, either option is refundable.
      </Typography>

      {!address && (
        <Alert severity="info" sx={{ mb: 2 }} action={<WalletButton />}>
          Create an account or use a wallet you already have before giving. For card payments, this also creates the non-custodial wallet address that receives your USDC before you confirm the contribution.
        </Alert>
      )}

      {delegatableNotesEnabled && (
        <FormControlLabel
          control={
            <Switch
              checked={useNote}
              disabled={donationOnly}
              onChange={(e) => {
                setUseNote(e.target.checked)
                setBuyError(null)
                setBuySuccess(null)
              }}
            />
          }
          label="Fund with delegatable note"
          sx={{ mb: 2 }}
        />
      )}

      <Stack spacing={2}>
        {useNote ? (
          <>
            {!notesLoading && moneySourceNotice && <Alert severity={selectedNoteId ? 'info' : 'warning'}>{moneySourceNotice}</Alert>}
            {notesLoading ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <CircularProgress size={16} />
                <Typography variant="body2">Loading your notes…</Typography>
              </Box>
            ) : notes.length === 0 ? (
              <Alert severity="info">
                You have no active {fundingCurrency.symbol} delegatable notes. Deposit {fundingCurrency.symbol} on the <a href={getDomainUrl('lazyGiving', '/delegation/notes/new', { fallbackHref: '/delegation/notes/new' })}>Delegation tab</a> to create one.
              </Alert>
            ) : (
              <>
                <FormControl size="small" sx={{ minWidth: 300 }}>
                  <InputLabel>Select note to spend</InputLabel>
                  <Select
                    value={selectedNoteId}
                    label="Select note to spend"
                    onChange={(e) => {
                      setSelectedNoteId(e.target.value)
                      if (address) window.sessionStorage.setItem(`causestarter.last-money-source:${address.toLowerCase()}`, e.target.value)
                      setMoneySourceNotice(null)
                    }}
                  >
                    {notes.map(note => (
                      <MenuItem key={noteScopedKey(note)} value={noteScopedKey(note)}>
                        Fund #{note.id} — <MoneyText text={formatCurrencyAmount(note.amount, fundingCurrency)} /> — {isDelegate(note) ? <>entrusted by <AccountAddress address={note.rootOwner} /></> : 'your fund'}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                {tokens.map((token, index) => {
                  const label = givingOptionLabel(token.tokenId, { name: tokenLabels[token.tokenId], index })
                  return (
                  <Box key={token.tokenId} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    {tokenImages[token.tokenId] && (
                      <Box
                        component="img"
                        src={tokenImages[token.tokenId]}
                        alt={label}
                        sx={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 1 }}
                      />
                    )}
                    <Typography variant="body1" sx={{ minWidth: 120 }}>
                      {label}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ minWidth: 140 }}>
                      <MoneyText text={`${formatCurrencyAmount(token.price, token.currency)} each`} />
                    </Typography>
                    <TextField
                      type="number"
                      size="small"
                      label="Count"
                      value={noteQuantities[token.tokenId] || ''}
                      onChange={(e) => handleNoteQuantityChange(token.tokenId, e.target.value)}
                      inputProps={{ min: 0 }}
                      sx={{ width: 120 }}
                    />
                  </Box>
                  )
                })}

                {noteTotalCost > 0n && (
                  <Box>
                    <Typography variant="body2">
                      Total cost: <MoneyText text={formatCurrencyAmount(noteTotalCost, fundingCurrency)} />
                    </Typography>
                    {selectedNote && !noteBalanceSufficient && (
                      <Typography variant="caption" color="error">
                        Exceeds note balance (<MoneyText text={formatCurrencyAmount(selectedNote.amount, fundingCurrency)} />)
                      </Typography>
                    )}
                  </Box>
                )}

                <Button
                  variant="contained"
                  onClick={handleBuyWithNote}
                  disabled={buying || !selectedNoteId || !noteBalanceSufficient || noteTotalCost === 0n}
                  sx={{ alignSelf: 'flex-start' }}
                >
                  {buying ? 'Giving…' : 'Give with Note'}
                </Button>
              </>
            )}
          </>
        ) : (
          <>
            <FormControl>
              <Typography variant="subtitle2">If the project succeeds, should later donations be able to repay you?</Typography>
              <RadioGroup value={contributionKind} onChange={(event) => setContributionKind(event.target.value as 'scout' | 'donation')}>
                <FormControlLabel value="scout" control={<Radio />} disabled={donationOnly} label="Yes — scout funding" />
                <Typography variant="body2" color="text.secondary" sx={{ ml: 4, mb: 1 }}>
                  Later donors may repay up to what you gave. Repayment is not guaranteed, and you can never receive more than your contribution.
                </Typography>
                <FormControlLabel value="donation" control={<Radio />} label="No — normal donation" />
                <Typography variant="body2" color="text.secondary" sx={{ ml: 4 }}>
                  Permanently waive repayment if the project succeeds. You still keep your recognition receipt.
                </Typography>
              </RadioGroup>
            </FormControl>
            <TextField
              type="number"
              label={<MoneyText text={`Give amount (${fundingCurrency.symbol})`} />}
              value={giveAmount}
              onChange={(e) => setGiveAmount(e.target.value)}
              inputProps={{ min: 0, step: fundingCurrency.decimals === 0 ? 1 : 'any' }}
              sx={{ maxWidth: 280 }}
            />

            {addOnTokens.length > 0 && (
              <Box>
                <Typography variant="subtitle2" gutterBottom>Optional reward add-ons</Typography>
                <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
                  {addOnTokens.map((token, index) => {
                    const label = givingOptionLabel(token.tokenId, { name: tokenLabels[token.tokenId], index, kind: 'reward' })
                    return (
                    <Card key={token.tokenId} variant={selectedAddOns[token.tokenId] ? 'elevation' : 'outlined'} sx={{ width: 220 }}>
                      <CardActionArea onClick={() => setSelectedAddOns(prev => ({ ...prev, [token.tokenId]: !prev[token.tokenId] }))} sx={{ p: 2 }}>
                        <Stack spacing={1}>
                          {tokenImages[token.tokenId] && (
                            <Box component="img" src={tokenImages[token.tokenId]} alt={label} sx={{ width: '100%', height: 96, objectFit: 'cover', borderRadius: 1 }} />
                          )}
                          <Typography variant="body1">{label}</Typography>
                          <Typography variant="body2" color="text.secondary">Adds <MoneyText text={formatCurrencyAmount(token.price, token.currency)} /></Typography>
                          {selectedAddOns[token.tokenId] && <Chip size="small" color="primary" label="Included" sx={{ alignSelf: 'flex-start' }} />}
                        </Stack>
                      </CardActionArea>
                    </Card>
                    )
                  })}
                </Stack>
              </Box>
            )}

            {directAllocationPreview && (
              <Alert severity={directAllocationPreview.status === 'exact' ? 'info' : 'warning'}>
                {directAllocationPreview.status === 'exact'
                  ? <MoneyText text={`You'll give ${formatCurrencyAmount(directAllocationPreview.totalCost, fundingCurrency)} in one wallet transaction. Your wallet may also show a small network fee.`} />
                  : directAllocationPreview.status === 'snapped'
                    ? <MoneyText text={`That exact amount is not available. The nearest available contribution is ${formatCurrencyAmount(directAllocationPreview.totalCost, fundingCurrency)}.`} />
                    : directAllocationPreview.message}
              </Alert>
            )}

            {cardOnrampSupported && (
              <>
                <Alert severity="info">
                  If you came in by card/on-ramp, your card payment becomes your own onchain {fundingCurrency.symbol} contribution and receipt-token transaction. Commonality does not custody those funds. Keep the transaction link from your wallet confirmation email/receipt; if the project misses its funding goal, this page will show when a refund is available.
                </Alert>

                <Box sx={{ p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                <Typography variant="subtitle2" gutterBottom>Pay by card</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Start a Coinbase Onramp checkout to buy USDC into your own wallet, then return here to send the onchain contribution.
                </Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
                  <Button variant="outlined" onClick={handleStartOnramp} disabled={onrampLoading || !giveAmount || !address} sx={{ alignSelf: 'flex-start' }}>
                    {onrampLoading ? 'Opening…' : 'Pay by card'}
                  </Button>
                  <Button variant="text" onClick={handleCheckOnrampBalance} disabled={onrampPolling || !address} sx={{ alignSelf: 'flex-start' }}>
                    {onrampPolling ? 'Checking…' : 'Check USDC arrival'}
                  </Button>
                  {onrampUrl && (
                    <Link href={onrampUrl} target="_blank" rel="noreferrer">
                      Reopen checkout
                    </Link>
                  )}
                </Stack>
                {waitingForOnrampFunds && (
                  <Alert severity="info" sx={{ mt: 1 }}>Waiting for enough USDC to arrive before enabling the onchain contribution.</Alert>
                )}
                {onrampHasEnoughBalance && (
                  <Alert severity="success" sx={{ mt: 1 }}>Enough USDC has arrived. You can now send the onchain contribution.</Alert>
                )}
                {onrampStatus && <Alert severity={onrampStatusSeverity} sx={{ mt: 1 }}>{onrampStatus}</Alert>}
                {onrampError && <Alert severity="error" sx={{ mt: 1 }}>{onrampError}</Alert>}
              </Box>
              </>
            )}

            <Button variant="contained" onClick={handleBuy} disabled={buying || !giveAmount || !address || waitingForOnrampFunds} sx={{ alignSelf: 'flex-start' }}>
              {buying ? 'Giving…' : 'Give'}
            </Button>
          </>
        )}

        {buyError && <Alert severity="error"><MoneyText text={buyError} /></Alert>}
        {buySuccess && (
          <Alert
            severity="success"
            action={(
              <Button color="inherit" size="small" onClick={handleRefreshContributionStatus} disabled={refreshingContributionStatus}>
                {refreshingContributionStatus ? 'Refreshing…' : 'Refresh status'}
              </Button>
            )}
          >
            {buySuccess}
            {buyTxUrl && (
              <>
                {' '}
                <Link href={buyTxUrl} target="_blank" rel="noreferrer">
                  View transaction.
                </Link>
              </>
            )}
          </Alert>
        )}
        {buySuccess && <ContributionNotificationEmail kind="confirmation" project={project} txUrl={buyTxUrl} />}
      </Stack>
    </Paper>
  )
}
