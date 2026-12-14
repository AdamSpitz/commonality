#!/usr/bin/env node
/**
 * Smoke check for render.yaml — validates that the Render blueprint
 * configuration is consistent with the codebase it deploys.
 *
 * Catches:
 * - YAML syntax errors
 * - Missing rootDir or Dockerfile references
 * - Indexer env vars declared in render.yaml but not read by start.sh or the raw-log engine (and vice versa)
 * - INDEXER_PROTOTYPE_SCHEMA renamed without INDEXER_ALLOW_SCHEMA_BUMP (that wipes the event cache)
 * - Cross-service URL mismatches (hardcoded URLs that don't match service names)
 *
 * Run: node scripts/smoke-check-render.mjs
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

// ---------------------------------------------------------------------------
// Minimal YAML parser (avoids external dependency for this simple use case)
// ---------------------------------------------------------------------------

function parseRenderYaml(filePath) {
  return parseRenderYamlContent(readFileSync(filePath, 'utf-8'));
}

function parseRenderYamlContent(content) {
  const result = { databases: [], services: [] };

  let currentSection = null;
  let currentItem = null;
  let currentEnvVar = null;
  let inFromDatabase = false;

  for (const rawLine of content.split('\n')) {
    // Skip blank lines and comment-only lines
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Strip inline comments (but not inside quoted values)
    const line = trimmed.replace(/\s+#.*$/, '');
    const indent = rawLine.search(/\S/);

    // Top-level sections (indent 0)
    if (indent === 0) {
      if (line.startsWith('databases:')) { currentSection = 'databases'; continue; }
      if (line.startsWith('services:')) { currentSection = 'services'; continue; }
      continue;
    }

    // --- Databases ---
    if (currentSection === 'databases') {
      if (line.startsWith('- ')) {
        currentItem = {};
        result.databases.push(currentItem);
        const rest = line.slice(2).trim();
        const colonIdx = rest.indexOf(':');
        if (colonIdx > -1) currentItem[rest.slice(0, colonIdx).trim()] = rest.slice(colonIdx + 1).trim();
        inFromDatabase = false;
        continue;
      }
      if (currentItem && indent >= 4) {
        const colonIdx = line.indexOf(':');
        if (colonIdx > -1) {
          const key = line.slice(0, colonIdx).trim();
          const val = line.slice(colonIdx + 1).trim();
          currentItem[key] = val;
        }
        continue;
      }
    }

    // --- Services ---
    if (currentSection === 'services') {
      // New service item (indent 2, starts with "- ")
      if (indent === 2 && line.startsWith('- ')) {
        currentItem = { envVars: [] };
        result.services.push(currentItem);
        currentEnvVar = null;
        inFromDatabase = false;
        const rest = line.slice(2).trim();
        const colonIdx = rest.indexOf(':');
        if (colonIdx > -1) currentItem[rest.slice(0, colonIdx).trim()] = rest.slice(colonIdx + 1).trim();
        continue;
      }

      if (currentItem && indent >= 4) {
        // envVar entry (indent 6, starts with "- key:")
        if (indent === 6 && line.startsWith('- key:')) {
          currentEnvVar = { key: line.split(':')[1].trim(), sync: false, value: null, fromDatabase: null };
          currentItem.envVars.push(currentEnvVar);
          inFromDatabase = false;
          continue;
        }

        // fromDatabase block
        if (line.startsWith('fromDatabase:')) {
          inFromDatabase = true;
          if (currentEnvVar) currentEnvVar.fromDatabase = {};
          continue;
        }
        if (inFromDatabase && currentEnvVar && currentEnvVar.fromDatabase) {
          const colonIdx = line.indexOf(':');
          if (colonIdx > -1) {
            const key = line.slice(0, colonIdx).trim();
            const val = line.slice(colonIdx + 1).trim().replace(/^'|'$/g, '');
            currentEnvVar.fromDatabase[key] = val;
          }
          continue;
        }

        // envVar properties (indent 8)
        if (indent === 8 && currentEnvVar) {
          const colonIdx = line.indexOf(':');
          if (colonIdx > -1) {
            const key = line.slice(0, colonIdx).trim();
            const val = line.slice(colonIdx + 1).trim().replace(/^'|'$/g, '');
            if (key === 'sync') currentEnvVar.sync = val === 'false' ? false : val === 'true' ? true : val;
            else if (key === 'value') currentEnvVar.value = val;
          }
          continue;
        }

        // Other service properties (indent 4)
        if (indent === 4 && !line.startsWith('- ')) {
          inFromDatabase = false;
          const colonIdx = line.indexOf(':');
          if (colonIdx > -1) {
            const key = line.slice(0, colonIdx).trim();
            const val = line.slice(colonIdx + 1).trim();
            // Skip 'envVars:' — it's just a YAML list marker, the array was initialized on service creation
            if (key !== 'envVars') {
              currentItem[key] = val;
            }
          }
          continue;
        }
      }
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const errors = [];
const warnings = [];

function error(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }
function ok(msg) { process.stdout.write(`  ✓ ${msg}\n`); }

// 1. Parse render.yaml
process.stdout.write('\n1. Parsing render.yaml...\n');
const renderPath = join(rootDir, 'render.yaml');
if (!existsSync(renderPath)) {
  error('render.yaml not found at project root');
  process.exit(1);
}

let render;
try {
  render = parseRenderYaml(renderPath);
  ok('render.yaml parsed successfully');
} catch (e) {
  error(`Failed to parse render.yaml: ${e.message}`);
  process.exit(1);
}

// 2. Validate databases
process.stdout.write('\n2. Validating databases...\n');
if (render.databases.length === 0) {
  error('No databases defined in render.yaml');
} else {
  for (const db of render.databases) {
    ok(`Database: ${db.name} (${db.plan})`);
  }
}

// 3. Validate services — paths exist
process.stdout.write('\n3. Validating service paths...\n');
for (const svc of render.services) {
  const svcRoot = svc.rootDir === '.' ? rootDir : join(rootDir, svc.rootDir || '');
  if (!existsSync(svcRoot)) {
    error(`Service "${svc.name}": rootDir "${svc.rootDir}" does not exist`);
  } else {
    ok(`Service "${svc.name}": rootDir "${svc.rootDir}" exists`);
  }

  const dockerfilePath = join(svcRoot, svc.dockerfilePath || 'Dockerfile');
  if (!existsSync(dockerfilePath)) {
    error(`Service "${svc.name}": Dockerfile not found at ${dockerfilePath}`);
  } else {
    ok(`Service "${svc.name}": Dockerfile exists`);
  }
}

// 4. Cross-service URL consistency
process.stdout.write('\n4. Checking cross-service URL consistency...\n');
const serviceNames = render.services.map(s => s.name);
for (const svc of render.services) {
  for (const envVar of svc.envVars) {
    if (envVar.value && typeof envVar.value === 'string' && envVar.value.includes('.onrender.com')) {
      const match = envVar.value.match(/https:\/\/([a-z0-9-]+)\.onrender\.com/);
      if (match) {
        const referencedService = match[1];
        if (!serviceNames.includes(referencedService)) {
          error(`Service "${svc.name}": envVar "${envVar.key}" references "${referencedService}.onrender.com" but no service named "${referencedService}" exists`);
        } else {
          ok(`Service "${svc.name}": "${envVar.key}" → ${envVar.value} (service exists)`);
        }
      }
    }
  }
}

// 5. Indexer env var consistency with start.sh and the raw-log engine
process.stdout.write('\n5. Checking indexer env var consistency...\n');
const indexerService = render.services.find(s => s.name === 'commonality-indexer');
if (!indexerService) {
  error('No "commonality-indexer" service found in render.yaml');
} else {
  // The process Render runs: start.sh, then scripts/raw-log-prototype.ts and what it imports.
  const indexerDir = join(rootDir, 'indexer');
  const listTs = (dir) => readdirSync(join(indexerDir, dir))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => join(dir, name));
  const indexerSources = [
    'start.sh',
    'scripts/raw-log-prototype.ts',
    ...listTs('src/prototype'),
    ...listTs('src/rpc'),
    'src/indexing/ponderEnv.ts',
    // Contract specs name their address/start-block vars as strings; ponderEnv reads them.
    'src/indexing/conceptspaceContracts.ts',
    'src/indexing/fundingContracts.ts',
  ];
  const missingSources = indexerSources.filter((p) => !existsSync(join(indexerDir, p)));
  if (missingSources.length > 0) {
    error(`Indexer sources not found: ${missingSources.join(', ')}`);
  } else {
    const read = (p) => readFileSync(join(indexerDir, p), 'utf-8');
    const shell = read('start.sh');
    const tsContent = indexerSources.filter((p) => p.endsWith('.ts')).map(read).join('\n');

    // Extract env var keys from render.yaml for the indexer service
    const renderEnvKeys = new Set(
      indexerService.envVars
        .map(e => e.key) // Include fromDatabase keys too (DATABASE_URL is declared via fromDatabase)
    );

    // Extract process.env.* references from the indexer deployment env loader.
    const codeEnvKeys = new Set();
    const collect = (regex, text) => { for (const m of text.matchAll(regex)) codeEnvKeys.add(m[1]); };
    collect(/(?:process\.env|(?<![\w.])env)\.([A-Z_][A-Z0-9_]*)/g, tsContent); // process.env.X, env.X
    // Contract-spec names: optional on Render, which passes addresses and start
    // blocks in INDEXER_DEPLOYMENT_MANIFEST. Counted as read, never as required.
    const specKeys = new Set([...tsContent.matchAll(/"([A-Z][A-Z0-9_]*_(?:ADDRESS|START_BLOCK))"/g)].map((m) => m[1]));
    for (const key of specKeys) codeEnvKeys.add(key);
    collect(/\$\{([A-Z_][A-Z0-9_]*)/g, shell);                                   // ${X} in start.sh
    // raw-log-prototype.ts reads PONDER_RPC_URL_${chainId}.
    for (const key of renderEnvKeys) if (/^PONDER_RPC_URL_\d+$/.test(key)) codeEnvKeys.add(key);
    // start.sh sets these itself before starting the engine.
    const setByStartSh = new Set([...shell.matchAll(/export ([A-Z_][A-Z0-9_]*)=/g)].map((m) => m[1]));

    // Known optional/dev-only env vars that don't need to be in render.yaml
    const optionalEnvKeys = new Set([
      'PONDER_RPC_URL_31337',     // Local hardhat chain (not used in production)
      'PORT',                      // Provided by Render
      'INDEXER_ENGINE',            // Only checked to refuse the removed Ponder engine
      'INDEXER_FINALITY',          // Defaults to "finalized" on hosted chains
      'INDEXER_IDLE_HEAD_CACHE',
      'INDEXER_IDLE_HEAD_INTERVAL_MS',
      'INDEXER_IDLE_HEAD_WAKE_MS',
      'INDEXER_HOURLY_CU', 'INDEXER_HOURLY_REQUESTS',     // Spend-guard ceilings have defaults
      'INDEXER_DAILY_CU', 'INDEXER_DAILY_REQUESTS',
      'INDEXER_CATCHUP_CU', 'INDEXER_CATCHUP_REQUESTS',
      'PONDER_EPHEMERAL',          // Docker-based test runs
      'INDEXER_CONTRACTS',         // Optional; default shared feed is "all"
      'LAZYGIVING_START_BLOCK',    // Optional override, defaults to START_BLOCK
      'DELEGATION_START_BLOCK',    // Optional override, defaults to START_BLOCK
      'FUNDING_PORTAL_START_BLOCK', // Optional override, defaults to START_BLOCK
      'CONTENT_FUNDING_START_BLOCK', // Optional override, defaults to START_BLOCK
      'DATABASE_PRIVATE_URL',      // Alternative to DATABASE_URL (Render uses DATABASE_URL via fromDatabase)
      'INDEXER_RPC_BUDGET_FLAG_PATH',
      'INDEXER_RPC_BUDGET_BACKOFF_PATH',
      // Per-contract start blocks: Render gets them via INDEXER_DEPLOYMENT_MANIFEST.
      'BELIEFS_START_BLOCK',
      'IMPLICATIONS_START_BLOCK',
      'TRUST_REGISTRY_START_BLOCK',
      'ACCOUNT_ASSERTIONS_START_BLOCK',
      'SUGGESTED_NAMES_START_BLOCK',
      'ALIGNMENT_ATTESTATIONS_START_BLOCK',
      'NOTE_INTENT_START_BLOCK',
      'DELEGATABLE_NOTES_START_BLOCK',
      'RECURRING_PLEDGES_START_BLOCK',
      'MUTABLE_REF_UPDATER_START_BLOCK',
      'NUDGE_PUBLICATIONS_START_BLOCK',
      'STATEMENT_IMAGES_START_BLOCK',
      'ASSURANCE_CONTRACT_FACTORY_START_BLOCK',
      'PROJECT_FACTORY_START_BLOCK',
      'ERC1155_FACTORY_START_BLOCK',
      'CONTENT_REGISTRY_START_BLOCK',
      'BENEFICIARY_REGISTRY_START_BLOCK',
      'BENEFICIARY_ESCROW_START_BLOCK',
      'CREATOR_CONTRACT_FACTORY_START_BLOCK',
      'CREATOR_ASSURANCE_VETO_START_BLOCK',
      'PROSPECTIVE_CONTENT_ROUND_FACTORY_START_BLOCK',
    ]);

    // Keys in code but not in render.yaml (missing = will be undefined in production)
    const missingInRender = [...codeEnvKeys].filter(k => !renderEnvKeys.has(k) && !optionalEnvKeys.has(k) && !setByStartSh.has(k) && !specKeys.has(k));
    // Keys in render.yaml but not in code (dead config)
    const missingInCode = [...renderEnvKeys].filter(k => !codeEnvKeys.has(k));

    if (missingInRender.length > 0) {
      error(`Indexer: env vars read by the indexer but NOT declared in render.yaml: ${missingInRender.join(', ')}`);
    } else {
      ok('All env vars the indexer reads are declared in render.yaml');
    }

    if (missingInCode.length > 0) {
      // Read by npm/Node or Docker, not by our source.
      const runtimeOnlyKeys = new Set(['NODE_ENV']);
      const actualMissingInCode = missingInCode.filter(k => !runtimeOnlyKeys.has(k));
      if (actualMissingInCode.length > 0) {
        warn(`Indexer: env vars declared in render.yaml but NOT read by the indexer: ${actualMissingInCode.join(', ')}`);
      } else {
        ok('All env vars declared in render.yaml are read by the indexer (runtime-only vars excluded)');
      }
    } else {
      ok('All env vars declared in render.yaml are read by the indexer');
    }
  }
}

function effectiveIndexerSchema(blueprint) {
  const service = blueprint.services.find(s => s.name === 'commonality-indexer');
  if (!service) throw new Error('Missing commonality-indexer service');
  const entries = service.envVars.filter(({ key }) => key === 'INDEXER_PROTOTYPE_SCHEMA');
  if (entries.length === 0) return 'raw_log';
  if (entries.length !== 1 || entries[0].value === null) {
    throw new Error('Expected one explicit INDEXER_PROTOTYPE_SCHEMA value');
  }
  const schema = entries[0].value.replace(/^"|"$/g, '') || 'raw_log';
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) {
    throw new Error(`Invalid INDEXER_PROTOTYPE_SCHEMA: ${schema}`);
  }
  return schema;
}

process.stdout.write('\n6. Checking indexer INDEXER_PROTOTYPE_SCHEMA was not bumped as a wipe...\n');
const schemaBaseRef = process.env.INDEXER_SCHEMA_BASE_REF || 'dev';
try {
  const baselineBlueprint = execFileSync('git', ['show', `${schemaBaseRef}:render.yaml`], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  const committedSchema = effectiveIndexerSchema(parseRenderYamlContent(baselineBlueprint));
  const workingSchema = effectiveIndexerSchema(render);
  const templateSchema = effectiveIndexerSchema(parseRenderYaml(join(rootDir, 'render.yaml.template')));
  if (workingSchema !== templateSchema) {
    error(`Indexer schema differs between render.yaml (${workingSchema}) and render.yaml.template (${templateSchema}). Regenerate render.yaml.`);
  }
  if (committedSchema !== workingSchema) {
    if (process.env.INDEXER_ALLOW_SCHEMA_BUMP === '1') {
      ok(`INDEXER_PROTOTYPE_SCHEMA ${committedSchema} → ${workingSchema} allowed by INDEXER_ALLOW_SCHEMA_BUMP=1`);
    } else {
      error(
        `INDEXER_PROTOTYPE_SCHEMA changed ${committedSchema} → ${workingSchema}. ` +
          'That abandons the event cache and forces a full RPC replay. ' +
          'Rerun with INDEXER_ALLOW_SCHEMA_BUMP=1 only if that is intended.',
      );
    }
  } else {
    ok(`INDEXER_PROTOTYPE_SCHEMA stable (${workingSchema || 'unset'})`);
  }
} catch (e) {
  error(`Could not check INDEXER_PROTOTYPE_SCHEMA against ${schemaBaseRef} (${e.message})`);
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

process.stdout.write('\n');
if (errors.length > 0) {
  process.stdout.write(`\n❌ ${errors.length} error(s):\n`);
  for (const e of errors) {
    process.stdout.write(`  - ${e}\n`);
  }
}
if (warnings.length > 0) {
  process.stdout.write(`\n⚠️  ${warnings.length} warning(s):\n`);
  for (const w of warnings) {
    process.stdout.write(`  - ${w}\n`);
  }
}
if (errors.length === 0 && warnings.length === 0) {
  process.stdout.write('✅ All smoke checks passed.\n');
} else if (errors.length === 0) {
  process.stdout.write('\n✅ No errors (warnings above are informational).\n');
}

process.exit(errors.length > 0 ? 1 : 0);
