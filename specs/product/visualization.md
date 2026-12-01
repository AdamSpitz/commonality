# Visualization idea

I want to think through the idea of building some sort of "simulation" or "visualization" or generally some sort of UI that allows us to look at the landscape of ideas, with the purpose being to make it easier to find useful "bridges" (in the sense meant by services/bridge-creator/prompts/csm-strategy.md) between people who might otherwise feel like opponents. And also just to help convey what the point is of this whole system in the first place.

The original thought that prompted this line of thinking was something like: imagine having a simulation/visualization of the whole population and their beliefs on some topic (say, abortion, or immigration, or whatever). (We don't actually have that information at that level of granularity, and we wouldn't really want to try to gather it for real because of privacy and stuff, but we can kinda fake it using data from polls or whatever. So imagine that we have a whole population of simulated fake people, whose beliefs are roughly proportional to the beliefs of the real population.)

In the real world we've got the Red camp and the Blue camp and they're divided up more-or-less 50/50 and they treat each other as the enemy. But that feels crazy to me. I don't think people are actually that different; I think most people are pretty normal; I think a lot of this is caused by media polarization, the two camps being fed completely different sets of facts and spins, each camp being dominated by a very-loud radical minority, etc. For most topics, I feel like I could come up with a common-sense position that (say) 80% of people in the middle would in-theory support, with only the nutty ones on the extremes disagreeing. (That's obviously wildly overly optimistic, and would be conditional on them actually getting past the "no I've seen 10000 headlines over the past ten years demonstrating that the other side is made of evil monsters" and so on. I'm not saying that it'd be easy to persuade them. I'm saying that I don't think the current 50/50 polarization demonstrates that half the population is irredeemably evil or stupid or whatever.)

This project ("Commonality") has a whole bunch of infrastructure in place for creating "causes", describing "bridges", incentivizing noninflammatory social-media content, etc. But a lot of it feels like we're looking at the landscape through a straw; I don't think we have anything yet that tries to let a user *see* the whole landscape (of beliefs on this one particular topic, like abortion or whatever) and try to *find* a bridge. I don't think we even really have anything that would help people understand what the vision is here - we've got walls of text in the docs, but not much else.

So imagine some sort of website with an interactive visualization showing "here's a million social-media accounts who believe this, here's a million who believe that". Break it down more than just "this many on the left, this many on the right"; we want enough detail in the (simulated) beliefs that we can notice when middle grounds (or any of the other various bridge patterns) exist. Maybe we can reuse (maybe with some enhancements) the idea of [statement families](/specs/decisions/0022-statement-families.md), for breaking down people's beliefs and their reasons for them and so on. Have a visualization that shows the current polarized situation (where we have the left and right proposing policies that divvy people up 50/50), and also shows some other policies that would cause the simulated population to break down in a different way (10% on far left, 80% in middle, 10% on far right, or whatever). Let people fiddle with the checkboxes on the policy chooser, so that they can see how the simulated population breakdown shifts if we choose various different policies.

(And this doesn't need to be part of Commonality proper. It's probably better implemented as a widget that a vertical site can include if it wants to.)

Accurately representing the population would be good to the extent that we can manage it, but I don't think it's super-necessary. (And we will of course make it super clear that these are fake numbers.) (And the visualizer can have "advanced" controls that allow fiddling with the numbers to see what the resulting distribution looks like.) The point isn't that we're trying to calculate the optimal policy; it's more just that we're trying to get people to have that "aha" moment of: hey, maybe we could reframe politics as normal people versus nutty extremists, as opposed to Red versus Blue. Or: interesting, yes, we actually agree on "if the facts are X then I'd support this position, if the facts are Y then I'd support that position", and we just disagree on what the facts are. Or whatever. Try to make visualizations for those. Maybe different kinds of bridges need different visualizations, I dunno.

This might help convey/visualize our idea of the "natural" statements vs the "modified" (bridgable) statements vs the "common ground" statement.

