#!/usr/bin/env node
/**
 * Stage 1 API contract sync check.
 *
 * Verifies:
 * 1. Every OpenAPI path+method is implemented (mount + route markers in source)
 * 2. Every OpenAPI operationId appears in API_CONTRACT_MATRIX.md
 * 3. OpenAPI does not declare unimplemented /v1/ paths
 * 4. API.md endpoint index includes each OpenAPI path (method table rows)
 *
 * Exit 0 on success, 1 on failure. No external deps.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const OPENAPI = join(ROOT, 'docs/openapi.yml');
const OPENAPI_JSON = join(ROOT, 'docs/openapi.json');
const MATRIX = join(ROOT, 'docs/API_CONTRACT_MATRIX.md');
const API_MD = join(ROOT, 'docs/API.md');

const ROUTE_SOURCES = [
  'apps/backend/monolith/src/server.ts',
  'packages/modules/order/src/routes.ts',
  'packages/modules/payment/src/routes.ts',
  'packages/modules/inventory/src/routes.ts',
  'packages/modules/notification/src/routes.ts',
  'packages/modules/dispatch/src/routes.ts',
  'packages/modules/catalog/src/routes.ts',
  'packages/modules/cart/src/routes.ts',
  'packages/modules/cart/src/favorites-routes.ts',
  'packages/modules/config/src/routes.ts',
  'packages/modules/compliance/src/routes.ts',
  'packages/modules/returns/src/routes.ts',
  'packages/modules/support/src/routes.ts',
  'packages/modules/webhooks/src/routes.ts',
  'packages/modules/moderation/src/routes.ts',
  'packages/modules/payout-settlement/src/routes.ts',
  'packages/modules/supplier/src/routes.ts',
  'packages/modules/ads/src/routes.ts',
  // Prototype modules (AI/DR/passkey/…) mount only when ENABLE_PROTOTYPES=true.
  // Not part of Stage 1 OpenAPI contract — do not list here.
];

/** Paths served only from monolith server.ts (not module routers). */
const MONOLITH_DIRECT = new Set([
  'GET /health',
  'GET /openapi.json',
  'GET /openapi.yaml',
  // /images/*: imageRoutes factory is a function call (router var `r`), so its
  // markers are not picked up by the \w+Routes regex — declared here explicitly.
  'GET /images/meta/{productId}',
  'POST /images/upload',
  'GET /images/{id}',
  // ai-routes.ts factories — router vars are function args, so the
  // `\w+Routes.post` marker regex cannot see them; mounted in server.ts.
  'POST /ai/suggest',
  'POST /ai/voice-intent',
  'POST /assistant/plan',
  // spark-routes.ts — same factory shape as ai-routes, mounted `/spark`.
  'POST /spark/ask',
]);

/** Gated by ENABLE_PROTOTYPES or internal — not Stage 1 public contract. */
const NON_CONTRACT_PREFIXES = [
  '/supplier',
  '/kitchen',
  '/pharmacy',
  '/subscriptions',
  '/gourmet',
  '/assistant',
  '/images',
  '/pickpath',
  '/dr',
  '/experiments',
  '/auth/',
  '/auth/dev-login',
  '/metrics',
  '/scim',
  '/cart/reorder-ai',
  // Store-scoped support cases are auth-gated partner/support-console routes,
  // not Stage 1 public buyer contract.
  '/stores/:storeId/support-cases',
];

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

let failures = 0;
let warnings = 0;

function fail(msg) {
  console.error(`  FAIL  ${msg}`);
  failures += 1;
}

function warn(msg) {
  console.warn(`  WARN  ${msg}`);
  warnings += 1;
}

function pass(msg) {
  console.log(`  PASS  ${msg}`);
}

function read(path) {
  if (!existsSync(path)) {
    fail(`Missing file: ${path}`);
    return '';
  }
  return readFileSync(path, 'utf8');
}

