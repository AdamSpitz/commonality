# syntax=docker/dockerfile:1.7

FROM node:24.14.1-alpine

ARG NPM_VERSION=11.16.0
RUN npm install -g npm@${NPM_VERSION} \
  && apk add --no-cache curl python3 make g++

WORKDIR /app

COPY package.json package-lock.json .npmrc ./
COPY sdk/package.json ./sdk/package.json
COPY integration-tests/package.json ./integration-tests/package.json
COPY hardhat/package.json ./hardhat/package.json
COPY indexer/package.json ./indexer/package.json
COPY services/attester-core/package.json ./services/attester-core/package.json
COPY services/finder-core/package.json ./services/finder-core/package.json
COPY services/implication-attester/package.json ./services/implication-attester/package.json
COPY services/content-attester/package.json ./services/content-attester/package.json
COPY services/beat-memory/package.json ./services/beat-memory/package.json
COPY services/beat-agent/package.json ./services/beat-agent/package.json
COPY services/implication-finder/package.json ./services/implication-finder/package.json
COPY services/content-finder/package.json ./services/content-finder/package.json
COPY service-host/package.json ./service-host/package.json
COPY platform-api-service/package.json ./platform-api-service/package.json
COPY fake-data-generation/package.json ./fake-data-generation/package.json
COPY services/nudger-core/package.json ./services/nudger-core/package.json
COPY services/implication-graph-nudger/package.json ./services/implication-graph-nudger/package.json
COPY services/bridge-creator/package.json ./services/bridge-creator/package.json
COPY services/explorer-curator/package.json ./services/explorer-curator/package.json
COPY published-data-ipfs-mirror/package.json ./published-data-ipfs-mirror/package.json
COPY coherence-badge-worker/package.json ./coherence-badge-worker/package.json
COPY cause-assist/package.json ./cause-assist/package.json
COPY ui/package.json ./ui/package.json
COPY commonality-ui/package.json ./commonality-ui/package.json
# file:../verifier is outside the default context; compose names that checkout localverifier.
COPY --from=localverifier . /verifier
# Host node_modules is the wrong libc; install so the file: dependency's prepare script can build.
RUN rm -rf /verifier/node_modules \
  && npm ci --prefix /verifier \
  && npm run build --prefix /verifier
RUN --mount=type=cache,target=/root/.npm npm ci
COPY sdk ./sdk
COPY services/attester-core ./services/attester-core
COPY services/finder-core ./services/finder-core
COPY services/nudger-core ./services/nudger-core
COPY services/implication-attester ./services/implication-attester
COPY services/content-attester ./services/content-attester
COPY services/beat-memory ./services/beat-memory
COPY services/beat-agent ./services/beat-agent
COPY services/implication-finder ./services/implication-finder
COPY services/content-finder ./services/content-finder
COPY services/implication-graph-nudger ./services/implication-graph-nudger
COPY services/bridge-creator ./services/bridge-creator
COPY services/explorer-curator ./services/explorer-curator
COPY service-host ./service-host
RUN npm run build --workspace=@commonality/sdk
RUN npm run build --workspace=@commonality/attester-core
RUN npm run build --workspace=@commonality/finder-core
RUN npm run build --workspace=@commonality/nudger-core
RUN npm run build --workspace=@commonality/implication-attester
RUN npm run build --workspace=@commonality/content-attester
RUN npm run build --workspace=@commonality/beat-memory
RUN npm run build --workspace=@commonality/beat-agent
RUN npm run build --workspace=@commonality/implication-finder
RUN npm run build --workspace=@commonality/content-finder
RUN npm run build --workspace=@commonality/implication-graph-nudger
RUN npm run build --workspace=@commonality/bridge-creator
RUN npm run build --workspace=@commonality/explorer-curator
RUN npm run build --workspace=@commonality/service-host

EXPOSE 3000

CMD ["node", "service-host/dist/src/cli.js"]
