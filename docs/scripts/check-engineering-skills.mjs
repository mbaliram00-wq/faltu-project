#!/usr/bin/env node
/**
 * Validate Faltu-owned reusable engineering skills independently of generic
 * third-party learning skills under .agents/skills.
 * Static check only: does not prove OpenCode runtime discovery or skill loading.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const skillsRoot = join(root, '.opencode/skills');
const expected = [
  'faltu-commerce-integrity',
  'faltu-engineering-delivery',
  'faltu-rea-observation',
  'faltu-ux-acceptance',
  'faltu-verification-evidence',
];
const references = [
  'AGENTS.md',
  '.opencode/agent-directory.md',
  '.opencode/agents/faltu-lead.md',
].map((path) => readFileSync(join(root, path), 'utf8'));

let failures = 0;
const fail = (message) => {
  console.error('FAIL ' + message);
  failures += 1;
};

if (!existsSync(skillsRoot)) {
  fail('Missing OpenCode skills directory');
} else {
  const actual = readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const name of actual) {
    if (!expected.includes(name)) fail('Unexpected skill ID: ' + name);
  }
  for (const id of expected) {
    if (!actual.includes(id)) {
      fail('Missing skill directory: ' + id);
      continue;
    }
    if (existsSync(join(root, '.agents/skills', id))) {
      fail('Duplicate compatible skill ID could shadow ' + id);
    }

    const path = join(skillsRoot, id, 'SKILL.md');
    if (!existsSync(path)) {
      fail('Missing skill entry point: ' + id);
      continue;
    }

    const content = readFileSync(path, 'utf8');
    const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    if (!frontmatter) {
      fail(id + ': missing YAML frontmatter');
      continue;
    }
    const name = frontmatter[1].match(/^name:\s*(.+)$/m)?.[1]?.trim();
    const description = frontmatter[1].match(/^description:\s*(.+)$/m)?.[1]?.trim();
    if (name !== id) fail(id + ': name must match directory ID');
    if (!description || description.length < 40 || description.length > 400) {
      fail(id + ': description must clearly state when to load the skill');
    }
    if (!content.includes('# Faltu')) fail(id + ': missing Faltu title');
    if (!content.includes('AGENTS.md')) fail(id + ': missing root instruction authority');
    if (content.length < 600 || content.length > 8000) {
      fail(id + ': expected a focused, on-demand skill (600-8000 chars)');
    }
    for (const [i, ref] of references.entries()) {
      if (!ref.includes(id)) fail(id + ': routing reference ' + (i + 1) + ' is missing');
    }
  }
}

if (failures) {
  console.error('Faltu engineering skill check failed: ' + failures);
  process.exitCode = 1;
} else {
  console.log('PASS: 5 Faltu skills have discoverable frontmatter and synchronized routing');
  console.log('Runtime OpenCode skill load, permissions and tool availability still require explicit probes.');
}
