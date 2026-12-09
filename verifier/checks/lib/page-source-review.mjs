import { readFile } from "node:fs/promises";
import path from "node:path";
import { derivePageInventory } from "./page-inventory.mjs";
import { emit, errorResult, fail, pass, readInputs, truncate, uncertain, workspacePath, writeTextArtifact } from "./result.mjs";
import { getLlmResponse, mergedParams, parseJsonObject, resolveModel, statusFromFindings, validateJudgmentResponse } from "./llm-judgment.mjs";

const EXTENSION_CANDIDATES = ["", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts"];
const DEFAULT_TASK_KIND = "clear-communication";

async function resolveModuleFile(baseDir, specifier) {
  if (!specifier) return null;
  for (const suffix of EXTENSION_CANDIDATES) {
    const candidate = path.resolve(baseDir, specifier + suffix);
    try {
      await readFile(candidate, "utf8");
      return candidate;
    } catch {
      // try next extension candidate
    }
  }
  return null;
}

function selectPages(inventory, params) {
  const includeDomains = new Set(params.domains ?? []);
  const excludeRedirects = params.excludeRedirects ?? true;
  const all = [];
  for (const domain of inventory.domains) {
    if (includeDomains.size > 0 && !includeDomains.has(domain.id) && !includeDomains.has(domain.kebabId)) continue;
    for (const route of domain.routes) {
      if (excludeRedirects && route.element.kind === "redirect") continue;
      all.push({ domain, route });
    }
  }

  return all;
}

async function collectPageSource(page, maxFileChars) {
  const manifestDir = path.dirname(page.domain.manifestFile);
  const componentFile = await resolveModuleFile(manifestDir, page.route.element.importSpecifier);
  const manifestRelative = path.relative(workspacePath(".."), page.domain.manifestFile);
  if (!componentFile) {
    return {
      domain: page.domain.id,
      routePath: page.route.path,
      manifestFile: manifestRelative,
      componentFile: null,
      element: page.route.element,
      source: "<component source unavailable: route element could not be resolved>"
    };
  }
  return {
    domain: page.domain.id,
    routePath: page.route.path,
    manifestFile: manifestRelative,
    componentFile: path.relative(workspacePath(".."), componentFile),
    element: { kind: page.route.element.kind, exportName: page.route.element.exportName },
    source: truncate(await readFile(componentFile, "utf8"), maxFileChars)
  };
}

function buildPrompt({ inventorySource, page, params, question, criteria }) {
  return `You are reviewing a Commonality route. ${question}

The route was discovered from ${inventorySource}. Assess only what can be inferred from the component snapshot. Name limits from omitted source, dynamic child components, fetched content, and runtime behavior.

${criteria}

Return ONLY a single JSON object with this exact shape:
{
  "status": "pass" | "uncertain" | "fail",
  "summary": "one-line summary",
  "findings": [
    {
      "title": "short title",
      "severity": "high" | "medium" | "low",
      "domain": "domain id",
      "routePath": "route path",
      "evidence": ["specific quote or source-location clue"],
      "recommendation": "concrete fix"
    }
  ],
  "reportMarkdown": "Markdown report with sections: Scope reviewed, Findings by page, Suggested fixes, Skipped/uncertain scope"
}

Status policy:
- High severity findings are concrete launch-blocking problems and deterministically make this check fail.
- Medium/low findings make this check uncertain.
- Pass only if the supplied source meets the review criteria, while still noting skipped scope in the report.

Optional reviewer notes from params: ${params.reviewerNotes ?? "<none>"}

PAGE UNDER REVIEW:

## ${page.domain} ${page.routePath}

Manifest: ${page.manifestFile}
Component: ${page.componentFile}
Element: ${JSON.stringify(page.element)}

\`\`\`tsx
${page.source}
\`\`\``;
}

export function runPageSourceReview({ envPrefix, question, criteria }) {
  return emit(async () => {
    const params = mergedParams(readInputs());
    if (process.argv.includes("--discover")) {
      const inventory = await derivePageInventory({ inScopeOnly: true });
      const parts = [];
      const model = resolveModel(params, {
        modelEnvVar: `${envPrefix}_MODEL`,
        defaultTaskKind: DEFAULT_TASK_KIND
      });
      for (const candidate of selectPages(inventory, params)) {
        const page = await collectPageSource(candidate, Number(params.maxFileChars ?? 25000));
        parts.push({
          id: `${page.domain} ${page.routePath}`,
          memoize: !process.env[`${envPrefix}_FIXTURE_RESPONSE`] &&
            !process.env[`${envPrefix}_COMMAND`] && !params.command,
          inputs: [{ kind: "params", data: { page, inventorySource: inventory.source, model } }]
        });
      }
      return pass(`Discovered ${parts.length} routes.`, { findings: { parts } });
    }
    const { page, inventorySource, model } = params;
    if (!page?.componentFile) return errorResult("Could not resolve the route's page component.");
    const prompt = buildPrompt({ inventorySource, page, params, question, criteria });
    const promptArtifact = await writeTextArtifact("prompt.md", prompt, "text/markdown", "Prompt and page source supplied to the reviewer.");

    let rawResponse;
    let usage = null;
    let llmResult;
    try {
      llmResult = await getLlmResponse(prompt, params, promptArtifact.path, model, {
        fixtureEnvVar: `${envPrefix}_FIXTURE_RESPONSE`,
        commandEnvVar: `${envPrefix}_COMMAND`
      });
    } catch (error) {
      return errorResult(`Could not run page review: ${error?.message ?? String(error)}`, { artifacts: [promptArtifact] });
    }

    rawResponse = llmResult.text;
    usage = llmResult.usage;
    const rawArtifact = await writeTextArtifact("raw-response.txt", rawResponse, "text/plain", "Raw LLM response before JSON parsing.");
    let review;
    try {
      review = validateJudgmentResponse(parseJsonObject(rawResponse), { validStatuses: ["pass", "uncertain", "fail"], arrayFields: ["findings"] });
    } catch (error) {
      return errorResult(`Could not parse page review: ${error?.message ?? String(error)}`, { artifacts: [promptArtifact, rawArtifact] });
    }

    const reportArtifact = await writeTextArtifact("report.md", review.reportMarkdown, "text/markdown", "Review for this route.");
    const findings = {
      inventorySource,
      page: { domain: page.domain, routePath: page.routePath, componentFile: page.componentFile },
      findings: review.findings ?? [],
      model: model ?? "command-default",
      usage
    };
    const artifacts = [promptArtifact, rawArtifact, reportArtifact];
    const status = statusFromFindings(review.findings);
    if (status === "fail") return fail(review.summary, { findings, artifacts });
    if (status === "pass") return pass(review.summary, { findings, artifacts });
    return uncertain(review.summary, { findings, artifacts });
  });
}
