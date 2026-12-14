# Verifier stuff, written by me for me

This verifier stuff is still not quite right, and so I keep forgetting how to use it and why it's designed the way it is and so on.

I want this file to stay hand-written by me. LLMs, please don't rewrite it unless I ask you to do specific small edits or something.


## The overarching goal

I want this verifier workspace to grow into something that could conceivably start giving me confidence that this whole huge project actually works.

That doesn't just mean "basic functionality tests pass" — it also means "docs make sense", "landing pages are compelling", "performance is acceptable", "the UI offers a clear way to complete every workflow we want to support", and meta-stuff like "we're actively looking for ways to improve this verification system" and "we're watching for tasks currently done by LLM-based checks and looking for chances to turn them into conventional automated tests."

If this project were a startup and I were the founder, I'd have employees — not just to write the code (the main thing I've used LLMs for so far) but to test it and reassure me that the thing actually works. Automated tests are fine and good and we have lots, but the founder would still insist on humans actually using the software, thinking it through, and so on.

I don't want to hire real humans; I want to use LLMs for those roles. (Not necessarily as long-running autonomous agents — just: define the "employees'" roles and use LLMs to carry them out.)

## How I interact with this system

### There's also a terminal UI

I haven't quite been able to get this UI to the point where it's actually useful to me, so I don't use it much. But "npm run verifier:tree" should open up a tool that shows you the various checks and their status and so on.

Maybe we can figure out how to make it good.

### In the moment, there are various mini-goals

Sometimes the question is something big like "are we ready to show this to the world?".

But sometimes I'm not ready for a big release or whatever, and I just want to know "are we ready for testnet?" or "did my recent changes to the UI break any important use case?" or whatever.

Sometimes I'm just working on a particular subsystem and I want to know how it's looking.

### Just ask an LLM for a summary of what you care about at the moment

We *used* to have a hierarchy of checks, where we rolled up a whole bunch of related checks into a higher-level one that summarized it.

One problem with that was that it was depressing: if ever one leaf was red, all the internal nodes upward from it were red, and so the top few rollup nodes were always red and so the whole project always looked broken even though it was often just one or two leaves.

Also, I often don't care about some checks. e.g. "I know testnet is broken right now, don't worry about it, I'm making some changes and then I'll get testnet back up later." Or "I've made some changes to the way this subsystem works; I don't need you to be verifying the coherence of the documentation right now, we'll get around to that after I'm done with this." Or whatever.

So the current approach is basically to just have a bunch of leaves, and I'll interact with them via LLM (which is basically what I'm inclined to do anyway): "We've been working on the content-funding UI; how are we doing in that area?" And then the LLM can summarize only the relevant checks for me.

### Rambling about what kind of UI might be useful

Some thoughts:
  - I've already mentioned that having a single hierarchy didn't work well for me. Having a big flat collection of leaves is better. But that has its own problems: it's too unstructured and too big, not really useful for helping me with whatever my focus is at any particular moment.
    - Maybe some kind of filtering system would help? i.e. It's still a flat collection of leaves, but I can toggle some checkboxes to make it show only the ones I want to see at the moment.
  - In my experience, trying to make this system *automatically* run stale checks doesn't feel good; I worry that the more-expensive ones will be run too often, or that the cheap ones won't be run often enough. We've got some heuristics to try to address that (making sure we can tell how much each check is likely to cost in both time and tokens, and how recently it was last run, and whether any of the changes made to the code should be considered to invalidate the latest run, etc.), but for now I think running them manually is probably fine as long as I have a UI that shows me that info.

Let's imagine some kind of filtering UI. Maybe we can make it easy for me to filter the list so that it's showing only the checks for some subsystem, or only the smart-contract-related checks (for any subsystem), or only the meta-level "let's improve the verifier checks themselves" checks, or whatever.

If we had that, I could start up the UI, choose filters that match what I want to focus on at the moment, and see a list of only those checks. Then hopefully the UI would show me how long it's been since they were last run, etc. Maybe that's a good place to start.


