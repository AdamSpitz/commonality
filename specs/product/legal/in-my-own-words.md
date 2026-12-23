# The legal picture, in my own words

I need to try to get this stuff into my head. We may end up weaving this into the rest of the files, but for now I'll do my own writeup separately right here.

Some major distinctions to help understand the overall map:
  - There's money-related stuff and not-money-related stuff. The former has a bunch of extra risks, obviously.
  - There's smart contracts (which we don't operate), and centralized stuff we operate (websites and services).


## Money stuff

### Are reimbursable receipts securities?

The big concern is something like "do these reimbursable receipts count as securities?" We think no, because:
  - At *most* you get fully reimbursed; you can never make a profit. The receipts are non-transferable, so you can't sell them; the only way you get money back for these is through the reimbursement mechanism, which caps at 100%.
    - We do need to be careful of the language we use and the mechanisms we provide.
    - And this is still not guaranteed and needs a lawyer's input; a contingent promise to repay at cost might still be a "note." (AAA I don't really understand what that means.)

### Does delegation create a complicated legal relationship between the participants?

The big concern here is "if Alice delegates $X to Bob, i.e. she wants Bob to make decisions about which public-good projects to use that money for, does this create some sort of complicated legal relationship between Alice and Bob, where Bob has responsibilities toward Alice and so on?"

This is slightly murky because we do in fact want to try to thread this needle, where the money stays firmly under Alice's control but we also preserve the convenience aspect where Bob is doing the legwork. But:
  - Again, there's never an expectation of profit. (At most reimbursement.) These aren't investments.
  - Bob doesn't get paid for this.
  - There's no recursive delegation; Alice is *explicitly* choosing to delegate to Bob, and Bob can't then delegate Alice's money to Charlie. It's not necessarily a *personal* relationship, but Alice knows who she's delegating to and she explicitly chose that person.
  - Alice can revoke this arrangement at any time.
  - There are various features, like notifications and a waiting period, so that Alice can veto any of Bob's choices.

So the hope is to keep this very close to "the money is Alice's and the decisions are Alice's... with some decision-making assistance from Bob, but at the end of the day it's Alice in control."


### Money transmission is hopefully not an issue because we don't touch the money

We never hold funds, never take a cut of the flow. Users bring their own wallet; any tradfi-onramp stuff goes through Coinbase, not us.

AAA There's still something we need to ask counsel, about FINTRAC; I don't understand it.

### Money laundering is hopefully not an issue because this is a lousy way to do it

Commonality is transparent; this wouldn't be a good way to launder money. (A sophisticated launderer would just use a mixer; there's no point in using Commonality.)

The fiat edges are the licensed parties' (i.e. Coinbase's) job.

### Sanctions: we block at UI level, and value transfer onchain is already trivial

Our operated services refuse to show or help a listed party. The smart contracts are a different story (we're not putting any "we can freeze this pot" backdoor in the smart contracts), but we're not enabling any sort of value transfer that wouldn't already be trivially doable onchain by simply sending money to the target address.

### Raising money for an intended recipient: we make it clear if they haven't endorsed it, plus they can decline, plus we never hold the money

We never hold the money.

The named party can refuse the money (in which case the contributors get their money back; the money never goes to us).

We make sure that the website never presents this as "the intended-recipient endorsed this request for money". We don't use their name or logo in our UI. (Although I don't think we can/should stop the project creator from including the intended-recipient's name in the project's title or description; when I say we don't show the name in the UI, I mean that the "this money is claimable by whoever controls the whatever.org website" thing doesn't show the org's name.) There's a bold "not affiliated, they haven't claimed this" line visible. The intended-recipient can also do the onchain-claim of their name and then make the system forbid creating any more pots for them (and there's a quick way for them to email us and get these hidden on our operated sites, though this doesn't touch the smart contracts - for that they'd need to do the onchain-claim).

We think the law should see this as analogous-but-better-than a group of people simply collecting money that they intend to give to some org. It's clearly not endorsed by the org and the people collecting it aren't claiming that it is. Our system is analogous, but better in the sense that there's no centralized party holding the money (neither us nor the project organizer); the money is held by the smart contract, which will simply refund it if the org refuses to accept it.

Still, this is an open lawyer question, and in particular there's something specifically about California charity-platform rules that I don't understand.

### Charitable solicitation and tax: hopefully not an issue because we simply don't do that and don't imply that we do that

We don't issue tax receipts.

We don't say or imply that donations to ordinary projects are tax-deductible. All the bookkeeping is onchain, so if the project's recipient happens to be a charity and they choose to make use of the onchain info and maybe collect other info and then issue tax receipts, that's their concern; we don't claim that our system does this or that the recipient does this and we don't use any language implying that any of this is a tax-deductible donation.)

### Politics: we don't allow political candidate/party projects on our sites

Our ToS (will, once complete - AAA need to actually do this) say that political candidates and party projects aren't allowed to be hosted on our sites (IIUC we don't need to worry about projects that are directly aimed at "issues", just projects that give to candidates and parties directly) and we have a blocklist for taking them down (from our sites, not from the chain) when we find them.

## Not-money-related stuff

### Incorporated

We incorporated; our name is "18448311 CANADA INC." The point is that the legal risks mostly land on the company, not on personal assets. (AAA there's still some work to do: domains, keys, and accounts still have to move over.)

### We operate sites, and we do takedowns when necessary; we don't (and can't) censor the smart contracts

The core functionality is fundamentally decentralized (smart contracts and IPFS), but we do operate a bunch of stuff: websites, indexer, AI judges, and identity checker.

We're not pretending to be "just a protocol", but we do make a distinction between the decentralized stuff (which we won't control once deployed) and the centralized stuff that we operate. We'll have Terms, and a report address for takedowns (which will take down from our sites, NOT from the smart contracts, which are permissionless).

### Speech: users are the speakers

We've architected this thing so that we're not publishing, the users are publishing. (e.g. Statement text is published onchain by the user; we don't publish arbitrary user-provided images, either; we're displaying them, but the content didn't go through us when it was being uploaded.)

We're also not privileging particular causes or projects; the core sites have no "featured" or "top ten" lists.

We still choose what our sites show. We'll hide violations when we notice them or when we're informed of them.

### Privacy: we can hide from our sites, but can't delete onchain history

Signing a statement is a publically-viewable action that we can't undo (because it's onchain). People can publish "I retract my support for this statement", and compliant UIs (including ours) will stop showing that person's support for the statement, but the fact that he signed and then retracted are both immutable onchain events. We do *say* that prominently, so that a user knows it before the first signature (and we don't pretend that our UI-level filtering is the same as true deletion). And we can encourage a separate wallet for sensitive causes.

