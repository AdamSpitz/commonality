import { emit, errorResult, fail, pass, readInputs, uncertain, writeTextArtifact } from "../lib/result.mjs";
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

Do not read the README, specs, docs, tests, comments outside those contracts, or any other description of what the system is supposed to do. Those descriptions would prejudice the audit. If a tool result would take you outside the contracts, stop and do not follow it.

Read the contracts. From the code, the function names, and the comments in those files, infer what the author probably meant the contract to do. Then answer two questions:

- Where does the code fail to do what the author obviously intended?
- Where is it not obvious what the author intended?

A contract that clearly promises something silly and then does that silly thing is not a pass. The question is whether it does what a careful reader would conclude the author wanted, not whether it is internally consistent with a bad promise. Unclear intent is a finding, not something to paper over with a guess.

Do not limit yourself to a checklist. Do not report style, naming, or gas nits unless the name or comment is what makes the intent unclear. Do not invent a finding you cannot point at a function.

Return ONLY a single JSON object with this exact shape:
{
  "status": "pass" | "uncertain" | "fail",
  "summary": "one-line summary",
${FILES_READ_FIELD_SPEC}
  "findings": [
    {
      "title": "short title",
      "severity": "high" | "medium" | "low",
      "kind": "not-what-was-intended" | "intent-unclear" | "other",
      "evidence": ["contract, function, and what you think was intended"],
      "recommendation": "what should be true, or what needs to be made obvious"
    }
  ],
  "reportMarkdown": "Markdown report with sections: What I think was intended, Where the code disagrees, Where the intent is unclear, Skipped scope"
}

Severity, which the harness will override from the findings:
- "high" when the code clearly does not do what the author intended, and that can move funds, freeze funds, or grant a caller a power the code itself presents as unauthorized.
- "medium" when the intent of a fund-moving or access-control path is unclear, or when behavior disagrees with the apparent intent in a way you cannot fully close.
- "low" when intent is unclear somewhere that does not move funds.
- Empty findings only if you read the fund-moving contracts and their apparent intent is both clear and kept.`;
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
  const status = statusFromFindings(findingsList);
  const summary = prejudiced.length > 0
    ? `${review.summary} Audit also read outside hardhat/contracts, so it cannot pass.`
    : review.summary;
  if (status === "fail") return fail(summary, { findings, artifacts });
  if (status === "pass") return pass(summary, { findings, artifacts });
  return uncertain(summary, { findings, artifacts });
});