/** Minimal OpenAPI path/operation extractor (indentation-based, no YAML lib). */
function parseOpenApi(yaml) {
  const ops = [];
  const lines = yaml.split(/\r?\n/);
  let inPaths = false;
  let currentPath = null;
  let currentMethod = null;
  let pathIndent = 0;

  for (const line of lines) {
    if (/^paths:\s*$/.test(line)) {
      inPaths = true;
      continue;
    }
    if (inPaths && /^[a-zA-Z]/.test(line) && !line.startsWith(' ')) {
      // top-level key after paths (e.g. components:)
      break;
    }
    if (!inPaths) continue;

    const pathMatch = line.match(/^( {2})(\/[^:]+):\s*$/);
    if (pathMatch) {
      currentPath = pathMatch[2];
      currentMethod = null;
      pathIndent = 2;
      continue;
    }

    if (currentPath) {
      const methodMatch = line.match(/^( {4})([a-z]+):\s*$/);
      if (methodMatch && METHODS.includes(methodMatch[2])) {
        currentMethod = methodMatch[2].toUpperCase();
        ops.push({ path: currentPath, method: currentMethod, operationId: null });
        continue;
      }

      if (currentMethod) {
        const opMatch = line.match(/^\s+operationId:\s*(\S+)\s*$/);
        if (opMatch) {
          const last = ops[ops.length - 1];
          if (last && last.method === currentMethod && last.path === currentPath) {
            last.operationId = opMatch[1];
          }
        }
        // leaving method block when indent returns to 4 and new key that isn't a method field
        // handled by next method/path match
      }
    }

    void pathIndent;
  }

  return ops;
}

