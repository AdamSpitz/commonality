# UI

Let's talk through the main UI.

I've been through a few iterations:
  - Originally I thought this was going to be something like eight different [UI domains](./ui-domains.md). The reasoning was that the different pieces of the system have different purposes and different audiences (e.g. Tally was for people who wanted nothing to do with the money stuff; LazyGiving was for people who just wanted to look at fundable projects without any of the "cause" stuff bolted on; Alignment was for seeing a whole cause; etc.), even though they all kinda fit together. The drawback was that (a) this was very confusing, and (b) if you drill down into a cause *first*, then having the different aspects of the cause together on the same site started to feel more natural.
  - So the second iteration was the [cause-first/founder-first](/specs/decisions/0005-founder-first-verticals.md) one. One main website containing all the causes, and then inside a cause you can see statements to sign and projects to fund and so on. The problem with *this* was that it was kinda overwhelming. Too much stuff onscreen at once, too much for a newcomer to feel comfortable with.
  - So the third iteration was the [role-centric UI](./role-centric-ui.md): the home page showed a list of roles the user might want to play, with each role getting its own page optimized for just that role. (A major selling point of Commonality in general is that it does a very good job of allowing a user to do only what he wants to do and nothing more.) The problem with *that* was that honestly it's just extra complexity: now there's this whole new notion of roles, and a user needed to decide which role to click on.

So now I want to try something else.

