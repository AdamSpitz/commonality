import { spawn } from "node:child_process";
import { emit, fail, pass, readInputs, truncate, uncertain, workspacePath, writeTextArtifact } from "../lib/result.mjs";

function mergedParams(inputs) {
  return Object.assign({}, ...inputs.filter((input) => input.kind === "params").map((input) => input.data ?? {}));
}

function findFileInput(inputs, inputName) {
  return inputs.find((input) => input.kind === "file" && (input.as === inputName || input.path?.endsWith(inputName)));
}

function runSlither(command, cwd, timeoutMs) {
  const [program, ...args] = command;
  const started = Date.now();
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let child;
    try {
      child = spawn(program, args, { cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      resolve({ launchError: error, durationMs: Date.now() - started, stdout, stderr });
      return;
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      resolve({ timedOut: true, durationMs: Date.now() - started, stdout, stderr });
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ launchError: error, durationMs: Date.now() - started, stdout, stderr });
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, signal, durationMs: Date.now() - started, stdout, stderr });
    });
  });
}

const PINNED_SLITHER_VERSION = "0.11.6";

function detectorKey(detector) {
  return [detector.check, detector.impact, detector.confidence, detector.description].join("\u0000");
}

function sameDetectors(left, right) {
  const a = [...left].map(detectorKey).sort();
  const b = [...right].map(detectorKey).sort();
  return a.length === b.length && a.every((key, index) => key === b[index]);
}

function analyzeParsed(parsed, source, failOnImpacts, uncertainOnImpacts) {
  if (parsed.success === false) {
    return { incomplete: true, source, slitherError: truncate(parsed.error ?? "(no error message)", 2000) };
  }
  const detectors = (parsed.results?.detectors ?? []).map(summarizeDetector);
  const failOn = new Set(failOnImpacts);
  const uncertainOn = new Set(uncertainOnImpacts);
  return {
    incomplete: false,
    source,
    detectors,
    failing: detectors.filter((detector) => failOn.has(detector.impact)),
    uncertaining: detectors.filter((detector) => uncertainOn.has(detector.impact))
  };
}

function summarizeDetector(detector) {
  const description = String(detector.description ?? "").trim().split(/\r?\n/)[0] ?? "";
  return {
    check: detector.check ?? "unknown",
    impact: detector.impact ?? "Unknown",
    confidence: detector.confidence ?? "Unknown",
    description: truncate(description, 240)
  };
}

function renderReport({ detectors, failing, uncertaining, failOnImpacts, uncertainOnImpacts, source }) {
  const lines = [
    "# Slither static analysis",
    "",
    "Deterministic smart-contract static analysis under `facet.security`. Severity gating is derived from detector impact, not a subjective read.",
    "",
    `- source: ${source}`,
    `- fail-on impacts: ${failOnImpacts.join(", ") || "(none)"}`,
    `- uncertain-on impacts: ${uncertainOnImpacts.join(", ") || "(none)"}`,
    `- total detectors: ${detectors.length}`,
    "",
    "## Gating detectors",
    ""
  ];
  const gating = [...failing, ...uncertaining];
  if (gating.length === 0) lines.push("_None._");
  else for (const d of gating) lines.push(`- [${d.impact}/${d.confidence}] ${d.check}: ${d.description}`);
  lines.push("", "## All detectors", "");
  if (detectors.length === 0) lines.push("_None._");
  else for (const d of detectors) lines.push(`- [${d.impact}/${d.confidence}] ${d.check}: ${d.description}`);
  lines.push("");
  return lines.join("\n");
}

