# Vendor

The temporary verifier tarball was removed. `@adamspitz/verifier` is installed from the sibling checkout `../verifier`.

Docker image builds do not install that package. `scripts/strip-verifier-for-image.mjs` drops it from the copied root manifests before `npm ci`, because Render and plain `docker build` cannot see a path outside this repo.
