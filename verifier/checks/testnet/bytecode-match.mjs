import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { emit, errorResult, fail, pass, readInputs, workspacePath } from "../lib/result.mjs";
import { envValue, readEnvFile, readTestnetConfig, requireOptIn, rpcCall, testnetOptInSkipped } from "./lib.mjs";
import { ADDRESS_KEYS } from "../../../scripts/contract-address-keys.mjs";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function stripSolcMetadata(hex) {
  const body = String(hex ?? "").replace(/^0x/i, "");
  if (body.length < 4 || body.length % 2 !== 0) return body.toLowerCase();
  const buf = Buffer.from(body, "hex");
  const metaLen = buf.readUInt16BE(buf.length - 2);
  if (metaLen < 2 || metaLen + 2 > buf.length) return body.toLowerCase();
  const start = buf.length - 2 - metaLen;
  if (buf[start] !== 0xa1 && buf[start] !== 0xa2) return body.toLowerCase();
  return buf.subarray(0, start).toString("hex");
}

function diffRuns(artifactHex, onChainHex) {
  if (artifactHex.length !== onChainHex.length) return { kind: "length", runs: [] };
  const runs = [];
  let i = 0;
  const a = Buffer.from(artifactHex, "hex");
  const b = Buffer.from(onChainHex, "hex");
  while (i < a.length) {
    if (a[i] === b[i]) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < a.length && a[i] !== b[i]) i += 1;
    const slice = a.subarray(start, i);
    runs.push({ start, length: i - start, artifactAllZero: slice.every((byte) => byte === 0) });
  }
  return { kind: "bytes", runs };
}

export function compareRuntimeBytecode(artifactHex, onChainHex) {
  const artifact = stripSolcMetadata(artifactHex);
  const onChain = stripSolcMetadata(onChainHex);
  const artifactHash = createHash("sha256").update(artifact).digest("hex");
  const onChainHash = createHash("sha256").update(onChain).digest("hex");
  if (artifact === onChain) {
    return { ok: true, matchKind: "exact", artifactHash, onChainHash };
  }
  const diff = diffRuns(artifact, onChain);
  const immutablePlaceholder = diff.kind === "bytes"
    && diff.runs.length > 0
    && diff.runs.every((run) => run.artifactAllZero && run.length % 32 === 0 && run.start % 32 === 0);
  if (immutablePlaceholder) {
    return { ok: true, matchKind: "immutable-placeholder", artifactHash, onChainHash, diffRuns: diff.runs.length };
  }
  return { ok: false, matchKind: "mismatch", artifactHash, onChainHash, diff };
}

async function findArtifact(artifactsDir, contractName) {
  const matches = [];
  async function visit(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "build-info") continue;
        await visit(entryPath);
      } else if (entry.name === `${contractName}.json`) {
        matches.push(entryPath);
      }
    }
  }
  await visit(artifactsDir);
  return matches;
}

function keyToContract() {
  const map = new Map();
  for (const [contractName, keys] of Object.entries(ADDRESS_KEYS)) {
    for (const key of keys) map.set(key, contractName);
  }
  return map;
}

emit(async () => {
  const inputs = readInputs();
  const params = Object.assign({}, ...inputs.filter((input) => input.kind === "params").map((input) => input.data ?? {}));

  if (params.fixture) {
    const compared = compareRuntimeBytecode(params.fixture.artifact, params.fixture.onChain);
    if (!compared.ok) return fail("Fixture bytecode does not match.", { findings: compared });
    return pass(`Fixture bytecode matches (${compared.matchKind}).`, { findings: compared });
  }

  try { requireOptIn(); } catch (error) { return testnetOptInSkipped(error); }

  let config;
  let rpcUrl;
  let env;
  try {
    config = await readTestnetConfig();
    rpcUrl = envValue(config.rpcUrlEnv);
    env = await readEnvFile(config.contractsEnvFile);
  } catch (error) {
    return errorResult(`Could not load testnet bytecode inputs: ${error.message}`);
  }

  const byKey = keyToContract();
  const artifactsDir = workspacePath("..", "hardhat", "artifacts", "contracts");
  const keys = (config.contractAddressKeys ?? []).filter((key) => env[key]);
  const checked = [];
  const mismatches = [];
  const unresolved = [];

  for (const key of keys) {
    const address = env[key];
    const contractName = byKey.get(key);
    if (!contractName) {
      unresolved.push({ key, address, error: "env key is not in scripts/contract-address-keys.mjs" });
      continue;
    }
    if (!ADDRESS_RE.test(address)) {
      mismatches.push({ key, contractName, address, error: "malformed address" });
      continue;
    }
    let artifactPaths;
    try {
      artifactPaths = await findArtifact(artifactsDir, contractName);
    } catch (error) {
      return errorResult(`Could not read Hardhat artifacts: ${error.message}`);
    }
    if (artifactPaths.length !== 1) {
      unresolved.push({ key, contractName, address, error: `expected 1 artifact, found ${artifactPaths.length}` });
      continue;
    }
    const artifact = JSON.parse(await readFile(artifactPaths[0], "utf8"));
    if (artifact.deployedLinkReferences && Object.keys(artifact.deployedLinkReferences).length > 0) {
      unresolved.push({ key, contractName, address, error: "linked bytecode is not compared" });
      continue;
    }
    const code = await rpcCall(rpcUrl, "eth_getCode", [address, "latest"]);
    if (!code.ok || typeof code.result !== "string" || code.result === "0x") {
      mismatches.push({ key, contractName, address, error: "no on-chain bytecode", rpc: code });
      continue;
    }
    const compared = compareRuntimeBytecode(artifact.deployedBytecode, code.result);
    const row = { key, contractName, address, ...compared, artifact: path.relative(workspacePath(".."), artifactPaths[0]) };
    checked.push(row);
    if (!compared.ok) mismatches.push(row);
  }

  const findings = { checked: checked.length, mismatches, unresolved };
  if (mismatches.length > 0) {
    return fail(`Deployed bytecode does not match this tree for ${mismatches.length} contract(s).`, { findings });
  }
  if (unresolved.length > 0) {
    return errorResult(`Bytecode match could not be completed for ${unresolved.length} contract(s).`, { findings });
  }
  if (checked.length === 0) return errorResult("No deployed contract addresses were available to compare.", { findings });
  return pass(`Deployed runtime bytecode matches this tree for ${checked.length} contract(s), metadata stripped.`, { findings });
});
