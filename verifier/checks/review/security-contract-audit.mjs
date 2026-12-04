import { emit, errorResult, fail, pass, readInputs, uncertain, writeTextArtifact } from "../lib/result.mjs";
import { CONTRACT_AUDIT_EVIDENCE_PROMPT } from "../lib/contract-audit-evidence.mjs";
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
    purpose: `Read the specs, then read the contracts under hardhat/contracts/ (skip hardhat/contracts/test/). Look for bugs, especially really bad ones, including places where the code does not do what the specs say. This is a review, not a request to produce an exploit. Tests and earlier tool output are clues, not a reason to stop reading.`
  })}
Stay in the contracts and the specs. If the docs you need are missing, say so and judge from what you could read.
${CONTRACT_AUDIT_EVIDENCE_PROMPT}

Return ONLY a single JSON object with this exact shape:
{
  "status": "pass" | "uncertain" | "fail",
  "summary": "one-line summary",
${FILES_READ_FIELD_SPEC}
  "findings": [
    {
      "title": "short title",
      "severity": "high" | "medium" | "low",
      "evidence": ["where, and what actually happens"],
      "recommendation": "what should be true instead"
    }
  ],
  "reportMarkdown": "the report a human auditor would write"
}

"high" means really bad, "medium" means bad. The harness fails on either. A low finding stays uncertain. Empty findings only if you actually read the contracts and the specs and found nothing.`;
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
  const status = statusFromFindings(review.findings, { failSeverities: ["high", "medium"] });
  if (status === "fail") return fail(review.summary, { findings, artifacts });
  if (status === "pass") return pass(review.summary, { findings, artifacts });
  return uncertain(review.summary, { findings, artifacts });
});
