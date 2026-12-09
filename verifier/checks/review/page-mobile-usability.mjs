import { runPageSourceReview } from "../lib/page-source-review.mjs";

await runPageSourceReview({
  envPrefix: "COMMONALITY_VERIFIER_PAGE_MOBILE_USABILITY",
  question: "Does the source suggest that the page would work well on a phone?",
  criteria: `- Judge source-visible mobile responsiveness: viewport/layout strategy, touch-target sizing, navigation adaptation, content stacking, scroll behavior, and whether the page structure suggests it was designed with mobile users in mind.
- Do not require a particular aesthetic or framework. Focus on mobile-specific usability patterns that can be inferred from component structure, class names (Tailwind, CSS modules), and layout patterns.

Look for:
- fixed-width layouts or content that would overflow/horizontal-scroll on small viewports;
- small touch targets (buttons, links, inputs under ~44px) implied by tight spacing classes or tiny padding;
- unresponsive navigation patterns (wide horizontal menus, no mobile hamburger/sheet/accordion adaptation);
- content density that would be overwhelming on a phone screen (many columns or narrow cards forced side-by-side);
- nested horizontal scrolling regions that would create a bad mobile experience;
- forms, tables, or data grids that would be unusable on narrow screens without responsive adaptation;
- overlays, modals, or drawers with positioning/sizing that would not work on mobile.`
});
