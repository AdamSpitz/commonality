# Operator procedure (day one)

Not legal advice. This is the runbook the December 2026 review assigned to Adam. It does not replace Terms, a privacy policy, or a sanctions vendor feed.

## Who

Adam is the day-one operator. When a company exists, the same steps move to whoever is on call for that company. There is no contract admin key.

## Report address

Use one monitored address, recorded in the live site config as `VITE_OPERATOR_REPORT_EMAIL` when that field is wired, and listed on the site footer once Terms exist. Until then, the address Adam actually reads is the report address. Check it at least once each business day, and the same day for anything that looks like an illegal image.

## Hide list

The live UI fetches `VITE_DISPLAY_DENYLIST_URL`. That JSON may name:

- `deniedCids` — statement or image content ids
- `deniedProjects` — project contract addresses
- `deniedDomains` — beneficiary domains, such as `redcross.org`
- `honoredRetractors` — existing field; leave it unless a publisher retraction policy needs it

Add the smallest entry that hides the thing. A domain hides projects for that beneficiary on our sites. A project address hides that one project, including its funding controls. A content id hides that image or statement. Publish the updated JSON at the same URL. Do not bake the list into an IPFS build.

Candidate and party projects use this same list. Do not add a chain ban for them.

The indexer can also refuse to *serve* rows the operator names:

- `INDEXER_OPERATOR_BLOCK_ADDRESSES` — comma-separated project or wallet addresses
- `INDEXER_OPERATOR_BLOCK_DATA_IDS` — comma-separated `bytes32` content ids

That is a serving filter. It does not delete chain history, and it does not purge the raw event store. Public chain logs are not a private copy we can honestly erase; dropping them would also make the client reconstruct a false history. Say that in the privacy policy.

`BLOCKED_CHANNEL_IDS` on the platform API is a separate hand list for claim refusal. It is not a sanctions feed.

## Email path: "hide this name"

1. Read the message. Confirm it names a domain, project, or content id we are showing.
2. If they say "this is my name, take it down," add the domain or project to the hide list the same day. Do not ask them to prove control before hiding on our sites. Proving control is the on-chain path (disavow, then restrict future project creation). Our sites do not wait for that.
3. Reply that our sites will stop showing it, that the chain record remains, and that contributors can still get money back through the contracts if the beneficiary never claims.
4. Do not edit the contract, seize the pot, or add an admin key.

## Images

1. If a report or the image-safety checker flags a statement image, hide the content id immediately. Do not keep a local copy for "the file."
2. If it is, or might be, child sexual abuse material, do not inspect it further, do not forward the bytes, and report it the same day to the Canadian Centre for Child Protection (Cybertip.ca) and, if US users are involved, to NCMEC's CyberTipline. Record the date, the content id, and that a report was filed. Do not record the image.
3. Other illegal images: hide first, then decide whether a police report is required. When unsure, hide and ask counsel before deleting the only notes of the report.

## What this does not do

- It does not screen sanctions. That still needs a usable list.
- It does not write Terms or a privacy policy.
- It does not stop someone else's site, or the chain, from showing the same project.
