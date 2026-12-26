#!/usr/bin/env node
/**
 * Static inventory and least-privilege checks for Faltu OpenCode V2 agents.
 * This validates repository policy shape; it does not execute OpenCode's engine.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const AGENTS_DIR = join(ROOT, '.opencode/agents');
const ROOT_GUIDE = join(ROOT, 'AGENTS.md');
const AGENT_INDEX = join(ROOT, '.opencode/agent-directory.md');
const OPERATIONS = join(ROOT, 'docs/standards/AI_AGENT_OPERATIONS.md');
const TEAM_STANDARD = join(ROOT, 'docs/standards/OPENCODE_AGENT_TEAM.md');
const PACKAGE_JSON = join(ROOT, 'package.json');
const SKIP_DIRS = new Set([
  '.git', 'node_modules', '.pnpm', 'dist', 'build', 'coverage',
  '.expo', '.turbo', '.next',
]);
const VALID_MODES = new Set(['primary', 'subagent']);
const VALID_ACTIONS = new Set([
  'edit', 'read', 'shell', 'subagent', 'websearch', 'webfetch',
  'external_directory',
]);
const VALID_EFFECTS = new Set(['allow', 'ask', 'deny']);
const READ_ONLY_PROFILES = new Set([
  'product-architect',
  'qa-reliability',
  'security-reviewer',
  'devops-observability',
  'data-migration-reviewer',
  'rea-researcher',
  'localization-accessibility-reviewer',
]);

let failures = 0;
let passes = 0;

function pass(message) {
  console.log('  PASS  ' + message);
  passes += 1;
}

function fail(message) {
  console.error('  FAIL  ' + message);
  failures += 1;
}

function readRequired(path) {
  if (!existsSync(path)) {
    fail('Missing required file: ' + relative(ROOT, path));
    return '';
  }
  return readFileSync(path, 'utf8');
}

function walkInstructionFiles(root, output = []) {
  if (!existsSync(root)) return output;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        walkInstructionFiles(join(root, entry.name), output);
      }
    } else if (entry.isFile() && /^(AGENTS|AGENT)\.md$/i.test(entry.name)) {
      output.push(relative(ROOT, join(root, entry.name)).replaceAll('\\', '/'));
    }
  }
  return output;
}

function parseFrontmatter(filePath, content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    fail(relative(ROOT, filePath) + ': missing YAML frontmatter');
    return null;
  }
  return match[1];
}

/** Parse the constrained ordered permissions-list YAML used by these profiles. */
function parsePermissions(frontmatter) {
  const start = frontmatter.indexOf('permissions:');
  if (start < 0) return [];

  const lines = frontmatter.slice(start + 'permissions:'.length).split(/\r?\n/);
  const rules = [];
  let current = null;

  for (const line of lines) {
    const actionMatch = line.match(/^\s{2}-\s+action:\s*([a-z_-]+)\s*$/);
    if (actionMatch) {
      if (current) rules.push(current);
      current = { action: actionMatch[1], resource: '', effect: '' };
      continue;
    }
    if (!current) continue;

    const resourceMatch = line.match(/^\s{4}resource:\s*(.*?)\s*$/);
    if (resourceMatch) {
      current.resource = resourceMatch[1]
        .replace(/^"(.*)"$/, '$1')
        .replace(/^'(.*)'$/, '$1');
      continue;
    }

    const effectMatch = line.match(/^\s{4}effect:\s*([a-z]+)\s*$/);
    if (effectMatch) current.effect = effectMatch[1];
  }

  if (current) rules.push(current);
  return rules;
}

function hasRule(rules, action, resource, effect) {
  return rules.some((rule) =>
    rule.action === action &&
    rule.resource === resource &&
    rule.effect === effect
  );
}

/**
 * OpenCode V2 matches permission resources as whole values. '*' crosses '/',
 * and '?' matches one character. Escape regex syntax in literal resource text.
 */
function globMatches(pattern, candidate) {
  let source = '^';
  const regexSpecial = new Set([
    '|', '\\', '{', '}', '(', ')', '[', ']', '^', '$', '.', '+',
  ]);

  for (const char of pattern) {
    if (char === '*') {
      source += '.*';
    } else if (char === '?') {
      source += '.';
    } else {
      source += regexSpecial.has(char) ? '\\' + char : char;
    }
  }

  return new RegExp(source + '$').test(candidate);
}

