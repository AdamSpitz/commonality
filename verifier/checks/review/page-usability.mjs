import { runPageSourceReview } from "../lib/page-source-review.mjs";

await runPageSourceReview({
  envPrefix: "COMMONALITY_VERIFIER_PAGE_USABILITY",
  question: "Could a first-time user complete the page's apparent task?",
  criteria: `- Judge source-visible interaction flow: primary actions, navigation choices, form fields, loading/error/empty states, disabled-state explanations, and whether the user can tell what to do next.
- Do not complain about purely visual polish, brand taste, or implementation details unless they create a concrete usability problem.

Look for:
- pages with no obvious primary task or next action;
- forms that can be submitted incorrectly or lack confirmation/recovery paths;
- actions that require prior context, wallet state, or permissions without guidance;
- loading, empty, or error states that strand the user;
- navigation traps, missing back/escape paths, or CTAs that lead away unexpectedly.`
});
