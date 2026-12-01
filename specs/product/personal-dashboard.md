# Personal funding board

> **Home page:** see [home-page.md](./home-page.md) — it supersedes the "Home" section below. This file still describes the personal board object itself.

**Status: explicit personal board is the current object.** The arbitrary-statement editor and wallet synchronization were implemented 2026-09-04. Home is that board plus collapsed activity and a short saved-pages list, not role cards. Locked in [ui.md](./ui.md#users-home-page). Role-card home in [role-centric-ui.md](./role-centric-ui.md) is historical. The signed-statement union and home teaser below are earlier history: why this board is not an organizer's cause board, and why signing is not a subscription.
This is the surface reserved by [cause-page-not-a-club.md](./cause-page-not-a-club.md)
under the names **dashboard** / **my board**. It does **not** reverse
[ADR 0005](../decisions/0005-founder-first-verticals.md) or
[ADR 0009](../decisions/0009-causes-are-publications-over-statements.md).

Related: [composability.md](./composability.md) (the *portfolio* of reserved
capital is a different object — do not conflate), [the jobs](/docs/end-user/commonality/the-jobs.md),
glossary **Cause board** / **Dashboard**.

## What it is now

An explicitly configured personal **fundable-projects board**. Included statements,
optional filters such as geography, and an optional preferred money source belong to
the board definition; signing a statement does not silently add it. It is cached on the
device and can be synchronized publicly through the wallet's
`personal-funding-board` MutableRef. It is personal chrome, not a shared publication.

## Original derived-board model (superseded)

A derived **fundable-projects board**: the union of projects vouched as
advancing any statement the connected wallet has signed. Same list component
and trust gear as a cause board’s Fundable Projects, keyed by
`signedStatementCids` instead of a roster.

This was tried as the everyday home and rejected. See [ui.md](./ui.md#users-home-page). Organizer cause boards remain the acquisition surface (circulated links; no directory). Spotify analogy from the parent note: playlists vs library — but the library is an explicit watch set, not every track you ever liked.

Historical copy: “Projects on statements you’ve signed.” Not membership. Not a private cause. Not a publication.

## What it is not

- **Not a cause board.** No title, slug, ordered planks, Publish, bridges, or
  share-as-flyer URL. Unpublished cause-board drafts stay the organizer
  compose-then-publish path (device `localStorage`). Do not reuse “owner can
  view unpublished, others see nothing” as the personal home.
- **Not the money portfolio** in [composability.md](./composability.md). This
  is landscape (work on claims you already made), not allocation policy over
  reserved capital.
- **Not a privacy product.** Signed statements are already public. The union
  of aligned projects is reconstructable. Do not invent a private roster.
  Optional later filters (pin/hide) may use a wallet MutableRef in the same
  family as `bookmarked-causes`.

## Historical first slice (implemented, then superseded)

1. Commonality **home**, when the wallet is connected **or** this device
   already has cause boards: an inbox headed **Your work**. Hero is still a
   **teaser** of the personal fundable-projects board (a few compact rows),
   labeled Fund. Sign and Organize teasers sit below and link out. First-visit
   **Welcome** remains when disconnected and there are no local/bookmarked
   boards. See [role-centric-ui.md](./role-centric-ui.md).
2. Reuse `CauseBoard` with `statementCids` = this wallet’s direct beliefs.
   Same starter-network / personal trust filter as other Commonality lists.
   Home passes `preview` (compact cards, cap, no metrics/tabs). Content
   contracts drop the channel-details block on the teaser.
3. Empty: not connected → connect hint. Connected, no signatures → short
   empty copy (sign from a cause board or statement). Do not mount the list
   on an empty CID set.
4. Full list lives at **`/dashboard`** (same query; still not a roster).
   Home “See all” is the way in. No new publication, no starring, no named
   subsets.

## Later (do not build yet)

- **Stars / pin-hide** as a *filter on the derived list*, not a new mix
  object. Persist with MutableRef if needed.
- **Named subsets you title and share** are cause boards. Point people at
  **Start a cause board** instead of a third object.
- Overwhelm: first honest answers are trust-gear tightness and/or publishing
  a cause board for the mix you actually watch.

## Home

Home is personal chrome. It is not a publication and not a role launcher.

1. **Watching** — the explicit board above. One list. Empty until the user adds statements. Cause board and statement pages offer "watch projects for these"; signing does not add them. No title, publish, bridges, or share URL.
2. **Your activity** — collapsed counts and links: signed statements, notes and pledges, contributions, work offers. Not boards.
3. **Saved cause boards** — a short list of arrival links. Not the feed.

Empty and first visit: you arrived on a cause board; signing records what you hold; watching is a separate choice about what shows up here.

Sort is trust filter plus needs-money inside the watch set. Do not rank by the later relevance formula yet. Do not mount the list on an empty statement set.

The full list may still live at `/dashboard` if home only shows a cap. That is the same object, not a second mix.

## Home vs cause board

| | Cause board | Dashboard / Watching |
|---|---|---|
| Author | Organizer | The wallet user |
| Job | Circulate a mix; acquire attention | Return and watch work you chose to watch |
| Storage | Roster `(owner, slug)` + CID | Wallet-scoped device storage; `personal-funding-board` MutableRef |
| Visibility | Public URL | Personal chrome; not a privacy product |

Founder-first still holds: organizers are the customer for distribution.
Signers stop treating the organizer URL as home. Saved cause boards stay a short link list, not the feed.
