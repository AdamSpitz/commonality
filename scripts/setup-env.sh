#!/usr/bin/env bash
#
# Combines deployments/<network>.env + deployments/operator-addresses.env + .env.secrets
# + network defaults into the .env files that each service reads.
# Operator-only secrets live outside the repo and are not written to generated service env files.
#
# Usage:
#   ./scripts/setup-env.sh [network] [all|conceptspace]
#
# network: localhost (default), base-sepolia, mainnet
# conceptspace omits funding contract addresses from the generated files.
# The default all keeps the shared deployment.

set -euo pipefail

NETWORK="${1:-localhost}"
CAPABILITY="${2:-all}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$CAPABILITY" != "all" ] && [ "$CAPABILITY" != "conceptspace" ]; then
	echo "Unknown capability: $CAPABILITY (expected: all, conceptspace)" >&2
	exit 1
fi

# shellcheck source=scripts/lib/secrets.sh
source "$ROOT/scripts/lib/secrets.sh"
SECRETS_FILE="$(commonality_service_secrets_file "$ROOT")"
OPERATOR_SECRETS_FILE="$(commonality_operator_secrets_file)"
DEPLOYMENT_FILE="$ROOT/deployments/${NETWORK}.env"
WALLETS_FILE="$ROOT/deployments/operator-addresses.env"

if [ ! -f "$SECRETS_FILE" ] && [ "$NETWORK" != "localhost" ]; then
	echo "Error: $SECRETS_FILE not found."
	echo "Copy .env.secrets.example to .env.secrets and fill in your values."
	exit 1
fi

if [ ! -f "$DEPLOYMENT_FILE" ]; then
	echo "Error: $DEPLOYMENT_FILE not found."
	echo "Deploy contracts first: ./scripts/deploy-contracts.sh $NETWORK"
	exit 1
fi

# CI does not have the gitignored wallets file. Public operator addresses are
# already recorded in deployments/<network>.env after a contract deploy.
if [ ! -f "$WALLETS_FILE" ] && [ "$NETWORK" != "localhost" ]; then
	echo "Warning: $WALLETS_FILE not found; continuing with $DEPLOYMENT_FILE only."
	echo "Generate local wallets with: node scripts/generate-wallets.mjs"
fi

# --- Load env files into associative array. Later files override earlier files. ---
declare -A VARS