function validateGlobMatcher() {
  const cases = [
    ['apps/*/src/*.ts', 'apps/backend/src/index.ts', true],
    ['apps/*/src/*.ts', 'apps/backend/monolith/src/index.ts', true],
    ['git push origin master*', 'git push origin master/rewrite', true],
    ['feature?.v1', 'featureA.v1', true],
    ['feature?.v1', 'featureAB.v1', false],
    ['literal.+(value)', 'literal.+(value)', true],
    ['literal.+(value)', 'literalXXvalue', false],
    ['path/[segment]', 'path/[segment]', true],
    ['path/[segment]', 'path/segment', false],
  ];

  let valid = true;
  for (const [pattern, candidate, expected] of cases) {
    const actual = globMatches(pattern, candidate);
    if (actual !== expected) {
      fail(
        'glob matcher: ' + JSON.stringify(pattern) +
        ' against ' + JSON.stringify(candidate) +
        ' expected ' + expected + ', got ' + actual
      );
      valid = false;
    }
  }
  if (valid) pass('OpenCode V2 whole-value wildcard matcher (' + cases.length + ' cases)');
}

function effectiveEffect(rules, action, candidatePath) {
  const matches = rules.filter((rule) =>
    rule.action === action && globMatches(rule.resource, candidatePath)
  );
  return matches.length > 0 ? matches[matches.length - 1].effect : null;
}

function expectEffectiveEffect(agentId, rules, action, candidatePath, expected) {
  const actual = effectiveEffect(rules, action, candidatePath);
  if (actual !== expected) {
    fail(
      agentId + ': effective ' + action + ' permission for ' + candidatePath +
      ' must be ' + expected + ' (got ' + (actual ?? 'no matching rule') + ')'
    );
  } else {
    pass(agentId + ': effective ' + action + ' permission for ' + candidatePath + ' is ' + expected);
  }
}