emit(async () => {
  const inputs = readInputs();
  const params = mergedParams(inputs);
  const hardhatDir = params.hardhatDir ?? "hardhat";
  const command = Array.isArray(params.command) && params.command.length > 0 ? params.command : ["slither", ".", "--json", "-"];
  const commandTimeoutMs = params.commandTimeoutMs ?? 300_000;
  const failOnImpacts = params.failOnImpacts ?? ["High"];
  const uncertainOnImpacts = params.uncertainOnImpacts ?? ["Medium"];
  const jsonInput = findFileInput(inputs, "slitherJson");
  const expectedVersion = params.expectedVersion ?? PINNED_SLITHER_VERSION;
  const fixtureRuns = Array.isArray(params.fixtureRuns) ? params.fixtureRuns : null;

  // Obtain slither JSON: from a supplied fixture (deterministic tests) or by running slither twice.
  let analyses;
  let slitherVersion = null;
  if (jsonInput || fixtureRuns) {
    const rawRuns = fixtureRuns ?? [jsonInput.content];
    if (rawRuns.some((raw) => raw === null || raw === undefined)) {
      throw new Error("Could not read slither JSON fixture.");
    }
    analyses = rawRuns.map((raw, index) => {
      const source = fixtureRuns ? `fixture-run:${index}` : `fixture:${jsonInput.path ?? jsonInput.as}`;
      try {
        return analyzeParsed(JSON.parse(raw), source, failOnImpacts, uncertainOnImpacts);
      } catch (error) {
        return { parseError: error.message, source, stdoutTail: truncate(raw, 2000) };
      }
    });
  } else {
    const cwd = workspacePath("..", hardhatDir);
    const versionRun = await runSlither([command[0], "--version"], cwd, 30_000);
    slitherVersion = `${versionRun.stdout ?? ""}${versionRun.stderr ?? ""}`.trim();
    if (versionRun.launchError || versionRun.timedOut || !slitherVersion.includes(expectedVersion)) {
      return uncertain(`Slither is not the pinned version ${expectedVersion}; refusing to treat an unpinned binary as the security gate.`, {
        findings: { expectedVersion, slitherVersion, error: versionRun.launchError?.message, timedOut: versionRun.timedOut === true }
      });
    }
    analyses = [];
    for (let index = 0; index < 2; index += 1) {
      const run = await runSlither(command, cwd, commandTimeoutMs);
      const source = `command:${command.join(" ")} (in ${hardhatDir}) run ${index + 1}`;
      if (run.launchError || run.timedOut) {
        return uncertain(`Slither run ${index + 1} did not finish; static analysis is unverified.`, {
          findings: { source, slitherVersion, error: run.launchError?.message, timedOut: run.timedOut === true, stderrTail: truncate(run.stderr, 2000) }
        });
      }
      try {
        analyses.push(analyzeParsed(JSON.parse(run.stdout), source, failOnImpacts, uncertainOnImpacts));
      } catch (error) {
        return uncertain("Slither output was not parseable JSON; static analysis is unverified.", {
          findings: { source, slitherVersion, parseError: error.message, stdoutTail: truncate(run.stdout, 2000) }
        });
      }
    }
  }

  if (analyses.some((analysis) => analysis.parseError || analysis.incomplete)) {
    return uncertain("Slither reported it could not complete analysis; result is unverified.", {
      findings: { slitherVersion, analyses }
    });
  }
  if (analyses.length > 1 && !sameDetectors(analyses[0].detectors, analyses[1].detectors)) {
    return uncertain("Slither runs disagreed. The gate is unverified until two runs return the same detectors.", {
      findings: {
        slitherVersion,
        expectedVersion,
        runCounts: analyses.map((analysis) => analysis.detectors.length),
        runs: analyses.map((analysis) => ({ source: analysis.source, failing: analysis.failing, uncertaining: analysis.uncertaining }))
      }
    });
  }

  const { detectors, failing, uncertaining, source } = analyses[0];
  const artifact = await writeTextArtifact(
    "slither.md",
    renderReport({ detectors, failing, uncertaining, failOnImpacts, uncertainOnImpacts, source }),
    "text/markdown",
    "Slither static-analysis report."
  );
  const findings = { source, slitherVersion, expectedVersion, runs: analyses.length, total: detectors.length, failing, uncertaining, detectors };

  if (failing.length > 0) {
    return fail(`Slither found ${failing.length} ${failOnImpacts.join("/")}-impact finding(s) in the contracts.`, { findings, artifacts: [artifact] });
  }
  if (uncertaining.length > 0) {
    return uncertain(`Slither found ${uncertaining.length} ${uncertainOnImpacts.join("/")}-impact finding(s) worth human review (no ${failOnImpacts.join("/")}-impact).`, { findings, artifacts: [artifact] });
  }
  return pass(`Slither found no ${failOnImpacts.join("/")}- or ${uncertainOnImpacts.join("/")}-impact findings across ${detectors.length} detector(s).`, { findings, artifacts: [artifact] });
});
