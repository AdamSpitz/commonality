# How we're setting things up for testnet and mainnet

The current plan, IIUC, is:
  - Commonality has a whole set of infrastructure set up for testnet, and then when we're ready to launch on mainnet we'll basically duplicate all of that infrastructure so that we have a parallel set for mainnet.
  - Commonality's testnet stuff starts on, and stays at, testnet.commonality.works, and commonality.works will be a simple "coming soon" page or something. And then when mainnet is ready we'll bring up the commonality.works site for real, while keeping testnet.commonality.works pointing to the testnet infrastructure (which will be useful because it'll still serve verticals that aren't ready for mainnet yet, and as a place to try things before mainnet; so it needs to keep working and stay monitored after mainnet launches).
  - (And for the auxiliary sites like Tally and so on, we'll have tally.commonality.works and lazygiving.commonality.works and so on, and also the testnet versions called tally.testnet.commonality.works etc. I'm less worried about these, but I'm thinking of them as part of the "core" non-cause-specific Commonality infrastructure, rather than thinking of them as "verticals" like Civility.)
  - Civility, OTOH, is a "vertical" site (for a specific cause, run by a separate organization, even though I happen to be personally running one or two particular verticals like Civility). It goes on civility.works, and we don't bother with testnet.civility.works. Because Civility happens to be run by me as an example vertical before we have Commonality up on mainnet, and/or simply because Civility isn't ready to play for keeps yet (just as third-party verticals in the future will probably start out not being ready for mainnet yet, even if Commonality mainnet is already working by that time), I need to make civility.works point to the Commonality testnet stuff for now, and show a "this is not real yet" badge on civility.works. And then later when both Commonality and Civility are ready for mainnet, I just do a cutover and point civility.works to the Commonality mainnet stuff.

Am I right in thinking that that's the current plan?

Does that plan make sense, or would you recommend changing it? (e.g. Would it make more sense to have testnet.civility.works as a separate thing, rather that doing a cutover?)

## Decided (2026-12-15)

Yes, that's the plan. Cutover, not testnet.civility.works.
  - Verticals (Civility, CSM) don't get any commonality.works hostname, mainnet or testnet. They live only on their own domains.
  - Cutover breaks links to testnet onchain stuff (projects, pledges, etc.), so sites should handle that gracefully. To-dos are in [TODO.md](./TODO.md) and the common-sense-politics TODO.md.
  - Verticals don't keep their own off-chain records of the movement; the onchain stuff is the record. (The AI services on the periphery are the exception.)
  - Lawyer question about Civility launching alongside Commonality: [lawyer-questions.md](./specs/product/legal/lawyer-questions.md).