function main() {
  console.log('Faltu Agent Instructions Check');
  console.log('Inventory + OpenCode V2 static policy checks');
  console.log('');

  const rootGuide = readRequired(ROOT_GUIDE);
  const index = readRequired(AGENT_INDEX);
  const operations = readRequired(OPERATIONS);
  const teamStandard = readRequired(TEAM_STANDARD);
  const packageText = readRequired(PACKAGE_JSON);

  let packageJson = null;
  try {
    packageJson = JSON.parse(packageText);
  } catch (error) {
    fail('package.json is not valid JSON: ' + String(error));
  }
  if (packageJson) {
    const scripts = packageJson.scripts ?? {};
    if (scripts['check:agent-instructions'] !== 'node docs/scripts/check-agent-instructions.mjs') {
      fail('package.json must expose check:agent-instructions');
    } else {
      pass('package.json exposes check:agent-instructions');
    }
    if (!String(scripts['check:docs'] ?? '').includes('pnpm check:agent-instructions')) {
      fail('check:docs must invoke check:agent-instructions');
    } else {
      pass('check:docs invokes check:agent-instructions');
    }
  }

  const profileFiles = existsSync(AGENTS_DIR)
    ? readdirSync(AGENTS_DIR, { withFileTypes: true })
        .filter((entry) =>
          entry.isFile() && entry.name.endsWith('.md')
        )
        .map((entry) => entry.name)
        .sort()
    : [];

  if (existsSync(join(AGENTS_DIR, 'README.md'))) {
    fail('.opencode/agents/README.md must be moved outside the profile directory; OpenCode discovers it as an agent');
  }

  if (profileFiles.length === 0) {
    fail('No OpenCode agent profiles discovered in .opencode/agents');
    process.exit(1);
  }

  const profileIds = profileFiles.map((file) => file.replace(/\.md$/, ''));
  const childIds = profileIds.filter((id) => id !== 'faltu-lead');
  const primaryIds = [];
  const profileRules = new Map();

  validateGlobMatcher();

  for (const file of profileFiles) {
    const id = file.replace(/\.md$/, '');
    const filePath = join(AGENTS_DIR, file);
    const frontmatter = parseFrontmatter(filePath, readRequired(filePath));
    if (!frontmatter) continue;

    const description = frontmatter.match(/^description:\s*(.+)$/m)?.[1]?.trim();
    const mode = frontmatter.match(/^mode:\s*([a-z]+)\s*$/m)?.[1];
    const stepsRaw = frontmatter.match(/^steps:\s*(\d+)\s*$/m)?.[1];
    const rules = parsePermissions(frontmatter);
    profileRules.set(id, rules);

    if (!description) fail(file + ': description is required');
    else pass(id + ': description present');

    if (!VALID_MODES.has(mode)) fail(file + ': mode must be primary or subagent');
    else pass(id + ': mode=' + mode);

    if (!stepsRaw || Number(stepsRaw) < 1) fail(file + ': steps must be a positive integer');
    else pass(id + ': steps=' + stepsRaw);

    if (mode === 'primary') primaryIds.push(id);
    if (id === 'faltu-lead' && mode !== 'primary') fail('faltu-lead must be primary');
    if (id !== 'faltu-lead' && mode !== 'subagent') fail(id + ' must be a subagent');

    if (rules.length === 0) {
      fail(file + ': ordered permissions list is missing or empty');
      continue;
    }

    for (const rule of rules) {
      if (!VALID_ACTIONS.has(rule.action)) fail(file + ': unsupported action ' + rule.action);
      if (!rule.resource) fail(file + ': empty resource for ' + rule.action);
      if (!VALID_EFFECTS.has(rule.effect)) fail(file + ': invalid effect for ' + rule.action + ' ' + rule.resource);
    }

    if (!hasRule(rules, 'read', '*.env', 'deny') ||
        !hasRule(rules, 'read', '*.env.*', 'deny')) {
      fail(file + ': must explicitly deny *.env and *.env.* reads');
    }

    if (!hasRule(rules, 'read', '.env.example', 'allow')) {
      fail(file + ': .env.example must be the explicit environment-file exception');
    }

    const unsafeEnvReads = rules.filter((rule) =>
      rule.action === 'read' &&
      rule.effect === 'allow' &&
      rule.resource.toLowerCase().includes('.env') &&
      rule.resource !== '.env.example'
    );
    if (unsafeEnvReads.length > 0 ||
        hasRule(rules, 'read', '*', 'allow') ||
        hasRule(rules, 'read', '**', 'allow')) {
      fail(file + ': broad or additional environment-file read allowances are forbidden');
    }

    if (!hasRule(rules, 'subagent', '*', 'deny')) {
      fail(file + ': recursive subagent delegation must be denied by default');
    }
    if (mode === 'subagent' &&
        rules.some((rule) => rule.action === 'subagent' && rule.effect === 'allow')) {
      fail(file + ': subagents must not receive any recursive delegation allow');
    }

    if (mode === 'subagent') {
      if (!hasRule(rules, 'edit', '*', 'deny')) {
        fail(file + ': subagents must default-deny file edits');
      }
      if (hasRule(rules, 'edit', '*', 'allow')) {
        fail(file + ': subagents cannot have a catch-all edit allow');
      }
      if (hasRule(rules, 'shell', '*', 'allow')) {
        fail(file + ': subagents cannot have a catch-all shell allow');
      }
    }

    if (READ_ONLY_PROFILES.has(id) &&
        rules.some((rule) => rule.action === 'edit' && rule.effect === 'allow')) {
      fail(file + ': read-only profile must not have any edit allow rule');
    }

    if (id === 'faltu-lead') {
      const allowedChildren = rules
        .filter((rule) =>
          rule.action === 'subagent' && rule.effect === 'allow' && rule.resource !== '*'
        )
        .map((rule) => rule.resource);
      for (const allowed of allowedChildren) {
        if (!childIds.includes(allowed)) fail('faltu-lead allows unknown profile ' + allowed);
      }
      for (const child of childIds) {
        if (!allowedChildren.includes(child)) fail('faltu-lead does not explicitly allow profile ' + child);
      }
    }

    pass(id + ': ordered permission rules parsed (' + rules.length + ')');
  }

  if (primaryIds.length !== 1 || primaryIds[0] !== 'faltu-lead') {
    fail('expected exactly one primary profile named faltu-lead; found ' + (primaryIds.join(', ') || 'none'));
  } else {
    pass('exactly one primary coordinator (faltu-lead)');
  }

  const permissionExpectations = [
    ['faltu-lead', 'edit', 'packages/utils/src/auth.ts', 'ask'],
    ['faltu-lead', 'edit', 'apps/backend/ws-gateway/src/authorization.ts', 'ask'],
    ['faltu-lead', 'edit', 'packages/modules/returns/src/service.ts', 'ask'],
    ['faltu-lead', 'edit', 'packages/modules/catalog/src/index.ts', 'ask'],
    ['faltu-lead', 'edit', 'apps/backend/monolith/src/auth/session.ts', 'ask'],
    ['faltu-lead', 'shell', 'git push origin master/rewrite', 'deny'],
    ['faltu-lead', 'shell', 'gh pr merge 123 --squash', 'ask'],

    ['backend-data-engineer', 'edit', 'packages/api-client/src/index.ts', 'allow'],
    ['backend-data-engineer', 'edit', 'packages/types/src/index.ts', 'allow'],
    ['backend-data-engineer', 'edit', 'packages/utils/src/geo.ts', 'allow'],
    ['backend-data-engineer', 'edit', 'packages/ai-gateway/src/index.ts', 'allow'],
    ['backend-data-engineer', 'edit', 'packages/modules/webhooks/src/service.ts', 'allow'],
    ['backend-data-engineer', 'edit', 'packages/modules/cart/src/service.ts', 'ask'],
    ['backend-data-engineer', 'edit', 'packages/modules/config/src/service.ts', 'ask'],
    ['backend-data-engineer', 'edit', 'packages/modules/event-bus/src/index.ts', 'ask'],
    ['backend-data-engineer', 'edit', 'packages/modules/returns/src/service.ts', 'ask'],
    ['backend-data-engineer', 'edit', 'packages/utils/src/auth.ts', 'ask'],
    ['backend-data-engineer', 'edit', 'packages/utils/src/dpop.ts', 'ask'],
    ['backend-data-engineer', 'edit', 'packages/utils/src/login-otp.ts', 'ask'],
    ['backend-data-engineer', 'edit', 'apps/backend/ws-gateway/src/authorization.ts', 'ask'],

    ['serviceability-marketplace-engineer', 'edit', 'packages/modules/catalog/src/index.ts', 'allow'],
    ['serviceability-marketplace-engineer', 'edit', 'packages/modules/config/src/service.ts', 'allow'],
    ['serviceability-marketplace-engineer', 'edit', 'packages/modules/cart/src/service.ts', 'ask'],
    ['commerce-fulfillment-engineer', 'edit', 'packages/modules/inventory/src/service.ts', 'allow'],
    ['commerce-fulfillment-engineer', 'edit', 'packages/modules/returns/src/service.ts', 'ask'],
    ['order-lifecycle-engineer', 'edit', 'packages/modules/order/src/service.ts', 'allow'],
    ['order-lifecycle-engineer', 'edit', 'packages/modules/order/src/state-machine.ts', 'ask'],
    ['order-lifecycle-engineer', 'edit', 'packages/modules/returns/src/types.ts', 'allow'],
    ['order-lifecycle-engineer', 'edit', 'packages/modules/returns/src/service.ts', 'ask'],
    ['payments-ledger-engineer', 'edit', 'packages/modules/returns/src/service.ts', 'ask'],
    ['payments-ledger-engineer', 'edit', 'packages/modules/webhooks/src/service.ts', 'ask'],
    ['analytics-experimentation-engineer', 'edit', 'packages/modules/event-bus/src/index.ts', 'ask'],
  ];

  for (const [agentId, action, candidatePath, expected] of permissionExpectations) {
    const rules = profileRules.get(agentId);
    if (!rules) {
      fail('Missing profile required for permission expectation: ' + agentId);
    } else {
      expectEffectiveEffect(agentId, rules, action, candidatePath, expected);
    }
  }

  for (const [agentId, rules] of profileRules) {
    expectEffectiveEffect(agentId, rules, 'read', 'apps/backend/monolith/.env', 'deny');
    expectEffectiveEffect(agentId, rules, 'read', 'apps/backend/monolith/.env.production', 'deny');
    expectEffectiveEffect(agentId, rules, 'read', '.env.example', 'allow');
  }

  for (const id of profileIds) {
    // Count only agent-list entries (lines like "- `id`: ..."), not
    // incidental mentions of an agent ID inside other sections (e.g. skill
    // tables). Those sections legitimately reference agents by ID.
    const mentions = index.split(/\r?\n/).filter((line) => line.startsWith('- `' + id + '`')).length;
    if (mentions !== 1) {
      fail('directory index must list ' + id + ' exactly once (found ' + mentions + ')');
    }
    if (!rootGuide.includes(id)) fail('root AGENTS.md does not mention ' + id);
    if (!teamStandard.includes(id)) fail('OPENCODE_AGENT_TEAM.md does not mention ' + id);
  }
  if (profileIds.every((id) => index.split(id).length - 1 === 1)) {
    pass('directory index lists all ' + profileIds.length + ' profiles exactly once');
  }
  if (profileIds.every((id) => rootGuide.includes(id))) pass('root AGENTS.md covers all discovered profiles');
  if (profileIds.every((id) => teamStandard.includes(id))) pass('agent-team standard covers all discovered profiles');

  if (!operations.includes('.opencode/agent-directory.md') ||
      !operations.includes('OPENCODE_AGENT_TEAM.md')) {
    fail('AI_AGENT_OPERATIONS.md must link the profile directory and team standard');
  } else {
    pass('agent operations links canonical profile and team references');
  }

  const instructionFiles = walkInstructionFiles(ROOT).sort();
  if (!instructionFiles.includes('AGENTS.md')) {
    fail('root AGENTS.md was not found by instruction-file discovery');
  } else {
    pass('instruction-file discovery found ' + instructionFiles.join(', '));
  }

  console.log('');
  console.log('Profiles: ' + profileIds.length + '  PASS=' + passes + '  FAIL=' + failures);
  if (failures > 0) {
    console.error('Agent instruction checks failed.');
    process.exit(1);
  }
  console.log('Static agent instruction checks passed.');
  console.log('NOTE: OpenCode CLI discovery and runtime permission enforcement must be probed separately.');
}

main();