## What different kinds of checks do we have?

Another reason why it doesn't quite make sense to have a big rigid hierarchy of checks is because there are multiple dimensions along which we might want to categorize them:
  - which subsystem
  - smart contracts or indexer code or UI code
  - how much intelligence is needed to run the check
  - how much knowledge of the project is needed to run the check

It might make sense to have something like "tagging", or in general for that info to be something that can be easily discerned by examining each check's definition.

## Different dimensions along which we have different kinds of checks

### Level of intelligence

See [here](./verifier-checks-need-founder-level-understanding.md) for more discussion of this, but the idea is:
  - Some checks are just conventional scripts (e.g. unit tests), no LLM-level intelligence needed.
  - Some checks need *some* LLM-level intelligence (e.g. "look at the copy on the UI pages and make sure it makes sense"). For those, we can point an LLM at it with a prompt containing some narrow instructions.
  - Some checks need LLM-level intelligence with a founder-level understanding of the project. For those, we use a frontier-level LLM and give it a prompt describing its task but we also say "read this project's root-level README.md and anything else relevant; also, when you're done your task, please also report on (a) whether the project's documentation was good enough that it was easy for you to find all the info you needed, and (b) whether you've got any suggestions for ways to accomplish part or all of this task in a more-conventional way so that we don't need to keep using frontier-level intelligence and founder-level knowledge of the project in order to verify this aspect of the project." (So we can improve the project's documentation over time, and also make the checks as cheap as possible while still getting the job done.)

### Which subsystem?

Commonality has various subsystems:
  - the statement stuff (signing them, implication attestations between them, etc.)
  - the fundable-project stuff (assurance contracts, with a reimbursement system and a delegation system and so on)
  - the cause-board stuff (seeing a whole ecosystem of projects aligned with some statement)
  - the content-funding stuff (special case of the fundable-project stuff)
  - some stuff about bridges between different causes
  - whatever else I've forgotten

### What kind of code?

  - smart contracts (obviously super-important to get right; we should have many checks for this, including linting and conventional automated tests and also LLM-level intelligence that basically does an audit)
  - indexer code (not much here, we keep the indexer very thin)
  - UI code (we can have basic UI tests, e2e tests, and also LLM-level stuff that checks to make sure the copy makes sense, the UI design is well-thought-out in various ways, etc.)
  - peripheral stuff, like AI services (needs whatever kinds of tests are appropriate for that)


## Testnet and mainnet

Now that it's time to start treating the testnet site more seriously (as we get closer to being ready for mainnet), I want to have verifier checks (and other things - notifications, dashboards, etc.) that make sure testnet is still working.

What kind of overall plan would make sense?
  - Notifications when live services go down or have unrecoverable errors. (Note that we may get notifications from Render or whatever. Though IIRC we may have done some work to try to make the services themselves stay up, but send us notification messages?)
  - Some sort of admin dashboard UI. (We may already have this too.)
  - Verifier checks that I can run on command, to check various aspects.
  - No need for exhaustively testing every aspect of the testnet system if it's already covered by the local checks/tests, but do think about what *is* worth checking explicitly on testnet. That is:
    - Maybe do a few end-to-end smoke-tests where we drive the testnet UI, just to make sure that it seems to be working at all.
    - But don't bother end-to-end testing every single route; that's the kind of thing that's better done on the local system. If a couple of routes work on testnet, they probably all do.
    - But also, think specifically about aspects of the system that are *different* between the local system and testnet and mainnet. e.g. Using some kind of real IPFS node rather than the Dockerized one we use locally; sponsored-gas may be meant only for mainnet rather than for the local setup; etc. Make sure we have checks for those.

## Meta checks


I want to look at what verifier checks we have, how they're structured, how we might improve them, and how we might improve the UI so that it's easier for me to stay on top of what's been run recently, what's stale, etc.
