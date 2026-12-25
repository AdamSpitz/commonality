# 0035. One company operates the infrastructure and the reference verticals

- **Status:** Accepted
- **Date:** 2026-12-17
- **Related specs:** [`specs/product/legal/incorporation.md`](../product/legal/incorporation.md), [`specs/product/legal/lawyer-questions.md`](../product/legal/lawyer-questions.md), [`specs/product/legal/operator-posture.md`](../product/legal/operator-posture.md), [`specs/product/founder-first.md`](../product/founder-first.md)

## Context

18448311 CANADA INC. already exists to operate Commonality: the contracts, sites, indexer, and related services. Adam also runs reference verticals himself (AI risk, Civility, Common Sense Majority) and wants the core product to stay cause-neutral: no featured causes, no ranking, no moderation beyond actually illegal material on the website, contracts usable without permission.

That raised two questions. Should each vertical be its own corporation, so the infrastructure company is not "running causes"? And if not, should Adam run the verticals in his own name, so the company stays purely infrastructural?

The operator-posture notes already said a second organization is cosmetic while the same person controls both. This decision freezes that as the rule for the verticals, and records why the neutrality worry does not change it.

Not legal advice. The election-law question in [lawyer-questions.md](../product/legal/lawyer-questions.md) is still for counsel.

## Decision

**One company operates both the infrastructure and the reference verticals Adam still runs. Do not incorporate a company per vertical. Do not operate those verticals in Adam's personal name.**

Cause-neutrality is a rule about what the core product does, not a rule about what the company is allowed to operate. The company has no opinions. The vertical sites do, in their own voice. The core front door does not promote, rank, or officially endorse the company's other sites. When other people's causes show up, the reference verticals get the same pipes and the same rules.

Say the relationship out loud. An about page can say the same company runs those other sites. Hiding the link is what would make the neutrality claim unbelievable.

Contracts, domains, accounts, and bills for the verticals sit with the company, signed as the company, by Adam as director.

## Alternatives considered

- **A corporation per vertical.** Rejected while Adam is the sole director of each. Same control, extra filings and tax returns, no real liability wall. It also looks like an attempt to launder the connection, which is a worse neutrality story than an honest one.
- **Adam personally operates the verticals; the company operates only the pipes.** Rejected. It does not make the core product look more neutral — it is still him — and it puts ordinary site risk on him instead of on the company. The company exists so the sites have an owner that is not his household.
- **Do not launch the reference verticals until someone else runs them.** Rejected. [ADR 0005](./0005-founder-first-verticals.md) says running them as examples is part of the platform job. Waiting for a third party would stall that. The honest description until then is: he runs the pipes, and he also runs two causes on them, and he does not let the second job leak into the first.

## Consequences

- No new corporations for AI risk, Civility, or Common Sense Majority unless the revisit trigger below fires.
- Public copy must not say "Commonality supports X" as if the infrastructure had picked a side, and must not claim the reference sites are independent operators.
- The company form does not hide Adam. Personal wrongdoing and director duties still attach to him. Political spending is the sharp edge: the company may run the sites, but must not spend on election advertising until counsel answers the question already written in [lawyer-questions.md](../product/legal/lawyer-questions.md).

**Revisit when** someone else actually runs a vertical, with their own decisions, not Adam wearing another hat. That is when a separate organization becomes real, and it should be theirs. Also revisit if counsel says the political subject matter requires a different operator before those sites launch, or before any election-period spending.