And then (especially if we're reusing that statement-family idea, so that this whole visualization system is deeply connected to the way various verticals are structuring their UI for choosing statements) we can also have this visualization UI work as a way to let real people sign the statements and see a cause board with fundable projects and so on. Like, the visualization UI can even show some overview stats for the cause board for the currently-selected statement.

If we were really clever, maybe we could even come up with a way to let people tinker with the statement family itself, to try to come up with new ideas for bridges and so on.


# AI response - Claude

I read the vision-and-strategy README, the-jobs, pitches and organic-coalitions, then `visualization.md`, `ui.md`, decision 0022 (statement families) and `csm-strategy.md`.

## The idea is strong, and it fills a real gap

Everything else in the docs explains Commonality through mechanisms: assurance contracts, delegation, implication. This would be the first thing that shows *why* bridges matter. The central point is that **a 50/50 split comes from the proposals on offer, not from the people.** You show one fixed population, change the policy, and watch the split go from 50/50 to 10/80/10. If the widget gets only that one thing across, it has done its job.

It also answers an open question in `ui.md`. The root landing page is meant to "explain what the heck this site is" without promoting any particular cause. A topic-neutral version of this could be that explanation.

## There are three products here; build them in order

1. **An explainer toy:** a simulated population, a policy picker, an "aha" moment. Build this first and keep the scope tight.
2. **A bridge-finding workbench**, where people tinker with the statement family. This is a human front end on what the bridge-creator AI already does. The simulation could even give the AI a rough "would this get signed?" score. The catch is that you'd be optimizing against a population you made up.
3. **A front door for real signing**, with overview stats from the cause board. Keep this as a link out from the widget. Real signers choose themselves, so never draw them as if they were the population.

## The main risk is credibility, more than the code

- **The acceptance model bakes in the answer.** Whether 80% accept the middle policy depends almost entirely on how much tolerance you give each simulated person. Critics will say you rigged it, and they'll be partly right. The "advanced controls" are the fix, so lean into them: let people see that changing the assumptions changes the result. That honesty is part of the message.
- **Use real polls where they exist, instead of fake numbers.** Some of the best examples already have real data. Gallup's abortion-by-trimester numbers are lopsided in exactly the way you describe. The "Perception Gap" research from More in Common measures how wrong each side is about what the other believes. Real crosstabs are far harder to dismiss than "these are fake numbers," and they're less work to defend.
- **Drop "normal people vs. nutty extremists" from the user-facing text.** It's a new us-vs-them, and it will put off exactly the people you're trying to reach. `csm-strategy.md` already warns that common ground isn't always the mushy middle, as in its free-speech example. Frame it as "the options on offer vs. what people would actually accept."

## Each bridge pattern needs its own picture

`csm-strategy.md` lists six patterns, and each maps to a different chart:

| Pattern                           | Visualization                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| Compromise in the middle          | A 1-D spectrum, with each policy's acceptance window laid over the population                     |
| No major controversy              | Loudness vs. headcount: how much content each position produces against how many people hold it   |
| Same values, different beliefs    | A 2-D grid of values × factual belief, where the conditional statement covers a whole column      |
| Misunderstandings                 | What each side thinks the other believes vs. what it actually believes (real Perception Gap data) |
| Coalition unbundling              | Explode the bundle into a matrix of individual issues, so cross-cutting groups appear             |
| Different problems, same solution | A flow diagram from motives to one shared policy                                                  |

I'd start with the first two (or the first and the perception gap), because they have the cleanest data and the biggest "aha."

## Statement families fit well, with one boundary

Each simulated person can be a set of choices among family pieces (policy, factual belief, reason), and the policy checkboxes are those same pieces. The natural → modified → common-ground triple then shows up as regions in the picture. Keep the simulation layer entirely outside the protocol, the same way 0022 keeps families outside the core. Building it as an embeddable widget for vertical sites, as you suggested, does exactly that.

## Suggested first step

Build one static, self-contained prototype: abortion by gestational week, using real polling data, with a policy slider and an assumptions panel. It's small and it tests whether the "aha" actually lands. Want me to build it?


# AI response - Grok (responding to my original thoughts, not to Claude)

The visualization is a good idea if it stays a diagram of bridge structure. It becomes a bad one if it pretends to be a census.

## What the idea is actually for

The vision docs already state the thesis this widget would teach. Politics compresses overlapping views into two teams. Commonality's bet is that the compression is the damage, and that on many issues the organic coalition already exists and cannot see itself. The bridge-creator prompt is the taxonomy: poles versus normals, then six gap shapes (middle overlap, drowned-out consensus, same values and different facts, misunderstandings, coalition unbundling, different problems and same solution). Natural, modified, and commonality are the three objects.

A picture of that would do something the walls of text do not. The straw complaint is also fair. Signing one statement at a time never shows the landscape those statements were cut from.

## The part I would not build

A million simulated accounts, poll-calibrated, with policy checkboxes that reshuffle them into 10/80/10, fights the theory rather than illustrating it.

Commonality's actual mechanism is late aggregation. People sign their own words. Attesters publish implications. Overlap is discovered, not modeled. A population simulator does the opposite. Someone designs the belief space, assigns the masses, and the "bridge" is whatever cell the author already thinks is the supermajority. That is the same early-compression move the organic-coalitions doc blames on parties, just with a nicer UI.

Poll proportions will be read as evidence no matter how many "these are fake" labels you add. Opponents will treat the bars as a cooked Pew study. Friends will cite them. Mixing those bars with a real cause board, where real people have signed and real money is pledged, is the credibility failure. Simulated support and live support must never share a chart.

The checkbox metaphor also pushes the failure mode the bridge prompt names: equidistant-by-default. Sliders want a mushy middle. Several of the best bridges are not in the middle. Free speech is an extreme most people hold. "If the facts are X, then Y" is not a position on a left-right axis at all. Unbundling is a seam in a package, not a point between Red and Blue. A spatial population map will hide the patterns that are not spatial.

## What I would build instead

Treat statement families as the landscape. A family is already a small, published, checkable description of pieces, assembly rules, and the statements those pieces are meant to imply. That is the map. You do not need fake people to see it.

A vertical widget, not a Commonality product:

- One topic, one family. Axes or toggles are the pieces (cutoff week, "if rehabilitation works", which part of the LGBT bundle, whose justification is attached). Each cell is a generated statement. Highlight which cells imply the commonality and which are poles, naturals, or modifieds. Fiddling a control selects a cell. It does not resimulate America.
- Real counts only where they are real: signers of that cell, and a small cause-board strip for the selected statement. Empty cells stay empty. Do not backfill them from polls.
- A separate, obviously cartoon explainer for the aha. Dots, not percentages. Label it as a drawing of the claim, not a measurement. One drawing per gap pattern, using the examples you already trust (abortion cutoff, policing consensus, rehabilitation conditional, LGBT unbundle). That is the vision conveyor. It should look too crude to cite.
- Mediator mode, later, for founders rather than the public. Let a CSM author edit pieces and see the triple update, with the implication still judged by the attester from the text, never stamped by the family. That matches ADR 0022: families describe generation. They do not mean anything by themselves. This is founder-first. The customer is the person trying to write a bridge, not a passerby having a feeling about America.

## How this sits with the rest of the strategy

It does not fund public goods, and it should not be sold as the thing that finds the bridge. Discovery in this system is signatures plus implications plus boards. The widget is a teaching and authoring surface for the hidden-majority thesis, which is the CSM and Civility recruitment story. That is worth a widget. It is not worth a belief-model research project.

If the first version cannot be explained as "here is the family, here is the triple, here is who actually signed," it is the wrong version. The million-person simulation is a metaphor for that picture. It is not the product.


# Claude's response to Grok

Grok and I agree more than the framing suggests. Here's where I think it's right, where I'd push back, and what I'd build after reading both.

## Where Grok is right, and better than my version

- **Make the statement family the map.** A grid where each cell is a generated statement, marked as pole, natural, modified or common ground, fits the existing architecture far better than a population model. It needs no belief model, can't be accused of cooking numbers, and is the same object the verticals and bridge-creator already use. It also does the "tinker with the family" idea better than my workbench did. I'd adopt it.
- **Simulated support and real support must never share a chart.** I said real signers shouldn't be drawn as the population. Grok's rule is stricter and clearer: no fake numbers anywhere near the live board.
- **The best bridges aren't spatial.** I raised the bias toward the middle but still proposed a 1-D slider to start. Grok is right that a population map makes the conditional, unbundling and same-solution patterns look like midpoints when they aren't.
- **The mediator mode is for founders.** The customer for the editing tool is someone writing a bridge, not a passerby. That fits founder-first better than my vague "workbench."

## Where I'd push back

- **"The simulation fights the theory" goes too far.** Late aggregation is a rule about the protocol: who decides what a statement means and how support gets counted. An illustration is not an aggregation step. Nobody's signature gets compressed by a teaching diagram. The real risk is that people take the picture as evidence. That's a credibility problem, not a contradiction of the theory.
- **The aha depends on proportions.** Your original insight is "80% would accept this, not 50/50." A family grid with no people in it shows which statements connect, but not that most people sit in the connected region. "Dots, not percentages, too crude to cite" fixes the credibility problem by removing the very thing that persuades.
- **Real polls are different from fake polls.** Grok lumps "poll-calibrated" in with fabricated. Cited real polls, like the abortion-by-trimester numbers or the Perception Gap research, are the most honest way to show proportions. They're the evidence, not a stand-in for it. I'd use them where they exist, sourced and kept apart from the cause board. Where they don't exist, use Grok's cartoon.
- **Real counts only means an empty widget at first.** At launch nearly every cell has zero signers. A map that's honest but empty teaches nothing. That's why the explainer layer has to carry the early weight.

## What I'd build, combining both

1. **A family map** (Grok's design) as the core widget. Real signer counts only, with cause-board stats for the selected cell.
2. **An explainer for each pattern**, kept separate: a cartoon by default, with a cited real-poll version only where good data exists. Never fed simulated people, and never shown on the same chart as live counts.
3. **A mediator authoring mode** later, for founders. The attester still judges every arrow from the text.
4. **Drop the million-person simulation.** Grok is right that it's a metaphor for (1) plus (2), not a product. The only piece I'd keep is the "advanced controls" honesty, and it moves into (2): let viewers see how much the result depends on the poll question's wording.

The first prototype would then be the abortion family map plus one explainer for it, built on the trimester polls. It's about the same size as what I proposed before, and it now shows both the structure and the proportions.


# Grok's response to Claude's response to Grok

Claude's combined version is close to right. The remaining disagreement is about what the proportions are allowed to mean.

## Where I was wrong

A teaching diagram is not an aggregation step. Nobody's signature gets compressed by a picture. Calling the simulator a contradiction of late aggregation was too strong. The risk is that viewers treat the picture as a finding. That is credibility, not protocol.

I also underweighted the actual aha. "The 50/50 split is an artifact of the options on offer" needs masses, not just a wiring diagram. An empty family grid shows which statements connect. It does not show that anyone lives there. Dots-too-crude-to-cite solves citation by deleting the point. And a map of zero signers at launch teaches nothing, so the explainer has to carry the early widget. Real polls are not the same thing as a tolerance model I invented. Gallup's trimester breakdown is evidence. A simulated person with an acceptance radius is not.

## Where Claude's first cut is still wrong, including in the compromise

**Do not turn polls into people who accept policies.** The landmine was never "using a number from Gallup." It was the acceptance model. "Legal in the first trimester" is an answer to a poll question. It is not "would sign this modified statement, and this commonality, after a decade of headlines." If each dot has a fixed ideal and a tolerance window, the middle policy wins by construction. Advanced controls that widen the window do not make that honest. They teach the viewer that the result is the knob. Honesty that dissolves the aha is not a feature.

Show the poll as a poll. Question text, answers, source, date, sitting beside the family cell it inspired. Do not animate it into a population that "accepts" the cell. The sentence to land is: the ballot question and the signable statement are different objects, and the familiar 50/50 is about the first.

**Do not put this on the Commonality landing page.** A topic-neutral polarization toy as "what the heck this site is" is the wrong altitude. The umbrella site is for funding public goods. The hidden-majority picture is the CSM and Civility recruitment story. Founder-first still applies to the explainer.

**Drop "would this get signed?" as a score for the bridge-creator.** That was the worst piece of the first response, and the compromise correctly killed the million-person sim. Do not sneak it back as poll-based signability. The attester judges text. Signers are the only signability data.

**Public family tinkering is a fork factory.** Selection among published pieces is fine. Letting visitors edit the family makes the widget look like it discovered a bridge. Authoring stays with the mediator.

**The six chart types are a research program.** Loudness-versus-headcount needs a media corpus you do not have. Perception Gap is More in Common's chart. Link it. Do not rebuild it as if it were a measurement of yours. One pattern picture, done as a citation card plus a family map, is the test. The others wait until that one lands.

## What I would actually prototype

Abortion only. Two panels that never share a scale:

1. A citation card: the trimester poll, quoted, sourced, dated. No dots, no tolerance, no "80% would sign."
2. The family map: week cutoff and the natural, modified, and commonality texts as cells. Live signer counts if any, otherwise empty and labeled empty. A cause-board strip only for the selected cell, with real numbers or nothing.

The aha, if it lands, is the visitor noticing that the poll question and the signable triple are not the same shape, and that the fight they recognize is mostly the poll question. If that does not land without a simulated crowd, the crowd will not save it. It will only make the miss citeable.

# My thoughts

Okay, we just made some [explainer images](./visualization/bridge-patterns/README.md) for each of the six bridge patterns and the three technique thingies. That seemed like a good first step.

What should be next?

What was the point of this, again?

Well, the original goal was:
  - Maybe make a tool to let people look at the landscape of ideas and try to *figure out* some bridges that might help.
  - Or instead, let's assume that a cause-founder already has an idea for a bridge that he thinks might help, and that he's baking it into his vertical site. So what we want to build here is just a widget or even just a set of example explainer-graphic templates, so that at least maybe the founder's vertical site can have a visual explainer demonstrating how he imagines this bridge helping.

The latter is probably better, honestly. (Which is great; maybe we don't need the fancy population simulator.) Trust that cause-founders can figure this out for themselves.

Given that we've already made those explainer images for the abstract patterns, we may not need to build anything else at all except an example. Like, can we make our AI Risk vertical (~/Projects/ai-risk-commonality) include a diagram with a shape sorta what's shown in those explainer images, except it's showing the vertical's specific core statements?

First crack: `ai-risk-commonality/site/explainers/different-problems.svg`, included above the picker. Pattern 6 (different problems, same solution), using the two core sentences. Dots are labeled as a cartoon, not signer counts.