load_env_file() {
	local file="$1"
	[ -f "$file" ] || return 0
	while IFS= read -r line; do
		[[ "$line" =~ ^#.*$ || -z "$line" ]] && continue
		key="${line%%=*}"
		value="${line#*=}"
		VARS["$key"]="$value"
	done <"$file"
}

# Secrets provide credentials and optional service settings. Public values from
# the selected deployment are loaded last so stale cross-chain values cannot
# override the selected chain's contract addresses.
load_env_file "$SECRETS_FILE"
load_env_file_fill_missing() {
	local file="$1"
	[ -f "$file" ] || return 0
	while IFS= read -r line; do
		[[ "$line" =~ ^#.*$ || -z "$line" ]] && continue
		key="${line%%=*}"
		value="${line#*=}"
		if [ -z "${VARS[$key]+x}" ] || [ -z "${VARS[$key]}" ]; then
			VARS["$key"]="$value"
		fi
	done <"$file"
}
if [ "$NETWORK" = "localhost" ]; then
	load_env_file "$WALLETS_FILE"
else
	load_env_file_fill_missing "$WALLETS_FILE"
fi
load_env_file "$DEPLOYMENT_FILE"

DOMAIN_SLUGS=(commonality lazygiving alignment tally content-funding civility common-sense-majority conceptspace)
DOMAIN_URL_VARS=(VITE_COMMONALITY_URL VITE_LAZYGIVING_URL VITE_ALIGNMENT_URL VITE_TALLY_URL VITE_CONTENT_FUNDING_URL VITE_CIVILITY_URL VITE_COMMON_SENSE_MAJORITY_URL VITE_CONCEPTSPACE_URL)

set_if_missing() {
	local key="$1"
	local value="$2"
	if [ -z "${VARS[$key]+x}" ] || [ -z "${VARS[$key]}" ]; then
		VARS[$key]="$value"
	fi
}

ui_domain_origin() {
	local slug="$1"
	local root_domain="$2"
	local environment_label="$3"
	local scheme="${4:-https}"
	local host="$slug"
	if [ -n "$environment_label" ]; then
		host="$host.$environment_label"
	fi
	printf '%s://%s.%s' "$scheme" "$host" "$root_domain"
}

populate_ui_domain_urls() {
	local root_domain="${VARS[UI_PUBLIC_ROOT_DOMAIN]:-}"
	[ -n "$root_domain" ] || return 0

	local environment_label="${VARS[UI_PUBLIC_ENVIRONMENT_LABEL]:-${VARS[COMMONALITY_ENVIRONMENT]:-}}"
	[ "$environment_label" = "mainnet" ] && environment_label=""
	[ "$environment_label" = "local" ] && return 0

	local scheme="${VARS[UI_PUBLIC_URL_SCHEME]:-https}"
	local i origin cors_origins=""
	for i in "${!DOMAIN_SLUGS[@]}"; do
		origin="$(ui_domain_origin "${DOMAIN_SLUGS[$i]}" "$root_domain" "$environment_label" "$scheme")"
		set_if_missing "${DOMAIN_URL_VARS[$i]}" "$origin"
		cors_origins="${cors_origins:+$cors_origins,}$origin"
	done

	set_if_missing VITE_NONINFLAMMATORY_URL "${VARS[VITE_CIVILITY_URL]}"
	set_if_missing VITE_CSM_URL "${VARS[VITE_COMMON_SENSE_MAJORITY_URL]}"
	set_if_missing CLAIM_PAGE_BASE_URL "${VARS[VITE_CONTENT_FUNDING_URL]}/#/claim"

	IFS=',' read -r -a extra_roots <<<"${VARS[UI_CORS_EXTRA_ROOT_DOMAINS]:-}"
	local extra_root trimmed_extra_root
	for extra_root in "${extra_roots[@]}"; do
		trimmed_extra_root="${extra_root//[[:space:]]/}"
		[ -n "$trimmed_extra_root" ] || continue
		for i in "${!DOMAIN_SLUGS[@]}"; do
			origin="$(ui_domain_origin "${DOMAIN_SLUGS[$i]}" "$trimmed_extra_root" "$environment_label" "$scheme")"
			cors_origins="${cors_origins:+$cors_origins,}$origin"
		done
	done
	set_if_missing CORS_ALLOWED_ORIGINS "$cors_origins"
}

# --- Aliases (deployment files use one name; integration tests use another) ---
VARS[PROJECT_ALIGNMENT_CONTRACT_ADDRESS]="${VARS[PROJECT_ALIGNMENT_CONTRACT_ADDRESS]:-${VARS[ALIGNMENT_ATTESTATIONS_CONTRACT_ADDRESS]}}"

# --- Network-specific defaults ---
case "$NETWORK" in
localhost)
	VARS[COMMONALITY_ENVIRONMENT]="local"
	VARS[CHAIN_ID]="31337"
	VARS[RPC_URL]="http://127.0.0.1:8545"
	VARS[IPFS_API]="http://localhost:5001"
	VARS[IPFS_GATEWAY]="http://localhost:8080/ipfs"
	VARS[EVENT_CACHE_URL]="http://localhost:42069"
	VARS[UI_EVENT_CACHE_URL]=""
	VARS[PLATFORM_API_URL]="http://localhost:3001"
	VARS[VITE_DEFAULT_TRUSTED_ATTESTERS]=""
	VARS[VITE_DEFAULT_TRUSTED_CONTENT_ATTESTERS]=""
	VARS[VITE_DEFAULT_TRUSTED_BEAT_AGENTS]=""
	VARS[VITE_DEFAULT_NUDGERS]=""
	;;
base-sepolia)
	VARS[COMMONALITY_ENVIRONMENT]="testnet"
	VARS[CHAIN_ID]="84532"
	VARS[BASE_SEPOLIA_RPC_URL]="${VARS[BASE_SEPOLIA_RPC_URL]:-https://sepolia.base.org}"
	VARS[RPC_URL]="${VARS[BASE_SEPOLIA_RPC_URL]}"
	VARS[IPFS_API]="${VARS[IPFS_API]:-https://ipfs.io/api/v0}"
	VARS[IPFS_GATEWAY]="${VARS[IPFS_GATEWAY]:-https://ipfs.io/ipfs}"
	VARS[EVENT_CACHE_URL]="${VARS[EVENT_CACHE_URL]:-https://commonality-indexer.onrender.com}"
	VARS[PLATFORM_API_URL]="${VARS[PLATFORM_API_URL]:-https://commonality-platform-api.onrender.com}"
	VARS[VITE_CAUSE_ASSIST_URL]="${VARS[VITE_CAUSE_ASSIST_URL]:-https://commonality-cause-assist.onrender.com}"
	VARS[VITE_IMPLICATION_ATTESTER_URL]="${VARS[VITE_IMPLICATION_ATTESTER_URL]:-https://commonality-service-host-attesters.onrender.com/implication-attester}"
	VARS[BASE_SEPOLIA_PAYMASTER_URL]="${VARS[BASE_SEPOLIA_PAYMASTER_URL]:-${VARS[PLATFORM_API_URL]}/sponsored-gas/paymaster}"
	;;
mainnet)
	VARS[COMMONALITY_ENVIRONMENT]="mainnet"
	VARS[CHAIN_ID]="1"
	VARS[MAINNET_RPC_URL]="${VARS[MAINNET_RPC_URL]:-https://eth.llamarpc.com}"
	VARS[RPC_URL]="${VARS[MAINNET_RPC_URL]}"
	VARS[IPFS_API]="${VARS[IPFS_API]:-https://ipfs.io/api/v0}"
	VARS[IPFS_GATEWAY]="${VARS[IPFS_GATEWAY]:-https://ipfs.io/ipfs}"
	VARS[BASE_PAYMASTER_URL]="${VARS[BASE_PAYMASTER_URL]:-${VARS[PLATFORM_API_URL]:-}/sponsored-gas/paymaster}"
	;;
*)
	echo "Unknown network: $NETWORK (expected: localhost, base-sepolia, mainnet)"
	exit 1
	;;
