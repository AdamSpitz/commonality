import { runPageSourceReview } from "../lib/page-source-review.mjs";

await runPageSourceReview({
  envPrefix: "COMMONALITY_VERIFIER_PAGE_VISUAL_APPEAL",
  question: "Does the source suggest that the page would look polished and credible?",
  criteria: `- Judge source-visible visual structure: layout hierarchy, density, spacing cues, card/list organization, use of product/chrome components, empty/loading/error presentation, and whether the page is likely to feel unfinished or visually chaotic.
- Do not require a particular aesthetic taste. Focus on launch-relevant visual polish, trustworthiness, scannability, and consistency that can be inferred from component structure/classes.
- Do not complain about copy clarity or task usability unless the issue primarily manifests as visual confusion or lack of polish.

Look for:
- walls of undifferentiated text or controls with weak visual hierarchy;
- placeholder/debug-looking UI, raw JSON/IDs/errors, or obviously unfinished visual states;
- inconsistent use of shared page/card/button/status patterns;
- crowded forms, tables, or lists without grouping or scan paths;
- empty/loading/error states that appear visually broken rather than intentionally designed.`
});
