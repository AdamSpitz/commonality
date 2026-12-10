import { runContractReview } from "../lib/contract-review.mjs";

await runContractReview({ withSpecs: true, envPrefix: "COMMONALITY_VERIFIER_CONTRACT_AUDIT" });