esac

if [ "$NETWORK" != "localhost" ]; then
	for key in RPC_URL EVENT_CACHE_URL PLATFORM_API_URL IPFS_GATEWAY; do
		value="${VARS[$key]:-}"
		if [[ "$value" =~ ^https?://(localhost|127\.0\.0\.1)(:|/|$) ]]; then
			echo "Error: refusing mixed $NETWORK profile: $key points at $value" >&2
			exit 1
		fi
	done
fi

populate_ui_domain_urls

if [ "$CAPABILITY" = "conceptspace" ]; then
	while IFS= read -r key; do
		[ -n "$key" ] || continue
		unset "VARS[$key]"
	done < <(cd "$ROOT" && node --input-type=module -e '
		import { FUNDING_ENV_KEYS } from "./scripts/deployment-manifest.mjs";
		for (const key of FUNDING_ENV_KEYS) console.log(key);
	')
	VARS[INDEXER_CONTRACTS]="conceptspace"
	VARS[SERVICE_HOST_CAPABILITY]="conceptspace"
fi

# ============================================================
# 1. Root .env — used by docker-compose, hardhat, indexer
# ============================================================
echo "# Auto-generated by scripts/setup-env.sh for network: $NETWORK" >"$ROOT/.env"
echo "# Do not edit — re-run the script to regenerate." >>"$ROOT/.env"
echo "" >>"$ROOT/.env"

ROOT_VARS=(
	COMMONALITY_ENVIRONMENT CHAIN_ID
	UI_PUBLIC_ROOT_DOMAIN UI_PUBLIC_ENVIRONMENT_LABEL UI_PUBLIC_URL_SCHEME UI_CORS_EXTRA_ROOT_DOMAINS
	IMPLICATION_ATTESTER_PRIVATE_KEY CONTENT_ATTESTER_PRIVATE_KEY BEAT_AGENT_PRIVATE_KEY VERIFIER_PRIVATE_KEY
	CAUSE_ASSIST_COHERENCE_ATTESTER_PRIVATE_KEY
	ALIGNMENT_TRUST_BOOTSTRAP_PRIVATE_KEY
	IMPLICATION_GRAPH_NUDGER_PRIVATE_KEY BRIDGE_CREATOR_PRIVATE_KEY EXPLORER_CURATOR_PRIVATE_KEY
	IMPLICATION_ATTESTER_TRUSTED_FINDER_KEY IMPLICATION_FINDER_ATTESTER_FINDER_KEY
	CONTENT_ATTESTER_TRUSTED_FINDER_KEY CONTENT_FINDER_ATTESTER_FINDER_KEY BEAT_AGENT_TRUSTED_FINDER_KEY BEAT_AGENT_FINDER_KEY
	DEPLOYER_ADDRESS CONTRACT_ADMIN_ADDRESS ENS_OWNER_ADDRESS IMPLICATION_ATTESTER_ADDRESS CONTENT_ATTESTER_ADDRESS BEAT_AGENT_ADDRESS
	CAUSE_ASSIST_COHERENCE_ATTESTER_ADDRESS
	BENEFICIARY_VERIFIER_TRUSTED_SIGNER_ADDRESS VERIFIER_ADDRESS
	IMPLICATION_GRAPH_NUDGER_ADDRESS BRIDGE_CREATOR_ADDRESS EXPLORER_CURATOR_ADDRESS
	IMPLICATION_ATTESTER_PAYMENT_ADDRESS CONTENT_ATTESTER_PAYMENT_ADDRESS BEAT_AGENT_PAYMENT_ADDRESS
	VITE_DEFAULT_TRUSTED_ATTESTERS VITE_DEFAULT_TRUSTED_CONTENT_ATTESTERS VITE_DEFAULT_TRUSTED_BEAT_AGENTS
	VITE_DEFAULT_ALIGNMENT_TRUST_ROOT
	ALIGNMENT_TRUST_DENYLISTED_ADDRESS
	VITE_NONINFLAMMATORY_TOPIC_CID VITE_DEFAULT_NUDGERS VITE_CSM_MEDIATOR_NUDGER
	OPENROUTER_API_KEY OPENROUTER_MODEL XAI_API_KEY VITE_WALLETCONNECT_PROJECT_ID
	PIMLICO_API_KEY BASE_SEPOLIA_BUNDLER_URL BASE_SEPOLIA_PAYMASTER_URL BASE_BUNDLER_URL BASE_PAYMASTER_URL
	DEPLOYER_GAS_TANK_ADDRESS DEPLOYER_GAS_TANK_PAYMASTER_ADDRESS DEPLOYER_GAS_TANK_PAYMASTER_V06_ADDRESS
	STATEMENT_GAS_TANK_ADDRESS STATEMENT_GAS_TANK_PAYMASTER_ADDRESS STATEMENT_GAS_TANK_PAYMASTER_V06_ADDRESS
	SPONSORED_GAS_ENTRY_POINT_ADDRESS SPONSORED_GAS_ENTRY_POINT_V06_ADDRESS
	ALIGNMENT_TOPIC_STATEMENT_CID CONTENT_ATTESTER_NAME CONTENT_ATTESTER_PROMPT_TEMPLATE CONTENT_ATTESTER_PROMPT_TEMPLATE_FILE
	BEAT_MEMORY_ENABLED BEAT_MEMORY_BEAT_ID BEAT_MEMORY_PURPOSES BEAT_MEMORY_BEAT_DEFINITION_JSON BEAT_MEMORY_BEAT_DEFINITION_FILE
	BEAT_MEMORY_INGESTION_STATE_FILE BEAT_MEMORY_MEMORY_FILE BEAT_MEMORY_METRICS_LOG_FILE BEAT_MEMORY_WORKER_POLL_INTERVAL_MS BEAT_MEMORY_LLM_EXTRACTION_ENABLED
	BEAT_AGENT_ENABLED BEAT_AGENT_BEAT_ID BEAT_AGENT_NAME BEAT_AGENT_PROMPT_TEMPLATE BEAT_AGENT_PROMPT_TEMPLATE_FILE BEAT_AGENT_INGESTION_STATE_FILE BEAT_AGENT_MEMORY_FILE
	BEAT_AGENT_EVALUATION_LOG_FILE BEAT_AGENT_METRICS_LOG_FILE BEAT_AGENT_FINDER_ENABLED BEAT_AGENT_FINDER_STATE_FILE BEAT_AGENT_FINDER_ATTESTER_URL BEAT_AGENT_BEAT_KEYWORDS
	BEAT_AGENT_PLATFORM_API_URL BEAT_AGENT_MINIMUM_CONFIDENCE BEAT_AGENT_ESTIMATED_INPUT_TOKENS BEAT_AGENT_ESTIMATED_OUTPUT_TOKENS
	X_API_BEARER_TOKEN
	COINBASE_CDP_API_KEY_ID COINBASE_CDP_API_KEY_SECRET BASE_RPC_URL
	ONRAMP_RATE_LIMIT_WINDOW_MS ONRAMP_RATE_LIMIT_MAX_REQUESTS
	CORS_ALLOWED_ORIGINS CLAIM_PAGE_BASE_URL PLATFORM_API_URL VITE_ENABLE_CHANNEL_METADATA_LOOKUP
	VITE_CAUSE_ASSIST_URL VITE_IMPLICATION_ATTESTER_URL
	BASE_SEPOLIA_RPC_URL MAINNET_RPC_URL RPC_URL
	BELIEFS_CONTRACT_ADDRESS IMPLICATIONS_CONTRACT_ADDRESS
	TRUST_REGISTRY_ADDRESS NUDGE_PUBLICATIONS_CONTRACT_ADDRESS SUGGESTED_NAMES_ADDRESS PUBLISHED_DATA_CONTRACT_ADDRESS PUBLISHED_DATA_START_BLOCK
	ALIGNMENT_ATTESTATIONS_CONTRACT_ADDRESS ALIGNMENT_ATTESTATIONS_ADDRESS
	PROJECT_ALIGNMENT_CONTRACT_ADDRESS
	DELEGATABLE_NOTES_CONTRACT_ADDRESS DELEGATABLE_NOTES_ADDRESS
	MUTABLE_REF_UPDATER_CONTRACT_ADDRESS MUTABLE_REF_UPDATER_ADDRESS
	ASSURANCE_CONTRACT_FACTORY_ADDRESS ERC1155_FACTORY_ADDRESS
	ETH_THRESHOLD_CONDITION_FACTORY_ADDRESS
	NOTE_INTENT_ADDRESS PAYMENT_TOKEN_ADDRESS PAYMENT_TOKEN_SYMBOL PAYMENT_TOKEN_DECIMALS PROJECT_FACTORY_ADDRESS
	BENEFICIARY_VERIFIER_ADDRESS CONTENT_REGISTRY_ADDRESS BENEFICIARY_REGISTRY_ADDRESS
	BENEFICIARY_ESCROW_ADDRESS CREATOR_CONTRACT_FACTORY_ADDRESS PROSPECTIVE_CONTENT_ROUND_FACTORY_ADDRESS
	START_BLOCK CONTENT_FUNDING_START_BLOCK
	INDEXER_CONTRACTS SERVICE_HOST_CAPABILITY
	IPFS_API IPFS_GATEWAY
	EVENT_CACHE_URL DISPLAY_DENYLIST_URL POLICY_BUNDLE_URL
	VITE_COMMONALITY_URL VITE_LAZYGIVING_URL VITE_ALIGNMENT_URL VITE_TALLY_URL
	VITE_CONTENT_FUNDING_URL VITE_CIVILITY_URL VITE_COMMON_SENSE_MAJORITY_URL VITE_NONINFLAMMATORY_URL VITE_CSM_URL VITE_CONCEPTSPACE_URL
	VITE_TEST_DATA_REGISTRY_URL
	NUM_USERS NUM_ROUNDS
)

for key in "${ROOT_VARS[@]}"; do
	[ -n "${VARS[$key]+x}" ] && echo "${key}=${VARS[$key]}" >>"$ROOT/.env"
done

echo "  wrote $ROOT/.env"

# ============================================================
# 2. integration-tests/.env.local — same as root .env
# ============================================================
cp "$ROOT/.env" "$ROOT/integration-tests/.env.local"
echo "  wrote $ROOT/integration-tests/.env.local"

# ============================================================
# 3. ui/.env — VITE_-prefixed vars + contract addresses
# ============================================================
{
	echo "# Auto-generated by scripts/setup-env.sh for network: $NETWORK"
	echo "# Do not edit — re-run the script to regenerate."
	echo ""
	echo "COMMONALITY_ENVIRONMENT=${VARS[COMMONALITY_ENVIRONMENT]:-local}"
	echo "VITE_CHAIN_ID=${VARS[CHAIN_ID]:-}"
	echo "VITE_WALLETCONNECT_PROJECT_ID=${VARS[VITE_WALLETCONNECT_PROJECT_ID]:-}"
	if [ "${VARS[COMMONALITY_ENVIRONMENT]:-local}" = "mainnet" ]; then
		echo "VITE_SPONSORED_GAS_PAYMASTER_URL=${VARS[BASE_PAYMASTER_URL]:-}"
	else
		echo "VITE_SPONSORED_GAS_PAYMASTER_URL=${VARS[BASE_SEPOLIA_PAYMASTER_URL]:-}"
	fi
	if [ -n "${VARS[UI_EVENT_CACHE_URL]+x}" ]; then
		echo "VITE_EVENT_CACHE_URL=${VARS[UI_EVENT_CACHE_URL]}"
	else
		echo "VITE_EVENT_CACHE_URL=${VARS[EVENT_CACHE_URL]:-}"
	fi
	echo "VITE_DISPLAY_DENYLIST_URL=${VARS[DISPLAY_DENYLIST_URL]:-}"
	echo "VITE_POLICY_BUNDLE_URL=${VARS[POLICY_BUNDLE_URL]:-}"
	echo "VITE_ETH_RPC_URL=${VARS[RPC_URL]:-}"
	echo "VITE_BELIEFS_CONTRACT_ADDRESS=${VARS[BELIEFS_CONTRACT_ADDRESS]:-}"
	echo "VITE_IMPLICATIONS_CONTRACT_ADDRESS=${VARS[IMPLICATIONS_CONTRACT_ADDRESS]:-}"
	echo "VITE_MUTABLE_REF_UPDATER_CONTRACT_ADDRESS=${VARS[MUTABLE_REF_UPDATER_CONTRACT_ADDRESS]:-}"
	echo "VITE_DELEGATABLE_NOTES_CONTRACT_ADDRESS=${VARS[DELEGATABLE_NOTES_CONTRACT_ADDRESS]:-}"
	echo "VITE_NOTE_INTENT_CONTRACT_ADDRESS=${VARS[NOTE_INTENT_ADDRESS]:-}"
	echo "VITE_ASSURANCE_CONTRACT_FACTORY_ADDRESS=${VARS[ASSURANCE_CONTRACT_FACTORY_ADDRESS]:-}"
	echo "VITE_ERC1155_FACTORY_ADDRESS=${VARS[ERC1155_FACTORY_ADDRESS]:-}"
	echo "VITE_ALIGNMENT_ATTESTATIONS_CONTRACT_ADDRESS=${VARS[ALIGNMENT_ATTESTATIONS_CONTRACT_ADDRESS]:-}"
	echo "VITE_TRUST_REGISTRY_CONTRACT_ADDRESS=${VARS[TRUST_REGISTRY_ADDRESS]:-}"
	echo "VITE_NUDGE_PUBLICATIONS_CONTRACT_ADDRESS=${VARS[NUDGE_PUBLICATIONS_CONTRACT_ADDRESS]:-}"
	echo "VITE_STATEMENT_IMAGES_CONTRACT_ADDRESS=${VARS[STATEMENT_IMAGES_CONTRACT_ADDRESS]:-}"
	echo "VITE_SUGGESTED_NAMES_ADDRESS=${VARS[SUGGESTED_NAMES_ADDRESS]:-}"
	echo "VITE_PUBLISHED_DATA_CONTRACT_ADDRESS=${VARS[PUBLISHED_DATA_CONTRACT_ADDRESS]:-}"
	echo "VITE_IPFS_GATEWAY=${VARS[IPFS_GATEWAY]:-}"
	echo "VITE_PROJECT_FACTORY_CONTRACT_ADDRESS=${VARS[PROJECT_FACTORY_ADDRESS]:-}"
	echo "VITE_PAYMENT_TOKEN_ADDRESS=${VARS[PAYMENT_TOKEN_ADDRESS]:-}"
	echo "VITE_PAYMENT_TOKEN_REGISTRY_ADDRESS=${VARS[PAYMENT_TOKEN_REGISTRY_ADDRESS]:-}"
	echo "VITE_POINTS_TOKEN_ADDRESS=${VARS[POINTS_TOKEN_ADDRESS]:-}"
	echo "VITE_ALT_PAYMENT_TOKEN_ADDRESS=${VARS[ALT_PAYMENT_TOKEN_ADDRESS]:-}"
	echo "VITE_PAYMENT_TOKEN_SYMBOL=${VARS[PAYMENT_TOKEN_SYMBOL]:-}"
	echo "VITE_PAYMENT_TOKEN_DECIMALS=${VARS[PAYMENT_TOKEN_DECIMALS]:-}"
	echo "VITE_CONTENT_REGISTRY_ADDRESS=${VARS[CONTENT_REGISTRY_ADDRESS]:-}"
	echo "VITE_BENEFICIARY_IDENTITY_ADDRESS=${VARS[BENEFICIARY_IDENTITY_ADDRESS]:-}"
	echo "VITE_BENEFICIARY_REGISTRY_ADDRESS=${VARS[BENEFICIARY_REGISTRY_ADDRESS]:-}"
	echo "VITE_BENEFICIARY_VERIFIER_ADDRESS=${VARS[BENEFICIARY_VERIFIER_ADDRESS]:-}"
	echo "VITE_BENEFICIARY_ESCROW_ADDRESS=${VARS[BENEFICIARY_ESCROW_ADDRESS]:-}"
	echo "VITE_CREATOR_CONTRACT_FACTORY_ADDRESS=${VARS[CREATOR_CONTRACT_FACTORY_ADDRESS]:-}"
	echo "VITE_PROSPECTIVE_CONTENT_ROUND_FACTORY_ADDRESS=${VARS[PROSPECTIVE_CONTENT_ROUND_FACTORY_ADDRESS]:-}"
	echo "VITE_PLATFORM_API_URL=${VARS[PLATFORM_API_URL]:-}"
	echo "VITE_CAUSE_ASSIST_URL=${VARS[VITE_CAUSE_ASSIST_URL]:-}"
	echo "VITE_IMPLICATION_ATTESTER_URL=${VARS[VITE_IMPLICATION_ATTESTER_URL]:-}"
	echo "VITE_ENABLE_CHANNEL_METADATA_LOOKUP=${VARS[VITE_ENABLE_CHANNEL_METADATA_LOOKUP]:-}"
	echo "VITE_DEFAULT_TRUSTED_ATTESTERS=${VARS[VITE_DEFAULT_TRUSTED_ATTESTERS]:-}"
	echo "VITE_DEFAULT_TRUSTED_CONTENT_ATTESTERS=${VARS[VITE_DEFAULT_TRUSTED_CONTENT_ATTESTERS]:-}"
	echo "VITE_DEFAULT_TRUSTED_BEAT_AGENTS=${VARS[VITE_DEFAULT_TRUSTED_BEAT_AGENTS]:-}"
	echo "VITE_DEFAULT_ALIGNMENT_TRUST_ROOT=${VARS[VITE_DEFAULT_ALIGNMENT_TRUST_ROOT]:-}"
	echo "VITE_NONINFLAMMATORY_TOPIC_CID=${VARS[VITE_NONINFLAMMATORY_TOPIC_CID]:-${VARS[ALIGNMENT_TOPIC_STATEMENT_CID]:-}}"
	echo "VITE_DEFAULT_NUDGERS=${VARS[VITE_DEFAULT_NUDGERS]:-}"
	echo "VITE_CSM_MEDIATOR_NUDGER=${VARS[VITE_CSM_MEDIATOR_NUDGER]:-}"
	echo "VITE_COMMONALITY_URL=${VARS[VITE_COMMONALITY_URL]:-}"
	echo "VITE_LAZYGIVING_URL=${VARS[VITE_LAZYGIVING_URL]:-}"
	echo "VITE_ALIGNMENT_URL=${VARS[VITE_ALIGNMENT_URL]:-}"
	echo "VITE_TALLY_URL=${VARS[VITE_TALLY_URL]:-}"
	echo "VITE_CONTENT_FUNDING_URL=${VARS[VITE_CONTENT_FUNDING_URL]:-}"
	echo "VITE_CIVILITY_URL=${VARS[VITE_CIVILITY_URL]:-${VARS[VITE_NONINFLAMMATORY_URL]:-}}"
	echo "VITE_COMMON_SENSE_MAJORITY_URL=${VARS[VITE_COMMON_SENSE_MAJORITY_URL]:-${VARS[VITE_CSM_URL]:-}}"
	echo "VITE_NONINFLAMMATORY_URL=${VARS[VITE_NONINFLAMMATORY_URL]:-${VARS[VITE_CIVILITY_URL]:-}}"
	echo "VITE_CSM_URL=${VARS[VITE_CSM_URL]:-${VARS[VITE_COMMON_SENSE_MAJORITY_URL]:-}}"
	echo "VITE_CONCEPTSPACE_URL=${VARS[VITE_CONCEPTSPACE_URL]:-}"
	echo "VITE_TEST_DATA_REGISTRY_URL=${VARS[VITE_TEST_DATA_REGISTRY_URL]:-}"
} >"$ROOT/ui/.env"

echo "  wrote $ROOT/ui/.env"

# Commonality is a separate Vite app but consumes the same chain-scoped public
# deployment configuration as the domain UIs.
cp "$ROOT/ui/.env" "$ROOT/commonality-ui/.env"
echo "  wrote $ROOT/commonality-ui/.env"

PROFILE_DIR="$ROOT/.generated-env/$NETWORK"
mkdir -p "$PROFILE_DIR"
cp "$ROOT/.env" "$PROFILE_DIR/root.env"
cp "$ROOT/integration-tests/.env.local" "$PROFILE_DIR/integration-tests.env.local"
cp "$ROOT/ui/.env" "$PROFILE_DIR/ui.env"
cp "$ROOT/commonality-ui/.env" "$PROFILE_DIR/commonality-ui.env"
echo "  saved complete profile $PROFILE_DIR"

echo ""
echo "Done! Environment configured for network: $NETWORK"
