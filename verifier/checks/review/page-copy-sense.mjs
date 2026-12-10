import { runPageSourceReview } from "../lib/page-source-review.mjs";

await runPageSourceReview({
  envPrefix: "COMMONALITY_VERIFIER_PAGE_COPY_SENSE",
  question: "Would the wording make sense to a first-time user?",
  criteria: `- Judge visible user-facing copy, headings, empty states, labels, button text, error/retry text, and explanatory text that appears in these component files.
- Do not complain about implementation details unless they create confusing visible copy.

Look for:
- vague CTAs or headings that do not tell a new user what to do next;
- unexplained product-specific terms;
- contradictory or stale wording;
- empty/error/loading states that would leave the user stuck;
- copy that assumes too much context from another Commonality app.`
});
