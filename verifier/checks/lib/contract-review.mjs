import { contractReviewParts } from "./contract-review-parts.mjs";
import {
  FILES_READ_FIELD_SPEC, getLlmResponse, mergedParams, parseJsonObject, resolveModel,
  statusFromFindings, validateJudgmentResponse, writeFilesReadArtifact
} from "./llm-judgment.mjs";
import { CONTRACT_AUDIT_EVIDENCE_PROMPT } from "./contract-audit-evidence.mjs";
import { emit, errorResult, pass, readInputs, result, writeTextArtifact } from "./result.mjs";

export function buildContractReviewPrompt(group, contracts, specs, { retry = false } = {}) {
  const scope = specs.length
    ? "Review whether the target contracts uphold the relevant requirements and safety invariants in the supplied specifications."
    : "Infer intent from the supplied Solidity code alone. Use only the contract snapshots below.";
  const retryNote = retry
    ? "\nYour previous reply was not a JSON object. Return only the JSON object this time.\n"
    : "";
  return `Perform a defensive review of the Commonality Solidity contracts in the ${group} group.

You have no tools. Do not try to read files, run commands, or call functions. Every contract and specification you may use is already included in this prompt. If it is not here, it is out of scope. Reply with only the JSON object, with no preamble.
${retryNote}
${scope} Review every target file, using the imported project contracts as context.
Consider behavior across the supplied contracts. Identify the invariant at risk, cite the relevant code, and recommend a fix.
State where deployed configuration, external dependencies, or interactions outside these snapshots require separate review.
${CONTRACT_AUDIT_EVIDENCE_PROMPT}
Return only this JSON object:
{
  "status": "pass" | "uncertain" | "fail",
  "summary": "one-line summary",
${FILES_READ_FIELD_SPEC}
  "findings": [
    {
      "title": "short title",
      "severity": "high" | "medium" | "low",
      "evidence": ["source location and invariant affected"],
      "recommendation": "defensive fix"
    }
  ],
  "reportMarkdown": "review scope, findings, and coverage limits"
}
List every target contract and any specifications you consulted in filesRead using the exact paths shown.
${specs.length ? "Use the target specifications to evaluate the target contracts." : ""}
High or medium findings fail. Low findings are uncertain.

${[...specs, ...contracts].map((file) => {
    const label = file.label ?? (file.target ? "Target contract" : "Imported contract");
    return `## ${label} — ${file.path}\n\n${file.content}`;
  }).join("\n\n")}`;
}

export function runContractReview({ withSpecs, envPrefix }) {
  return emit(async () => {
    const inputs = readInputs();
    const params = mergedParams(inputs);
    const fixtureEnvVar = `${envPrefix}_FIXTURE_RESPONSE`;
    const commandEnvVar = `${envPrefix}_COMMAND`;
    if (process.argv.includes("--discover")) {
      const parts = await contractReviewParts({
        withSpecs,
        model: resolveModel(params, { modelEnvVar: `${envPrefix}_MODEL`, defaultTaskKind: "big-picture-thinking" }),
        memoize: !process.env[fixtureEnvVar] && !process.env[commandEnvVar] && !params.command
      });
      return pass(`Discovered ${parts.length} contract groups.`, { findings: { parts } });
    }
    const { contracts, model } = params;
    if (!contracts?.length) return errorResult("No contract snapshots were supplied.");
    const specs = inputs.filter((input) => input.kind === "file" && ["spec", "target-spec"].includes(input.as))
      .map((input) => ({
        path: input.path.slice(3), content: input.content,
        label: input.as === "target-spec" ? "Target specification" : "Shared specification"
      }));
    const targetSpecs = specs.filter((file) => file.label === "Target specification");
    if (withSpecs && !targetSpecs.length) return errorResult("No specifications are mapped to this contract group.");
    const missingSpecs = specs.filter((file) => file.content === null);
    if (missingSpecs.length) return errorResult(`Missing review inputs: ${missingSpecs.map((file) => file.path).join(", ")}`);
    const prompt = buildContractReviewPrompt(process.env.VERIFIER_PART, contracts, specs);
    const promptArtifact = await writeTextArtifact("prompt.md", prompt, "text/markdown");
    const artifacts = [promptArtifact];
    const judgmentOptions = {
      validStatuses: ["pass", "uncertain", "fail"], arrayFields: ["findings", "filesRead"]
    };
    try {
      const { usage, review } = await judgmentFromModel({
        prompt, promptPath: promptArtifact.path, contracts, specs, params, model,
        fixtureEnvVar, commandEnvVar, artifacts, judgmentOptions
      });
      artifacts.push(await writeFilesReadArtifact(review.filesRead));
      const allowed = new Set([...contracts, ...specs].map((file) => file.path));
      const reviewed = new Set(review.filesRead ?? []);
      const outside = [...reviewed].filter((file) => !allowed.has(file));
      const missing = contracts.filter((file) => file.target && !reviewed.has(file.path)).map((file) => file.path);
      const specsUnread = withSpecs && !targetSpecs.some((file) => reviewed.has(file.path));
      const findings = { findings: review.findings, filesRead: [...reviewed], missing, outside, specsUnread, model, usage };
      artifacts.push(await writeTextArtifact("report.md", review.reportMarkdown, "text/markdown"));
      const status = statusFromFindings(review.findings, { failSeverities: ["high", "medium"] });
      if (missing.length || outside.length || specsUnread) {
        const coverage = "Review did not account for all required files or cited files outside its scope.";
        return result(status === "fail" ? "fail" : "error", `${coverage} ${review.summary}`, { artifacts, findings });
      }
      return result(status, review.summary, { artifacts, findings });
    } catch (error) {
      return errorResult(`Could not complete contract review: ${error.message}`, { artifacts });
    }
  });
}

function isMissingJson(error) {
  return /JSON object/.test(error?.message ?? "");
}

async function judgmentFromModel({
  prompt, promptPath, contracts, specs, params, model, fixtureEnvVar, commandEnvVar, artifacts, judgmentOptions
}) {
  const readJudgment = async (promptText, artifactPath, rawName) => {
    const response = await getLlmResponse(promptText, params, artifactPath, model, { fixtureEnvVar, commandEnvVar });
    artifacts.push(await writeTextArtifact(rawName, response.text, "text/plain"));
    return {
      ...response,
      review: validateJudgmentResponse(parseJsonObject(response.text), judgmentOptions)
    };
  };
  try {
    return await readJudgment(prompt, promptPath, "raw-response.txt");
  } catch (error) {
    if (!isMissingJson(error)) throw error;
    const retryPrompt = buildContractReviewPrompt(process.env.VERIFIER_PART, contracts, specs, { retry: true });
    return retryJudgment(retryPrompt, artifacts, readJudgment);
  }
}

async function retryJudgment(retryPrompt, artifacts, readJudgment) {
  const retryArtifact = await writeTextArtifact("prompt-retry.md", retryPrompt, "text/markdown");
  artifacts.push(retryArtifact);
  return readJudgment(retryPrompt, retryArtifact.path, "raw-response-retry.txt");
}
