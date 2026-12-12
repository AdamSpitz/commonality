// Image builds (Render, plain docker build) only have this repo as context.
// @adamspitz/verifier is a root devDependency installed from the sibling checkout
// ../verifier. Drop it from the copied manifests so `npm ci` does not try to link it.
import { readFileSync, writeFileSync } from "node:fs";

const pkgPath = "package.json";
const lockPath = "package-lock.json";

const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
if (pkg.devDependencies) delete pkg.devDependencies["@adamspitz/verifier"];
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

const lock = JSON.parse(readFileSync(lockPath, "utf8"));
const root = lock.packages?.[""];
if (root?.devDependencies) delete root.devDependencies["@adamspitz/verifier"];
if (lock.packages) {
  delete lock.packages["../verifier"];
  delete lock.packages["node_modules/@adamspitz/verifier"];
}
writeFileSync(lockPath, JSON.stringify(lock) + "\n");
