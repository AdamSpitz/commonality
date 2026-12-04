import { emit, errorResult, fail, pass, readInputs, uncertain, writeTextArtifact } from "../lib/result.mjs";
import { CONTRACT_AUDIT_EVIDENCE_PROMPT } from "../lib/contract-audit-evidence.mjs";
import {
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
  return `You are auditing Commonality's Solidity contracts. You have read-only repository tools. Use them only under hardhat/contracts/, and do not open hardhat/contracts/test/.

Do not read the README, specs, docs, tests, or any other description of what the system is supposed to do. If a tool result would take you outside the contracts, stop and do not follow it. The specs are out of bounds so a stupid spec cannot make stupid code look fine.

Read the contracts. Look for bugs, especially really bad ones. Judge that from the code itself: what a careful reader would think the author meant, and where the code does something stupid or unclear anyway. A contract that clearly promises a silly thing and then does it is still a problem.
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

"high" means really bad, "medium" means bad. The harness fails on either. A low finding stays uncertain. Empty findings only if you actually read the contracts and found nothing.`;
}

function outsideContracts(filesRead) {
  const files = Array.isArray(filesRead) ? filesRead : [];
  return files.filter((file) => {
    const path = String(file ?? "").replaceAll("\\", "/");
    return !path.includes("hardhat/contracts/") || path.includes("hardhat/contracts/test/");
  });
}

emit(async () => {
  const params = mergedParams(readInputs());
  const prompt = buildPrompt();
  const promptArtifact = await writeTextArtifact("prompt.md", prompt, "text/markdown", "Code-only intent audit. The model is told not to read specs or other docs.");
  const model = resolveModel(params, {
    modelEnvVar: "COMMONALITY_VERIFIER_CONTRACT_INTENT_MODEL",
    defaultTaskKind: DEFAULT_TASK_KIND
  });

  let llmResult;
  try {
    llmResult = await getLlmResponse(prompt, params, promptArtifact.path, model, {
      fixtureEnvVar: "COMMONALITY_VERIFIER_CONTRACT_INTENT_FIXTURE_RESPONSE",
      commandEnvVar: "COMMONALITY_VERIFIER_CONTRACT_INTENT_COMMAND",
      explore: true
    });
  } catch (error) {
    return errorResult(`Could not run contract intent audit: ${error?.message ?? String(error)}`, { artifacts: [promptArtifact] });
  }

  const rawArtifact = await writeTextArtifact("raw-response.txt", llmResult.text, "text/plain", "Raw LLM response before JSON parsing.");
  let review;
  try {
    review = validateJudgmentResponse(parseJsonObject(llmResult.text), { validStatuses: ["pass", "uncertain", "fail"], arrayFields: ["findings", "filesRead"] });
  } catch (error) {
    return errorResult(`Could not parse contract intent audit: ${error?.message ?? String(error)}`, { artifacts: [promptArtifact, rawArtifact] });
  }

  const reportArtifact = await writeTextArtifact("report.md", review.reportMarkdown, "text/markdown", "Code-only audit of inferred author intent.");
  const filesReadArtifact = await writeFilesReadArtifact(review.filesRead);
  const prejudiced = outsideContracts(review.filesRead);
  const unread = !Array.isArray(review.filesRead) || review.filesRead.length === 0;
  const findingsList = [...(review.findings ?? [])];
  if (prejudiced.length > 0) {
    findingsList.push({ title: "Audit read outside the contracts", severity: "medium", kind: "other", evidence: prejudiced });
  }
  if (unread) {
    findingsList.push({ title: "Audit did not report reading any contracts", severity: "medium", kind: "other", evidence: [] });
  }
  const findings = { filesRead: review.filesRead ?? [], findings: findingsList, prejudiced, model: model ?? "command-default", usage: llmResult.usage };
  const artifacts = [promptArtifact, rawArtifact, reportArtifact, filesReadArtifact];
  const status = statusFromFindings(findingsList, { failSeverities: ["high", "medium"] });
  const summary = prejudiced.length > 0
    ? `${review.summary} Audit also read outside hardhat/contracts, so it cannot pass.`
    : review.summary;
  if (status === "fail") return fail(summary, { findings, artifacts });
  if (status === "pass") return pass(summary, { findings, artifacts });
  return uncertain(summary, { findings, artifacts });
});
