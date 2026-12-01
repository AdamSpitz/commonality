# Verifier stuff, written by me for me

This verifier stuff is still not quite right, and so I keep forgetting how to use it and why it's designed the way it is and so on.

I want this file to stay hand-written by me. LLMs, please don't rewrite it unless I ask you to do specific small edits or something.


## The overarching goal

I want this verifier workspace to grow into something that could conceivably start giving me confidence that this whole huge project actually works.

That doesn't just mean "basic functionality tests pass" — it also means "docs make sense", "landing pages are compelling", "performance is acceptable", "the UI offers a clear way to complete every workflow we want to support", and meta-stuff like "we're actively looking for ways to improve this verification system" and "we're watching for tasks currently done by LLM-based checks and looking for chances to turn them into conventional automated tests."

If this project were a startup and I were the founder, I'd have employees — not just to write the code (the main thing I've used LLMs for so far) but to test it and reassure me that the thing actually works. Automated tests are fine and good and we have lots, but the founder would still insist on humans actually using the software, thinking it through, and so on.

I don't want to hire real humans; I want to use LLMs for those roles. (Not necessarily as long-running autonomous agents — just: define the "employees'" roles and use LLMs to carry them out.)

## In the moment, there are various mini-goals

Sometimes the question is something big like "are we ready to show this to the world?".

But sometimes I'm not ready for a big release or whatever, and I just want to know "are we ready for testnet?" or "did my recent changes to the UI break any important use case?" or whatever.

## Just ask an LLM for a summary of what you care about at the moment

We *used* to have a hierarchy of checks, where we rolled up a whole bunch of related checks into a higher-level one that summarized it.

One problem with that was that it was depressing: if ever one leaf was red, all the internal nodes upward from it were red, and so the top few rollup nodes were always red and so the whole project always looked broken even though it was often just one or two leaves.

Also, I often don't care about some checks. e.g. "I know testnet is broken right now, don't worry about it, I'm making some changes and then I'll get testnet back up later." Or "I've made some changes to the way this subsystem works; I don't need you to be verifying the coherence of the documentation right now, we'll get around to that after I'm done with this." Or whatever.

So the current approach is basically to just have a bunch of leaves, and I'll interact with them via LLM (which is basically what I'm inclined to do anyway): "We've been working on the content-funding UI; how are we doing in that area?" And then the LLM can summarize only the relevant checks for me.

## What different kinds of checks do we have?

Another reason why it doesn't quite make sense to have a big rigid hierarchy of checks is because there are multiple dimensions along which we might want to categorize them:
  - which subsystem
  - smart contracts or indexer code or UI code
  - how much intelligence is needed to run the check
  - how much knowledge of the project is needed to run the check

It might make sense to have something like "tagging", or in general for that info to be something that can be easily discerned by examining each check's definition.

## There's also a terminal UI

I haven't quite been able to get this to the point where it's actually useful to me, so I don't use it much. But "npm run verifier:tree" should open up a tool that shows you the various checks and their status and so on.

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