/** Collect Express route markers from source text. */
function collectRouteMarkers(sourcesText, serverText) {
  // Mount prefixes from app.use('/prefix', ...)
  const mounts = new Map(); // varName or bare path
  const mountPaths = [];

  for (const m of serverText.matchAll(/app\.use\(\s*['"`]([^'"`]+)['"`]\s*,\s*(\w+)/g)) {
    mounts.set(m[2], m[1].replace(/\/$/, '') || '');
    mountPaths.push(m[1]);
  }

  // Direct app.get/post on server
  const fullPaths = new Set();
  for (const m of serverText.matchAll(/app\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)) {
    fullPaths.add(`${m[1].toUpperCase()} ${m[2]}`);
  }

  // Router handlers: orderRoutes.post('/', ...), paymentRoutes.get('/:id', ...)
  for (const m of sourcesText.matchAll(/(\w+Routes)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)) {
    const routerVar = m[1];
    const method = m[2].toUpperCase();
    const sub = m[3];
    const prefix = mounts.get(routerVar) ?? mounts.get(routerVar.replace(/Routes$/, '')) ?? null;

    // Map known export names
    const prefixByExport = {
      orderRoutes: mounts.get('orderRoutes') ?? '/orders',
      paymentRoutes: mounts.get('paymentRoutes') ?? '/payments',
      inventoryRoutes: mounts.get('inventoryRoutes') ?? '/inventory',
      notificationRoutes: mounts.get('notificationRoutes') ?? '/notifications',
      dispatchRoutes: mounts.get('dispatchRoutes') ?? '/dispatch',
      // absolute paths on router mounted at /
      catalogRoutes: '',
      cartRoutes: mounts.get('cartRoutes') ?? '/cart',
      favoritesRoutes: mounts.get('favoritesRoutes') ?? '/favorites',
      configRoutes: mounts.get('configRoutes') ?? '/config',
      complianceRoutes: mounts.get('complianceRoutes') ?? '/compliance',
      returnsRoutes: mounts.get('returnsRoutes') ?? '/returns',
      supportRoutes: mounts.get('supportRoutes') ?? '/support',
      webhooksRoutes: mounts.get('webhooksRoutes') ?? '/webhooks',
      moderationRoutes: mounts.get('moderationRoutes') ?? '/moderation',
      payoutSettlementRoutes: mounts.get('payoutSettlementRoutes') ?? '/payouts',
      supplierRoutes: mounts.get('supplierRoutes') ?? '/supplier',
      adsRoutes: mounts.get('adsRoutes') ?? '/ads',
    };
    const base = prefixByExport[routerVar] ?? prefix ?? '';
    const path = (base + (sub === '/' ? '' : sub)).replace(/\/{2,}/g, '/') || '/';
    // Express :param → OpenAPI {param}
    const openApiPath = path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
    fullPaths.add(`${method} ${openApiPath}`);
    fullPaths.add(`${method} ${path}`); // also keep :param form
  }

  return { fullPaths, mountPaths };
}

function main() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  Faltu API Contract Sync Check');
  console.log('  Stage 1 modular monolith');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');

  const openapiYaml = read(OPENAPI);
  const matrixMd = read(MATRIX);
  const apiMd = read(API_MD);
  const serverText = read(join(ROOT, 'apps/backend/monolith/src/server.ts'));
  const routesText = ROUTE_SOURCES.map((p) => read(join(ROOT, p))).join('\n');

  if (!openapiYaml || !serverText) {
    console.error('Critical files missing; aborting.');
    process.exit(1);
  }

  const ops = parseOpenApi(openapiYaml);
  console.log(`▸ OpenAPI operations: ${ops.length}`);
  if (ops.length === 0) {
    fail('No operations parsed from openapi.yml');
  }

  // 0. openapi.json present and path/method/operationId-aligned with YAML
  console.log('');
  console.log('▸ Checking docs/openapi.json sync...');
  if (!existsSync(OPENAPI_JSON)) {
    fail('docs/openapi.json missing — run pnpm openapi:json');
  } else {
    try {
      const json = JSON.parse(readFileSync(OPENAPI_JSON, 'utf8'));
      if (!json.paths || typeof json.paths !== 'object' || Array.isArray(json.paths)) {
        fail('openapi.json must contain a paths object — run pnpm openapi:json');
      } else {
        const jsonPaths = new Set(Object.keys(json.paths));
        const yamlPaths = new Set(ops.map((o) => o.path));
        const missingInJson = [...yamlPaths].filter((p) => !jsonPaths.has(p));
        const extraInJson = [...jsonPaths].filter((p) => !yamlPaths.has(p));
        if (missingInJson.length === 0 && extraInJson.length === 0) {
          pass(`openapi.json paths match YAML (${jsonPaths.size} paths)`);
        } else {
          for (const p of missingInJson) fail(`openapi.json missing path ${p} — run pnpm openapi:json`);
          for (const p of extraInJson) fail(`openapi.json extra path ${p} — run pnpm openapi:json`);
        }

        // A path can exist in both artifacts while a method or operationId is stale.
        // Compare every HTTP operation, not just the containing path.
        const yamlOperations = new Map(ops.map((op) => [`${op.method} ${op.path}`, op]));
        const jsonOperations = new Map();
        for (const [path, pathItem] of Object.entries(json.paths)) {
          if (!pathItem || typeof pathItem !== 'object' || Array.isArray(pathItem)) continue;
          for (const [method, operation] of Object.entries(pathItem)) {
            const normalizedMethod = method.toLowerCase();
            if (!METHODS.includes(normalizedMethod)) continue;
            const operationId =
              operation && typeof operation === 'object' && typeof operation.operationId === 'string'
                ? operation.operationId
                : null;
            jsonOperations.set(`${normalizedMethod.toUpperCase()} ${path}`, { operationId });
          }
        }

        const missingOperations = [...yamlOperations.keys()].filter((key) => !jsonOperations.has(key));
        const extraOperations = [...jsonOperations.keys()].filter((key) => !yamlOperations.has(key));
        for (const key of missingOperations) {
          fail(`openapi.json missing operation ${key} — run pnpm openapi:json`);
        }
        for (const key of extraOperations) {
          fail(`openapi.json has extra operation ${key} — run pnpm openapi:json`);
        }

        let operationIdMismatches = 0;
        for (const [key, yamlOperation] of yamlOperations) {
          const jsonOperation = jsonOperations.get(key);
          if (!jsonOperation) continue;
          if ((yamlOperation.operationId ?? null) !== jsonOperation.operationId) {
            fail(
              `openapi.json operationId mismatch for ${key}: YAML=${yamlOperation.operationId ?? '(missing)'}, JSON=${jsonOperation.operationId ?? '(missing)'} — run pnpm openapi:json`,
            );
            operationIdMismatches += 1;
          }
        }
        if (missingOperations.length === 0 && extraOperations.length === 0 && operationIdMismatches === 0) {
          pass(`openapi.json operations and operationIds match YAML (${jsonOperations.size} operations)`);
        }
      }
    } catch (e) {
      fail(`openapi.json invalid JSON: ${e}`);
    }
  }

  // 1. No /v1 prefix in OpenAPI
  console.log('');
  console.log('▸ Checking OpenAPI does not declare /v1 paths...');
  const v1 = ops.filter((o) => o.path.startsWith('/v1/') || o.path === '/v1');
  if (v1.length === 0) {
    pass('No /v1 paths in OpenAPI');
  } else {
    for (const o of v1) fail(`OpenAPI has unimplemented prefix: ${o.method} ${o.path}`);
  }

  // 2. OpenAPI vs source
  console.log('');
  console.log('▸ Checking OpenAPI paths exist in Express sources...');
  const { fullPaths } = collectRouteMarkers(routesText, serverText);

  for (const op of ops) {
    const keyBrace = `${op.method} ${op.path}`;
    const keyColon = `${op.method} ${op.path.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ':$1')}`;
    if (fullPaths.has(keyBrace) || fullPaths.has(keyColon) || MONOLITH_DIRECT.has(keyBrace)) {
      pass(`${keyBrace}${op.operationId ? ` (${op.operationId})` : ''}`);
    } else {
      fail(`OpenAPI ${keyBrace} not found in route sources`);
    }
    if (!op.operationId) {
      warn(`${keyBrace} missing operationId`);
    }
  }

  // 3. operationId in matrix
  console.log('');
  console.log('▸ Checking operationIds appear in API_CONTRACT_MATRIX.md...');
  for (const op of ops) {
    if (!op.operationId) continue;
    if (matrixMd.includes(op.operationId) || matrixMd.includes(`\`${op.operationId}\``)) {
      pass(`matrix references ${op.operationId}`);
    } else {
      // matrix uses route IDs; also accept if path appears
      const pathInMatrix = matrixMd.includes(`\`${op.path}\``) || matrixMd.includes(op.path.replace(/\{/g, ':').replace(/\}/g, ''));
      if (pathInMatrix) {
        pass(`matrix lists path for ${op.operationId}`);
      } else {
        fail(`operationId ${op.operationId} not referenced in API_CONTRACT_MATRIX.md`);
      }
    }
  }

  // 4. API.md endpoint index should mention each path
  console.log('');
  console.log('▸ Checking API.md documents each OpenAPI path...');
  for (const op of ops) {
    const expressStyle = op.path.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ':$1');
    if (apiMd.includes(op.path) || apiMd.includes(expressStyle) || apiMd.includes(`\`${expressStyle}\``)) {
      pass(`API.md covers ${op.method} ${expressStyle}`);
    } else {
      fail(`API.md does not mention path ${op.path}`);
    }
  }

  // 5. Source routes not in OpenAPI (warn — may be intentional internal)
  console.log('');
  console.log('▸ Checking for source routes missing from OpenAPI...');
  const openApiKeys = new Set(
    ops.flatMap((o) => {
      const colon = o.path.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ':$1');
      return [`${o.method} ${o.path}`, `${o.method} ${colon}`];
    }),
  );

  // Rebuild implemented keys from markers more carefully
  const implemented = [...fullPaths].filter((k) => !k.includes('undefined'));
  for (const key of implemented) {
    // only check OpenAPI-style keys we care about (with braces or known paths)
    if (openApiKeys.has(key)) continue;
    // skip :param form if brace form exists
    const braceForm = key.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
    if (openApiKeys.has(braceForm)) continue;
    // skip duplicate colon/brace
    if (key.includes('{')) continue;
    const pathPart = key.replace(/^[A-Z]+\s+/, '');
    if (NON_CONTRACT_PREFIXES.some((p) => pathPart === p || pathPart.startsWith(p))) continue;
    // order substitute-candidates is ops helper; spine uses POST substitute
    if (pathPart.includes('substitute-candidates')) continue;
    warn(`Source route ${key} not in OpenAPI (add if public)`);
  }

  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  Results:  FAIL=${failures}  WARN=${warnings}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  if (failures > 0) {
    console.error('');
    console.error(` ✗ ${failures} failure(s) — fix API.md / openapi.yml / routes before merge.`);
    process.exit(1);
  }
  console.log('');
  console.log(' ✓ API contract sync check passed.');
  process.exit(0);
}

main();
