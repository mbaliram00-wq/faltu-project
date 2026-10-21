#!/usr/bin/env node
/**
 * Hook-order check (React Native screens).
 *
 * A component that returns early (boot gate, "not signed in") and then calls a
 * hook below that return renders a different number of hooks on the next
 * render — React throws "Rendered more hooks than during the previous render"
 * and the app dies on device. `tsc` and the unit tests cannot see it: it only
 * fails on the second render, on a release build.
 *
 * Rule enforced here: inside a component, no hook call may appear after that
 * component's first early return (an early return = an `if` in the component
 * body whose block returns).
 *
 * Exit 0 when clean, 1 on violations. No external deps.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

/** Roots that hold React Native screens (a hook below a return kills them). */
const SCAN_ROOTS = ['apps'];

const HOOK_RE = /=\s*use(State|Ref|Effect|Memo|Callback|Context|Reducer|ImperativeHandle|LayoutEffect|Transition)\s*\(/;
/** `function Foo(`, `const Foo = (…) =>`, `const Foo = (…) {`. */
const COMPONENT_RE = /^\s*(export\s+)?(default\s+)?function\s+[A-Z]\w*\s*\(|(?:^|\s)const\s+[A-Z]\w*\s*=\s*(\([^)]*\)|[A-Z]\w*)\s*(=>|:)/;

/** Brace delta of a line, ignoring braces inside strings and line comments. */
function braceDelta(line) {
  let depth = 0;
  let inStr = null;
  let inComment = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const next = line[i + 1];
    if (inComment) {
      if (c === '\n') inComment = false;
      continue;
    }
    if (inStr) {
      if (c === '\\') i++;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '/' && next === '/') {
      inComment = true;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      inStr = c;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
  }
  return depth;
}

function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'build' || entry.startsWith('.')) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) collectFiles(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

function checkFile(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const violations = [];
  let depth = 0;
  let bodyDepth = null;
  let component = '(file)';
  let earlyReturnLine = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineDepth = depth;

    if (COMPONENT_RE.test(line)) {
      const name = line.match(/(?:function|const)\s+([A-Z]\w*)/);
      component = name ? name[1] : '(component)';
      bodyDepth = null;
      earlyReturnLine = null;
    }

    if (bodyDepth !== null && earlyReturnLine === null) {
      // A component-level early return: an `if` directly in the component body
      // whose block returns.
      if (/^\s*if\s*\(.*\)\s*\{\s*$/.test(line) && lineDepth === bodyDepth) {
        for (let j = i + 1; j < lines.length; j++) {
          const inner = lines[j];
          if (/^\s*return\b/.test(inner)) {
            earlyReturnLine = i + 1;
            break;
          }
          if (braceDelta(inner) < 0) break; // the if block ended without a return
        }
      }
    }

    if (earlyReturnLine !== null && HOOK_RE.test(line) && lineDepth >= bodyDepth) {
      violations.push({ line: i + 1, text: line.trim().slice(0, 90), component });
    }

    if (bodyDepth === null && COMPONENT_RE.test(line)) {
      // The component body is one level deeper than the surrounding code. The
      // declaration's own braces (parameter objects, type literals) must not
      // count, so the depth is pinned to bodyDepth here.
      bodyDepth = depth + 1;
      depth = bodyDepth;
      continue;
    }
    depth += braceDelta(line);
  }
  return { earlyReturnLine: earlyReturnLine === null ? null : earlyReturnLine + 1, violations };
}

let failures = 0;
let files = 0;
for (const root of SCAN_ROOTS) {
  const base = join(ROOT, root);
  let list = [];
  try {
    list = collectFiles(base);
  } catch {
    continue;
  }
  for (const file of list) {
    const { earlyReturnLine, violations } = checkFile(file);
    if (!violations.length) continue;
    failures += violations.length;
    files += 1;
    console.error(`  FAIL  ${file.replace(`${ROOT}/`, '')}`);
    console.error(`        first early return at line ${earlyReturnLine}; hooks below it:`);
    for (const v of violations) console.error(`        ${v.line}: ${v.text}   [${v.component}]`);
  }
}

if (failures > 0) {
  console.error('');
  console.error(` ✗ ${failures} hook-order violation(s) in ${files} file(s) — move every hook above the component's early returns.`);
  process.exit(1);
}
console.log('  PASS  hook order — no hook below an early return');
process.exit(0);