Thoughts:
  - The "cause-first" idea is still good. You find this site via a link to a particular cause. All the pieces of functionality make sense together within the context of that cause. (So there's no great need for multiple UI domains.)
  - The idea that a user will probably end up specializing in a particular role is good; the idea of structuring the site's navigation tree around choosing a role first is probably not good.
  - The thing is, I feel like Commonality in general is *not* actually so complex that the UI needs to be overwhelming. What I'm hoping for is that I can present the home page in such a way that the various aspects are all there, organized nicely so that it's comprehensible and a user can focus on the parts he cares about, with details (not needed most of the time) tucked away in deeper levels of navigation.

Lemme try designing it on paper.

First, just to get my bearings, what "objects" do we have? Roughly:
  - statement
  - project
  - cause
  - note/pledge
  - work offer/request
  - bridge

Each of those should have pages for viewing it, creating one, etc. (Whatever makes sense, I'm not trying to be precise here.)

Generally, when viewing one, there's the objective info about it, plus if you're logged in it'll show you your relationship to it. (e.g. You signed this statement, you contributed to this project, etc.) 

To maintain neutrality, the site intentionally doesn't "play favourites" (promote particular statements or projects or causes or whatever), so there shouldn't be any pages like "show all the causes" or "show the top 10 causes" or anything like that.

But there can be pages that list statements/projects/causes you've signed/contributed-to/bookmarked/etc.

## Thoughts about how we present various objects

### Statement

When viewing a statement, we should show just the statement stuff, not any money-related stuff, except for a link to a "funding for this statement" page (which is basically like an immutable cause board for only that statement). So a view-statement page stays simple, and doesn't turn off people who just want the statement-signing stuff and want to stay away from the money stuff.

### Project

blah blah whatever

### Cause

This one needs to be very careful not to end up cluttered.

What's in a cause board?
  - Metadata:
    - organizer (keep it concise, and don't waste a lot of screen space on a raw hex string; if it's an ENS name or something then show "Organizer: whoever" as well as being a link, but if it's just an address then just make it a link that says "Organizer")
    - coherence badge or lack thereof
    - description
  - The definition (i.e. which statement(s)). This should be collapsible, and should probably start out collapsed. (I'm hoping the description will be sufficient to let the user know what this is about. Statements are kind of an unnecessary detail to show by default. Except maybe those those immutable "one-statement cause board" pages; those should probably show the statement, since they won't actually have a description.)
  - How much money pledged
  - What kinds of work skills pledged/requested (make sure this is either collapsible or a concise summary with link to a separate page that shows the details)
  - Fundable projects list:
    - Let's be really careful not to make this too cluttered. e.g. Treat the sort criteria and filters as "advanced" controls? But also need to make sure the default view actually shows what's important to show. I dunno, I want some suggestions about this.
  - Leaderboard:
    - Make sure it's collapsible, and collapsed by default.
  - Bridges:
    - Make sure it's collapsible, and collapsed by default.
  - Is there anything else?



### Root site-wide landing page

Note that most people's initial introduction to Commonality will come via a cause board (*not* the root page of the site). (To maintain neutrality, we're not going to be listing popular causes or pushing particular causes.) So while the root page should have some careful thought put into it, its purpose is mostly to explain what the heck this site is in general and then to help a new user sign in with an account, not to present a bunch of info on particular causes.

### User's home page

**Current spec: [home-page.md](./home-page.md).** Notes below are the reasoning that led to it.

A few previous takes on this page, which turned out not to work so well:
  - Something like a cause board for the union of every statement the user has signed. Signing is a public claim of "I believe this"; it's not necessarily "I want to see this in my main home page whenever I log in". Plus it gets overwhelming and jumbled as soon as the user cares about more than one thing.
  - A folder of bookmarked cause boards. Cause boards are how people arrive; they're not necessarily how people stay. Putting bookmarks in the center puts someone else's mix back in charge. Still, that may be what some people want.
  - A list of "role" cards: "go here if you just want to fire-and-forget a donation; go there if you want to browse the list of fundable projects; etc." Feels awkward because it's an artificial extra decision to make. The user really will probably be more drawn to some roles than others, but the UI itself probably shouldn't promote that into a first-class division.

The right solution will probably have *some* elements of all of those:
  - Some sort of "cause-board" kind of thing, in the sense of showing a whole ecosystem of fundable-projects at a glance. That's more-or-less the main point of Commonality in general, so it should be front-and-centre.
    - It shouldn't simply show projects aligned with any statement the user has signed; he should be populating this home-page cause-board-like thing explicitly.
    - It probably shouldn't be a jumbled union of many causes... although it'd probably be good to *allow* the user to create a combined view *if* he wants to.
  - A list of links to bookmarked cause boards isn't necessarily a bad idea.
    - For one thing, a cause board can be a mutable thing, controlled by whoever created it; that may be what the user wants. (i.e. The cause-board's creator can make updates to the statements when that makes sense, and the user may want that.)
    - Plus that would at least keep the user's different interests nicely separated.
    - But OTOH we probably *don't* want the user to have to click into each of his bookmarked things in order to find out whether there's anything interesting in there today.
  - So maybe the solution is to have overview stats/highlights? So that there can be a list of bookmarked cause boards or projects, but each one can show "+3 new projects since yesterday" or "+$1400 pledged" or whatever. (I'm not sure of the details: what info would be useful to convey? if we're showing a delta, when's the baseline? what if the user hasn't looked since a week ago, or if the user already looked an hour ago - do we still show since-yesterday, or do we adjust the baseline, or what? I'm open to suggestions.) The point is to guide the user's attention to new stuff that he may be interested in, without smushing it all together into a mixed board.
  - And then we also need to make sure this stays feeling simple and streamlined for various roles. I don't think it's a good idea to completely split up the different pieces of functionality into role-specific pages, but I wonder whether we can do something like: (a) identify which pieces of high-level summary stats/highlights/info are relevant for each of various roles; (b) make sure each of those gets surfaced all the way to the home page, in a way that will be salient if the user squints at the page; and (c) make sure all the more-detailed info (which the user might *not* be interested in) is collapsible (and the UI *remembers* which pieces the user has expanded or collapsed), so that he ends up with a customized home page that still basically *has* all the info but it's tailored for his interests.



See [personal-dashboard.md](./personal-dashboard.md) for old thinking on what we want this to be, although honestly I don't trust it; we're still figuring this out. If anything, we should probably update that file once we figure this out.



