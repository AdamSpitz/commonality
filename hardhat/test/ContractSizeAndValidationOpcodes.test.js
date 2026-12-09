import { expect } from "chai";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const EIP_170 = 24576;

// Ceilings are measured runtime sizes, updated when a contract change needs more space.
// Growing past a ceiling fails this test on purpose. The December review's
// larger numbers (notes 24155, prospective helper 24463) are historical.
//
// `npm run hardhat:coverage` rewrites the bytecode, so DelegatableNotes reports
// over the 24576-byte ceiling and this test fails. That is the coverage tool, not
// a real size overrun. It passes under `npm run hardhat:test:raw`. Do not skip it,
// mark it expected, or loosen the ceiling so the coverage run looks green.
const CEILINGS = {
  "contracts/delegation/DelegatableNotes.sol:DelegatableNotes": 16025,
  "contracts/content-funding/BeneficiaryVerifier.sol:BeneficiaryVerifier": 3085,
  "contracts/content-funding/CreatorAssuranceContractFactory.sol:CreatorAssuranceContractFactory": 15283,
  "contracts/content-funding/ProspectiveContentRoundFactory.sol:ProspectiveRoundDeploymentHelper": 22778,
  "contracts/individual-projects/FixedControllerFactory.sol:FixedControllerFactory": 14481,
};

describe("Deployment size and paymaster validation opcodes", function () {
  it("keeps near-limit contracts under EIP-170 and their recorded ceilings", function () {
    for (const [key, ceiling] of Object.entries(CEILINGS)) {
      const [source, name] = key.split(":");
      const artifactPath = path.join(here, "../artifacts", source, `${name}.json`);
      const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
      const size = (artifact.deployedBytecode.length - 2) / 2;
      expect(size, name).to.be.at.most(EIP_170);
      expect(size, `${name} grew past recorded headroom`).to.be.at.most(ceiling);
    }
  });

  it("rejects GASPRICE and BASEFEE in paymaster validation", function () {
    const script = path.join(here, "../scripts/check-paymaster-validation-opcodes.mjs");
    const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(result.status, result.stderr).to.equal(0);
  });
});
