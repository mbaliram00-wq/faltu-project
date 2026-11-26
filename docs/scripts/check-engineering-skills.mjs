#!/usr/bin/env node
/**
 * Static validation of Faltu-owned, task-loaded engineering skills.
 * Does not prove OpenCode runtime loading or permission behavior.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const EXPECTED_SKILL_IDS = Object.freeze([
  'faltu-commerce-integrity',
  'faltu-engineering-delivery',
  'faltu-rea-observation',
  'faltu-ux-acceptance',
  'faltu-verification-evidence',
]);
const ROUTING_DOCS = Object.freeze([
  'AGENTS.md',
  '.opencode/agent-directory.md',
  '.opencode/agents/faltu-lead.md',
  'docs/standards/AI_AGENT_OPERATIONS.md',
  'docs/standards/OPENCODE_AGENT_TEAM.md',
]);
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateSkillContent(id, source) {
  const errors = [];
  if (!ID_PATTERN.test(id) || id.length > 64) errors.push('invalid portable skill ID: ' + id);

  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!match) return [...errors, id + ': missing YAML frontmatter'];

  // Validate our plain, single-line metadata convention without claiming to
  // parse arbitrary YAML or prove runtime skill discovery.
  const names = [...match[1].matchAll(/^name:[ \t]*(.*)$/gm)];
  const descriptions = [...match[1].matchAll(/^description:[ \t]*(.*)$/gm)];
  const name = names[0]?.[1]?.trim();
  const description = descriptions[0]?.[1]?.trim();
  if (names.length !== 1) errors.push(id + ': expected exactly one name');
  if (name !== id) errors.push(id + ': name must match folder and skill ID');
  if (descriptions.length !== 1) errors.push(id + ': expected exactly one description');
  if (!description || description.length < 40 || description.length > 400) {
    errors.push(id + ': description must be 40-400 chars, single-line and task-specific');
  }
  const body = source.slice(match[0].length).trimStart();
  if (!/^# Faltu(?:[ \t]+[^\r\n]+)?$/.test(body.split(/\r?\n/, 1)[0])) {
    errors.push(id + ': missing Faltu title');
  }
  if (!body.includes('AGENTS.md')) errors.push(id + ': missing root instruction authority');
  if (source.length < 600 || source.length > 8000) {
    errors.push(id + ': expected a focused on-demand skill (600-8000 chars)');
  }
  return errors;
}

export function validateEngineeringSkills(root = ROOT) {
  const errors = [];
  const skillDir = join(root, '.opencode/skills');
  if (!existsSync(skillDir)) return ['Missing OpenCode skills directory'];

  const actual = readdirSync(skillDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const id of actual) {
    if (!EXPECTED_SKILL_IDS.includes(id)) errors.push('Unexpected skill ID: ' + id);
  }

  for (const id of EXPECTED_SKILL_IDS) {
    if (!actual.includes(id)) {
      errors.push('Missing skill directory: ' + id);
      continue;
    }

    for (const source of ['.agents/skills', '.claude/skills']) {
      if (existsSync(join(root, source, id))) {
        errors.push('Duplicate compatibility skill could shadow ' + id + ' in ' + source);
      }
    }
    const path = join(skillDir, id, 'SKILL.md');
    if (!existsSync(path)) {
      errors.push('Missing skill entry point: ' + id);
    } else {
      errors.push(...validateSkillContent(id, readFileSync(path, 'utf8')));
    }
  }

  for (const path of ROUTING_DOCS) {
    const fullPath = join(root, path);
    if (!existsSync(fullPath)) {
      errors.push('Missing skill routing document: ' + path);
      continue;
    }
    const source = readFileSync(fullPath, 'utf8');
    for (const id of EXPECTED_SKILL_IDS) {
      if (!source.includes(id)) errors.push('Missing skill routing ' + id + ' in ' + path);
    }
  }

  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('Faltu engineering skill inventory (static; not an OpenCode runtime probe)');
  const errors = validateEngineeringSkills();
  if (errors.length) {
    for (const error of errors) console.error('FAIL ' + error);
    console.error('FAIL: ' + errors.length + ' skill policy errors');
    process.exitCode = 1;
  } else {
    console.log('PASS: ' + EXPECTED_SKILL_IDS.length + ' discoverable skill definitions and synchronized routing documents');
    console.log('Local OpenCode skill load and runtime permission behavior are NOT VERIFIED by this static check.');
  }
}
