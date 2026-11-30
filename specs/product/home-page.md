# User's home page: Following

**Status: current spec (2026-11-30).** Supersedes the "Home" section of
[personal-dashboard.md](./personal-dashboard.md) and the role-card home in
[role-centric-ui.md](./role-centric-ui.md). Background and rejected options
are in [ui.md](./ui.md#users-home-page).

## Idea

Home is a list of things the user **follows**. Each one is shown as a summary
card that says **what changed since the user last looked**. Following is
explicit. Signing, contributing, or pledging never adds a follow.

## What can be followed

v1 uses the follow sources that already exist:

| Followed thing | Source of truth |
|---|---|
| Your personal board (your own combined view of chosen statements) | `personal-funding-board` MutableRef ([personal-dashboard.md](./personal-dashboard.md)) |
| A cause board (someone else's or your own; mutable boards track organizer edits) | `bookmarked-causes` MutableRef |
| An individual project | `bookmarked-projects` MutableRef |

"Follow" is the user-facing word for these bookmarks/watch sets. There is no
new storage object. Following a bare statement (signature growth only) is
deferred.

The "combined view" a user may want is simply their personal board: one more
card. There is no separate union mode.

## Card anatomy

```
┌─ Open Science Funding ─────────────── Organizer ─┐
│ 3 new projects · +$1,400 pledged · since Tue      │  headline (always visible)
│ ▸ Projects   demand: 2 project requests            │
│ ▸ Money      $18k pledged                          │
│ ▸ Work       5 skills requested                    │
└────────────────────────────────────────────────────┘
```

- **Headline:** the delta badge, built from signals actually measured since the
  baseline, ranked by salience. A zero delta does not remove the card. The line
  stays, in muted text, and names only what was checked ("No new projects since
  Tue"), never a blanket "No changes." Money and work totals are levels, not
  proof that nothing moved, until those deltas are loaded.
- **Sections** are always on the card, including when the headline is quiet.
  They correspond to roles but are never labelled as roles. Each collapsed
  section line carries the level that role cares about (fundable count, pledged
  total, skills requested), plus a delta only when that section has one.
  Expanding it shows the detail: a project preview list, project requests, pledge detail, or skill detail.
- **Collapse state is remembered** per section kind (it applies to every card),
  and per card where the user has overridden it. It is stored on the device, so a user who never opens
  "Money" never sees it open. This is how home becomes tailored to a role without the user ever
  choosing a role.

Signals per section (v1 where the data is cheap; the others come later):

| Section | Collapsed-line signal |
|---|---|
| Projects | supply: open contracts (not yet succeeded or failed), plus new since baseline. demand: project requests whose statements overlap this card. A separate line, neither supply nor demand: successful contracts still awaiting reimbursement. |
| Money | supply: aggregate pledged. demand: initial funding requested, reimbursement requested (forgone amounts excluded). Supply and demand are separate lines. |
| Work | supply: skill pledges. demand: skill requests (later: requests matching your pledges). |
| Signatures (later) | signature delta on defining statements |


NOTE FROM ADAM: I want to make sure both the demand side and the supply side are shown, for all the various kinds of activities.

  - Projects:
    - supply: number of open assurance contracts that haven't succeeded or failed yet
    - demand: project requests (someone wants a project for an outcome; no provider yet)
    - its own line: number of successful assurance contracts that still need some reimbursement
  - Money:
    - aggregate pledged
    - aggregate initial-funding requested (i.e. all the still-open assurance contracts; it may also make sense to give the user a button to say "no, I'm not going to fund that" for a particular project, which doesn't do anything onchain but does mute it in his local settings so that he doesn't see it and it doesn't get included in these totals for him)
    - aggregate reimbursement requested (i.e. all the successful receipts that haven't been reimbursed but also the owner hasn't forgone reimbursement)
  - Work:
    - skill pledges (skills offered)
    - skill requests

Show the demand and supply sides as different lines; it's worth keeping them visually distinct, since each potential contributor is more likely to offer one than the other.



A project card shows a single project's funding progress, its delta since the
baseline, and its deadline.

## Deltas and baseline

- Each followed item stores `lastSeenAt` on the device (localStorage, keyed by
  wallet and item).
- `lastSeenAt` advances when the user **expands a section on that card**.
  Loading home does not. Following the title to the item's page does not:
  opening the page is not the same as acknowledging the digest, and a
  click-through must not retire the card. Glancing at the page doesn't throw
  news away.
- **Floor:** if the item was seen less than 12h ago, keep measuring from the
  *previous* baseline, so a reload an hour later doesn't zero the news.
- **Cap:** a baseline older than 30 days is clamped to 30 days and shown as a date.
- The baseline is always shown in words ("since Tue", "since Oct 12").
- Never-seen items use the time they were followed, or 7 days if unknown.
- There is no per-event read tracking. A card is marked seen as a whole.

The deltas are computed from data the UI already loads (projects with creation
time and funding events, and pledge totals), filtered to timestamps after the baseline.

## Page order

1. A **"You" strip**, shown only when it has content: active notes/pledges, open work
   offers, owned projects. These are compact links (they replace the "Your activity" box).
2. Followed cards **with changes**, ordered by salience. Changes involving the user's
   own items come first.
3. **Quiet** followed cards after those, still full cards (levels visible, muted headline).
4. **How to follow:** short help text about the Follow buttons on cause board, project, and
   personal-board pages. There is no discovery feed (neutrality: the site never
   promotes causes).

Disconnected users see the existing site explainer ([ui.md](./ui.md#root-site-wide-landing-page)).

## Out of scope

- A mixed feed across follows.
- Roles UI or an onboarding question about roles.
- Auto-follow on sign or contribute. (A one-time "Follow this cause?" prompt after
  signing is allowed later.)
- Syncing `lastSeenAt` or collapse state across devices (later; off-chain, not chain).

## Build order

1. Follow cards with headline deltas for projects and money, plus `lastSeenAt` logic.
2. Collapsible sections with remembered state.
3. The "You" strip.
4. Work, signatures, and owner/organizer signals.
