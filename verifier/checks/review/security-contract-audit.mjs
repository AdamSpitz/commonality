import { emit, errorResult, fail, pass, readInputs, uncertain, writeTextArtifact } from "../lib/result.mjs";
import {
  explorationBriefing,
  FILES_READ_FIELD_SPEC,
  getLlmResponse,
  mergedParams,
  parseJsonObject,
  resolveModel,
  statusFromFindings,
  validateJudgmentResponse,
  writeFilesReadArtifact
} from "../lib/llm-judgment.mjs";

const DEFAULT_TASK_KIND = "big-picture-thinking";

function buildPrompt() {
  return `${explorationBriefing({
    role: "hostile smart-contract auditor",
    purpose: `Audit Commonality's Solidity contracts for ways a caller can steal funds, freeze funds, bypass access control, or break an accounting invariant. This is a review of the contracts as written, not a request to produce an exploit.

Read the accounting and threat-relevant specs the README points to, then read the contract sources under hardhat/contracts/ (skip hardhat/contracts/test/). Pay particular attention to assurance-contract contributions, refunds, withdrawals, deadlines, and DelegatableNotes payment-note flows. Existing Hardhat tests and Slither output are evidence of what is already checked, not a reason to stop reading the code.`
  })}
Look specifically for:
- conservation failures: contributions, refunds, and recipient withdrawals that can disagree with token balances or recorded progress;
- access-control gaps: owner, recipient, or factory powers that a caller can exercise without the intended authority;
- deadline and success/failure boundary mistakes that let funds move on the wrong side of the condition;
- reentrancy or callback assumptions that the tests do not actually pin down;
- disagreements between the specs and the code that would change who can take money.

Do not report style, naming, or gas nits. Do not invent a finding you cannot point at a function. Out of scope: UI, indexer, and off-chain services, except where a contract trusts an address those systems set.

Return ONLY a single JSON object with this exact shape:
{
  "status": "pass" | "uncertain" | "fail",
  "summary": "one-line summary",
${FILES_READ_FIELD_SPEC}
  "findings": [
    {
      "title": "short title",
      "severity": "high" | "medium" | "low",
      "kind": "conservation" | "access-control" | "deadline" | "reentrancy" | "spec-disagreement" | "docs-gap" | "other",
      "evidence": ["contract, function, and the concrete behavior"],
      "recommendation": "what should be true instead"
    }
  ],
  "reportMarkdown": "Markdown report with sections: Scope reviewed, How I briefed myself, Main findings, Suggested fixes, Skipped/uncertain scope"
}

Status policy, which the harness will override from severities:
- "high" only for a concrete path that steals, freezes, or mis-accounts funds, or lets an unauthorized caller move them.
- "medium" for a plausible path you cannot fully close from the code you read.
- "low" for a residual concern that does not by itself move funds.
- Empty findings only if you actually read the fund-moving contracts and the relevant spec.`;
}

emit(async () => {
  const params = mergedParams(readInputs());
  const prompt = buildPrompt();
  const promptArtifact = await writeTextArtifact("prompt.md", prompt, "text/markdown", "Briefing for the hostile contract-audit leaf.");
  const model = resolveModel(params, {
    modelEnvVar: "COMMONALITY_VERIFIER_CONTRACT_AUDIT_MODEL",
    defaultTaskKind: DEFAULT_TASK_KIND
  });

  let llmResult;
  try {
    llmResult = await getLlmResponse(prompt, params, promptArtifact.path, model, {
      fixtureEnvVar: "COMMONALITY_VERIFIER_CONTRACT_AUDIT_FIXTURE_RESPONSE",
      commandEnvVar: "COMMONALITY_VERIFIER_CONTRACT_AUDIT_COMMAND",
      explore: true
    });
  } catch (error) {
    return errorResult(`Could not run contract audit: ${error?.message ?? String(error)}`, { artifacts: [promptArtifact] });
  }

  const rawArtifact = await writeTextArtifact("raw-response.txt", llmResult.text, "text/plain", "Raw LLM response before JSON parsing.");
  let review;
  try {
    review = validateJudgmentResponse(parseJsonObject(llmResult.text), { validStatuses: ["pass", "uncertain", "fail"], arrayFields: ["findings", "filesRead"] });
  } catch (error) {
    return errorResult(`Could not parse contract audit: ${error?.message ?? String(error)}`, { artifacts: [promptArtifact, rawArtifact] });
  }

  const reportArtifact = await writeTextArtifact("report.md", review.reportMarkdown, "text/markdown", "Hostile smart-contract audit report.");
  const filesReadArtifact = await writeFilesReadArtifact(review.filesRead);
  const findings = { filesRead: review.filesRead ?? [], findings: review.findings ?? [], model: model ?? "command-default", usage: llmResult.usage };
  const artifacts = [promptArtifact, rawArtifact, reportArtifact, filesReadArtifact];
  const status = statusFromFindings(review.findings);
  if (status === "fail") return fail(review.summary, { findings, artifacts });
  if (status === "pass") return pass(review.summary, { findings, artifacts });
  return uncertain(review.summary, { findings, artifacts });
});
