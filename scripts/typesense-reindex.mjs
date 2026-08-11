#!/usr/bin/env node
/**
 * Index Prisma products into Typesense (optional Stage 2 search).
 *
 *   docker compose --profile search up -d typesense
 *   TYPESENSE_URL=http://localhost:8108 TYPESENSE_API_KEY=xyz pnpm typesense:reindex
 *
 * Requires DATABASE_URL for product read.
 */
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

if (!process.env.TYPESENSE_URL) {
  process.env.TYPESENSE_URL = 'http://localhost:8108';
}
if (!process.env.TYPESENSE_API_KEY) {
  process.env.TYPESENSE_API_KEY = 'xyz';
}
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL =
    'postgresql://werone:werpassword@localhost:5434/weronedb?schema=public';
}

async function main() {
  // Load built catalog + db packages
  const catalogPath = join(ROOT, 'packages/modules/catalog/dist/index.js');
  const { reindexProductsToTypesense, getTypesenseConfig } = await import(
    pathToFileURL(catalogPath).href
  );

  const cfg = getTypesenseConfig();
  if (!cfg) {
    console.error('TYPESENSE_URL not set');
    process.exit(1);
  }
  console.log('Typesense', cfg.url);

  // health
  const health = await fetch(`${cfg.url}/health`).catch((e) => {
    throw new Error(`Typesense unreachable: ${e.message}`);
  });
  if (!health.ok) throw new Error(`Typesense health ${health.status}`);
  console.log('✓ typesense health');

  const result = await reindexProductsToTypesense(undefined, {
    skipEmbeddings: process.argv.includes('--no-embeddings'),
  });
  if (result.skipped) {
    console.error('reindex skipped (no TYPESENSE_URL)');
    process.exit(1);
  }
  console.log('✓ indexed', result.indexed, 'products');
  if (process.argv.includes('--no-embeddings')) {
    console.log('  (embeddings skipped via --no-embeddings)');
  } else if (!process.env.OLLAMA_URL || process.env.LLM_ENABLED !== '1') {
    console.log('  (embeddings skipped — set OLLAMA_URL + LLM_ENABLED=1 to index vectors)');
  }
  console.log('\nTypesense reindex OK');
}

main().catch((err) => {
  console.error('\nTypesense reindex FAILED:', err.message);
  console.error('Start: docker compose --profile search up -d typesense');
  console.error('Build: pnpm --filter @faltu/modules/catalog build');
  process.exit(1);
});
