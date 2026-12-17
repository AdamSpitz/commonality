# Incorporation plan

Recorded from a planning conversation. This is a practical map, not legal advice. It matches the December 2026 decision in [the legal review](2026-12-review/README.md): form a Canadian for-profit corporation, put the operated stuff in the company's name, and leave nonprofit and US-entity questions for a lawyer.

## Status

**2026-12-15:** Adam finished the online federal filing and paid the $200 fee. Choices made in that sitting: business corporation (not a not-for-profit); numbered name ending in Inc., shown in upper case on the certificate; one class of common shares; incorporate on the first available date rather than waiting for January. Ontario extra-provincial screens were filled in the same pass (activity: software publishing or computer systems design, not charity or finance; Adam as the chief officer or manager in Ontario if he lives there).

**Legal name:** 18448311 CANADA INC.

**Corporation number:** 1844831-1

**Ontario Corporation Number / Business Identification Number (OCN/BIN):** 1001849878

The minute book lives in the private repo `~/Projects/commonality-inc` (bare remote `~/git/commonality-inc.git`), not in this product repo. It is drafted, not signed, and the blanks are not filled. CRA business number not yet found. Company email, bank account, and asset transfers are still to do.

## Where to go

**Federal corporation, filed yourself:** [Corporations Canada online filing](https://ised-isde.canada.ca/cc/lgcy/hm.html). That is the usual path for a solo founder running an internet business. A lawyer is not required for the filing itself if the company is simple (one person, one class of shares, no investors).

A lawyer or an online service (Ownr and similar) is worth it only if they will produce the minute book, bylaws, and share documents, or if the share structure is uncertain. The government filing is the cheap part. The paperwork after it is what people skip.

## Decide these before starting

1. **For-profit Canadian corporation, not a nonprofit, not a Delaware company.** A nonprofit cannot easily pay the founder or take investment later. A US company does not shield a Canadian resident and can create US tax presence we do not want yet. A lawyer can later say if a US entity or nonprofit fits better.

2. **Numbered name first.** Something like "1234567 Canada Inc." skips the name search and the fight over whether "Commonality" is available. The company can still operate publicly as Commonality. A trade name is a separate, usually provincial, registration. Reserve a name only if the legal name itself must be Commonality.

3. **One class of common shares. Adam as sole shareholder and sole director.** Do not invent multiple share classes, family shareholders, or a holding company on day one. That is an accountant conversation, and the tax rules that used to justify it mostly do not.

4. **Registered office in the home province.** A home address is allowed. It becomes a public record. A virtual office is fine if the home address should not be on the public file.

5. **Sole director, resident in Canada.** Federal law requires at least 25% of directors to be Canadian residents. A sole Canadian director satisfies that.

6. **What the company is for, in one sentence.** Operating the sites, indexer, verifier, and related services. Not "we are the protocol" and not "we are a charity." That sentence goes in the articles as a broad business purpose, not a narrow product description.

## What the filing actually is

Online, in one sitting:

- Articles of incorporation (purpose, share structure, any restrictions).
- Registered office address.
- Notice of directors.
- Pay the federal fee (on the order of $200; confirm the current amount on the site).

The certificate of incorporation and a corporation number often arrive the same day.

Then, still required but not part of the click-through people remember:

- **Extra-provincial registration** in the province where the founder lives and actually operates. Federal incorporation does not replace that. The registry depends on the province (BC registry, Ontario Business Registry, and so on).
- **CRA business number.** Often issued with the federal filing. GST/HST registration can wait until the company is charging money or approaching the small-supplier threshold.
- **Minute book:** bylaws, organizational resolutions, share subscription, share certificate, registers of directors, shareholders, and the registered office. This is the part a template or a cheap lawyer is for. "Incorporated" without this is a half-finished company.
- **Business bank account** in the company's name, opened with the certificate and the organizational resolutions. Do not run company expenses through a personal account after this.

## Move these into the company

The company, not Adam personally, should own the domains, deploy keys, service accounts, and any project that pays for Adam's time.

Practically that means:

- Registrar accounts and domains transferred or assigned to the company.
- Hosting, RPC, email, and cloud accounts opened or transferred in the company name, paid from the company account.
- Keys and admin roles held for the company, with a written note that Adam holds them as director, not as personal property.
- A short IP assignment from Adam to the company for the code and brand already created. A template assignment is enough until counsel reviews it. Do this before anyone else contributes code that might later need to be re-licensed.

Contracts, terms of service, and vendor agreements should be signed "Company Name, by Adam, Director," not in a personal name.

## What incorporation does not do

It limits personal liability for ordinary business debts and for a lot of operational risk. It does not:

- Replace Terms, a privacy policy, or a lawyer's look at securities, sanctions, or charity-fundraising rules. Those stay on the before-mainnet list in [the legal risks map](README.md).
- Shield anyone from personal liability for their own fraud, sanctions violations, or some director duties.
- Make the project a charity, or let anyone issue tax receipts. See [tax](tax.md).
- Decide whether Civility or CSM should be a separate entity. Working decision, pending counsel on the election-law part only: [ADR 0035](/specs/decisions/0035-one-company-operates-reference-verticals.md). One company operates the infrastructure and the reference verticals. Do not incorporate a company per vertical while the same person runs them.

## Sensible order

1. Numbered federal corporation, one person, one share class.
2. Extra-provincial registration and business number.
3. Minute book and bank account.
4. Assign domains, accounts, and IP. Start paying costs from the company.
5. Book a short consult with a Canadian business lawyer (and a tax accountant if salary versus dividends needs explaining). Bring the questions already written in [lawyer-questions.md](lawyer-questions.md). Ask them to confirm the for-profit choice. The working decision is that Civility/CSM stay in this company ([ADR 0035](/specs/decisions/0035-one-company-operates-reference-verticals.md)); ask them whether the political subject matter changes that before those sites launch or before any election-period spending.
