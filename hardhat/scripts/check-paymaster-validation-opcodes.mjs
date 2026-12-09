#!/usr/bin/env node
// Fail if paymaster validation references opcodes ERC-7562 forbids there.
// postOp may read basefee (priceV06). Validation must keep a constant fee bound.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../contracts/sponsored-gas");
const files = [
  "SponsoredGasFees.sol",
  "DeployerGasTankPaymaster.sol",
  "DeployerGasTankPaymasterV06.sol",
  "StatementGasTankPaymaster.sol",
  "StatementGasTankPaymasterV06.sol",
];
const forbidden = [
  /\bgasprice\b/i,
  /\bGASPRICE\b/,
  /\bBASEFEE\b/,
  /\bbasefee\b/i,
  /\btx\.gasprice\b/,
  /\bblock\.basefee\b/,
  /\bblock\.timestamp\b/,
  /\bblock\.number\b/,
  /\bblock\.coinbase\b/,
];

function validationBodies(source) {
  const bodies = [];
  const re = /function\s+(_validatePaymasterUserOp|validatePaymasterUserOp|validate)\b/g;
  let match;
  while ((match = re.exec(source))) {
    const start = source.indexOf("{", match.index);
    let depth = 0;
    for (let i = start; i < source.length; i++) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          bodies.push(source.slice(start, i + 1));
          break;
        }
      }
    }
  }
  return bodies;
}

const hits = [];
for (const file of files) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  const bodies = validationBodies(text);
  if (bodies.length === 0 && file !== "SponsoredGasFees.sol") {
    hits.push(`${file}: no validation function found`);
  }
  bodies.forEach((body) => {
    const code = body.replace(/\/\/.*$/gm, "");
    for (const pattern of forbidden) {
      if (pattern.test(code)) hits.push(`${file}: validation references ${pattern}`);
    }
  });
}

if (hits.length) {
  console.error("Paymaster validation must not reference ERC-7562-forbidden opcodes:");
  for (const hit of hits) console.error(hit);
  process.exit(1);
}
console.log("paymaster validation opcode check ok");
