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

Locked. Home is personal chrome, not a cause board and not a role launcher. Details and the object boundary live in [personal-dashboard.md](./personal-dashboard.md). The role-card home in [role-centric-ui.md](./role-centric-ui.md) is historical.

Rejected:
  - A silent union of every statement the user has signed. Signing is a public claim, not a subscription. The union also jumbles as soon as they care about more than one thing.
  - A folder of bookmarked cause boards as the feed. Cause boards are how people arrive. They are not how people stay. Putting bookmarks in the center puts someone else's mix back in charge.

What home is:
  - **Watching.** One fundable-projects list, defined explicitly. Empty until the user adds statements. A cause board or statement page offers one-click "watch projects for these"; signing does not add them. Definition stays tiny: included statements, and maybe one geography filter later. No title, no publish, no bridges, no share URL. A named mix other people can open is a cause board, not a second personal object.
  - **Your activity, collapsed.** Signed statements, notes and pledges, contributions, work offers. Counts and a link, not boards. Same idea as object pages: objective info, plus your relationship to it. Home is the index of those relationships.
  - **Saved cause boards, small.** A short list of pages they came in through. Saved links, not the feed.

Empty and first visit should say the split in one line: you arrived on a cause board; signing records what you hold; watching is a separate choice about what shows up here.

Do not rank yet. Trust filter plus "needs money" inside the explicit watch set is enough. The relevance formula in [belief-implication-board-inclusion-and-discovery.md](./belief-implication-board-inclusion-and-discovery.md) is a later ranking pass over that same candidate set, not a reason to show every signed statement now.
