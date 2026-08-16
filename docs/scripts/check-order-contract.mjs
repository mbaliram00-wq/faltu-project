#!/usr/bin/env node
/**
 * Order state-machine contract sync check.
 *
 * CONTEXT.md claims its "Allowed Transitions" adjacency list mirrors
 * packages/modules/order/src/state-machine.ts 1:1 (ADR-010, three-dialect rule).
 * This verifies that claim so doc drift can't silently desync the canonical
 * machine from the glossary.
 *
 * Exit 0 on sync, 1 with a diff on drift. No external deps.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const MACHINE = join(ROOT, 'packages/modules/order/src/state-machine.ts');
const CONTEXT = join(ROOT, 'docs/CONTEXT.md');

function parseMachine(src) {
  const map = {};
  const re = /^  (\w+): \[([^\]]*)\],$/gm;
  let m;
  while ((m = re.exec(src))) {
    map[m[1]] = m[2]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean)
      .sort();
  }
  return map;
}

function parseContext(src) {
  const map = {};
  const start = src.indexOf('### Allowed Transitions (canonical)');
  if (start === -1) {
    console.error('check-order-contract: "Allowed Transitions (canonical)" section not found in CONTEXT.md');
    process.exit(1);
  }
  const fence = src.indexOf('```', start);
  if (fence === -1) {
    console.error('check-order-contract: no fenced block after Allowed Transitions');
    process.exit(1);
  }
  const end = src.indexOf('```', fence + 3);
  const block = src.slice(fence + 3, end);
  for (const line of block.split('\n')) {
    const m = line.match(/^\s*(\w+)\s+→\s+(.+)$/);
    if (!m) continue;
    const targets = m[2]
      .split('|')
      .map((s) => s.trim().replace(/\s*\(terminal\)$/, ''))
      .filter(Boolean)
      .sort();
    map[m[1]] = targets;
  }
  return map;
}

const machine = parseMachine(readFileSync(MACHINE, 'utf8'));
const context = parseContext(readFileSync(CONTEXT, 'utf8'));

const diffs = [];
const keys = new Set([...Object.keys(machine), ...Object.keys(context)]);
for (const k of [...keys].sort()) {
  const a = machine[k] ?? null;
  const b = context[k] ?? null;
  if (a === null || b === null) {
    diffs.push(`${k}: ${a === null ? 'missing in state-machine.ts' : 'missing in CONTEXT.md'}`);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) {
    diffs.push(`${k}: machine=[${a}] vs CONTEXT=[${b}]`);
  }
}

if (diffs.length) {
  console.error('Order state machine drifted from CONTEXT.md allowed transitions:');
  for (const d of diffs) console.error('  - ' + d);
  console.error('Fix state-machine.ts or CONTEXT.md so they mirror again.');
  process.exit(1);
}
console.log(`order state machine in sync with CONTEXT.md (${Object.keys(machine).length} states)`);