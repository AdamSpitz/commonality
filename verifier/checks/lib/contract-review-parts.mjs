import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { workspacePath } from "./result.mjs";

const root = "../hardhat/contracts";
const sharedSpecs = ["../specs/tech/security.md", "../specs/tech/shared/funding-decomposition.md"];
const specsByGroup = {
  "alignment-attestations": ["tech/subsystems/aligning", "product/alignment-anti-abuse.md"],
  "content-funding": ["tech/subsystems/content-funding"],
  delegation: ["tech/subsystems/delegation", "tech/subsystems/lazyGiving"],
  identity: ["tech/subsystems/claimable-beneficiaries.md", "tech/shared/unique-human-id.md"],
  "individual-projects": [
    "tech/subsystems/claim-tickets.md", "tech/subsystems/claimable-beneficiaries.md",
    "tech/subsystems/work-items.md", "tech/subsystems/lazyGiving", "product/structured-fundable-work.md",
    "product/fund-now-claim-later.md"
  ],
  nudger: ["tech/subsystems/nudger"],
  "published-data": ["tech/subsystems/published-data", "tech/published-data-ipfs-cutover-plan.md"],
  "sponsored-gas": ["tech/sponsored-gas.md", "tech/gas-sponsorship.md", "decisions/0032-sponsored-gas-postop-buffer.md"],
  statements: ["tech/subsystems/conceptspace/statements.md", "product/statement-images.md"],
  subjectiv: ["tech/subsystems/subjectiv"],
  utils: ["tech/subsystems/mutable-refs", "tech/contract-versioning.md"]
};

async function filesUnder(relative, extension) {
  if (relative.endsWith(extension)) return [relative];
  const entries = await readdir(workspacePath(relative), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (relative === root && entry.name === "test") continue;
    const file = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(file, extension));
    else if (entry.isFile() && file.endsWith(extension)) files.push(file);
  }
  return files.sort();
}

function localImports(file, source) {
  // Solidity permits several import forms. Tokenize strings and comments before
  // matching declarations so comments and strings containing "import" are inert.
  const tokens = source.match(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[\w$]+|;/g) ?? [];
  const imports = [];
  let inImport = false;
  for (const token of tokens) {
    if (token === "import") inImport = true;
    if (token === ";") inImport = false;
    if (inImport && /^["']\./.test(token)) {
      imports.push(path.posix.join(path.posix.dirname(file), token.slice(1, -1)));
    }
  }
  return imports;
}

function groupFor(file) {
  const relative = path.posix.relative(root, file);
  return relative.includes("/") ? relative.split("/")[0] : "root";
}

export async function contractReviewParts({ withSpecs, model, memoize }) {
  const files = await filesUnder(root, ".sol");
  const sources = new Map(await Promise.all(files.map(async (file) => {
    const content = await readFile(workspacePath(file), "utf8");
    return [file, { content, imports: localImports(file, content) }];
  })));
  const groups = new Map();
  for (const file of files) {
    const group = groupFor(file);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(file);
  }

  return Promise.all([...groups].map(async ([id, targets]) => {
    const context = new Set(targets);
    for (const file of context) {
      for (const dependency of sources.get(file).imports) {
        if (!sources.has(dependency)) throw new Error(`Unable to resolve ${dependency}, imported by ${file}`);
        context.add(dependency);
      }
    }
    const otherGroups = [...new Set(Array.from(context, groupFor))];
    const docs = new Map(withSpecs ? sharedSpecs.map((file) => [file, "spec"]) : []);
    if (withSpecs) {
      for (const group of otherGroups) {
        for (const spec of specsByGroup[group] ?? []) {
          for (const file of await filesUnder(`../specs/${spec}`, ".md")) {
            if (group === id || !docs.has(file)) docs.set(file, group === id ? "target-spec" : "spec");
          }
        }
      }
    }
    const contracts = [...context].sort().map((file) => ({
      path: file.slice(3), content: sources.get(file).content, target: groupFor(file) === id
    }));
    return {
      id,
      memoize,
      inputs: [
        { kind: "params", data: { contracts, model } },
        ...[...docs.keys()].sort().map((file) => ({ kind: "file", path: file, as: docs.get(file) }))
      ]
    };
  }));
}
