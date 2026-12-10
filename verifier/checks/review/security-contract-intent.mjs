import { runContractReview } from "../lib/contract-review.mjs";

await runContractReview({ withSpecs: false, envPrefix: "COMMONALITY_VERIFIER_CONTRACT_INTENT" });
