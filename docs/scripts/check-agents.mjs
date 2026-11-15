#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXPECTED_AGENT_IDS = Object.freeze([
  'faltu-lead',
  'product-architect',
  'backend-data-engineer',
  'mobile-ux-engineer',
  'frontend-web-engineer',
  'mobile-platform-engineer',
  'test-automation-engineer',
  'qa-reliability',
  'security-reviewer',
  'devops-observability',
  'serviceability-marketplace-engineer',
  'dispatch-routing-engineer',
  'order-lifecycle-engineer',
  'support-resolution-engineer',
  'commerce-fulfillment-engineer',
  'payments-ledger-engineer',
  'localization-accessibility-reviewer',
  'analytics-experimentation-engineer',
  'data-migration-reviewer',
  'rea-researcher',
]);

const REQUIRED_SECRET_RULES = [
  ['read', '*.env', 'deny'],
  ['read', '*.env.*', 'deny'],
  ['read', '.env.example', 'allow'],
];

const LEAD_SENSITIVE_PATHS = [
  'apps/backend/monolith/src/auth*',
  'apps/backend/monolith/src/server.ts',
  'packages/modules/payment/**',
  'packages/modules/payout-settlement/**',
  'packages/modules/webhooks/**',
  'packages/db/prisma/**',
  'packages/modules/order/src/state-machine.ts',
];

const LEAD_HARD_DENIES = [
  'git push origin master*',
  'git push origin main*',
  'git push --force*',
  'git push -f*',
  'git reset --hard*',
  'git clean *',
  'gh pr merge *',
  'gh release create *',
];

const REFERENCE_DOCS = [
  'AGENTS.md',
  '.opencode/agent-directory.md',
  'docs/standards/AI_AGENT_OPERATIONS.md',
  'docs/standards/OPENCODE_AGENT_TEAM.md',
];

function unquote(value) {
  const text = value.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  return text;
}

export function parseAgentProfile(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return {
      hasFrontmatter: false,
      description: '',
      mode: '',
      steps: Number.NaN,
      permissions: [],
    };
  }

  const lines = match[1].split(/\r?\n/);
  const scalar = (key) => {
    const line = lines.find((entry) => new RegExp('^' + key + ':\\s*').test(entry));
    return line ? unquote(line.slice(line.indexOf(':') + 1)) : '';
  };

  const permissions = [];
  let inPermissions = false;
  let current = null;
  const finishRule = () => {
    if (current) permissions.push(current);
    current = null;
  };

  for (const line of lines) {
    if (!inPermissions) {
      if (/^permissions:\s*$/.test(line)) inPermissions = true;
      continue;
    }

    if (/^\S/.test(line)) {
      finishRule();
      inPermissions = false;
      continue;
    }

    let field = line.match(/^\s*-\s+action:\s*(.+)$/);
    if (field) {
      finishRule();
      current = { action: unquote(field[1]), resource: '', effect: '' };
      continue;
    }

    field = line.match(/^\s+resource:\s*(.+)$/);
    if (field && current) {
      current.resource = unquote(field[1]);
      continue;
    }

    field = line.match(/^\s+effect:\s*(.+)$/);
    if (field && current) current.effect = unquote(field[1]);
  }
  finishRule();

  return {
    hasFrontmatter: true,
    description: scalar('description'),
    mode: scalar('mode'),
    steps: Number(scalar('steps')),
    permissions,
  };
}

export function validateAgentProfile(id, source) {
  const profile = parseAgentProfile(source);
  const errors = [];
  const add = (message) => errors.push(id + ': ' + message);
  const hasRule = (action, resource, effect) =>
    profile.permissions.some(
      (rule) => rule.action === action && rule.resource === resource && rule.effect === effect,
    );
  const indexOfRule = (action, resource, effect) =>
    profile.permissions.findIndex(
      (rule) => rule.action === action && rule.resource === resource && rule.effect === effect,
    );

  if (!profile.hasFrontmatter) return [id + ': missing V2 YAML frontmatter'];
  if (!profile.description.trim()) add('description must be non-empty');
  const expectedMode = id === 'faltu-lead' ? 'primary' : 'subagent';
  if (profile.mode !== expectedMode) add('mode must be ' + expectedMode);
  if (!Number.isInteger(profile.steps) || profile.steps < 1) {
    add('steps must be a positive integer');
  }
  if (profile.permissions.length === 0) add('permissions list is missing or empty');

  for (const [action, resource, effect] of REQUIRED_SECRET_RULES) {
    if (!hasRule(action, resource, effect)) {
      add('missing required permission: ' + action + ' ' + resource + ' ' + effect);
    }
  }
  const envExampleIndex = indexOfRule('read', '.env.example', 'allow');
  for (const [action, resource, effect] of REQUIRED_SECRET_RULES.slice(0, 2)) {
    const denyIndex = indexOfRule(action, resource, effect);
    if (denyIndex >= 0 && envExampleIndex >= 0 && envExampleIndex < denyIndex) {
      add('.env.example allow must follow the environment-file deny rules');
    }
  }

  if (id === 'faltu-lead') {
    const wildcardEditAllow = indexOfRule('edit', '*', 'allow');
    if (wildcardEditAllow < 0) add('lead must have an explicit workspace edit policy');
    if (!hasRule('shell', '*', 'ask')) add('lead shell commands must require approval by default');

    const subagentDeny = indexOfRule('subagent', '*', 'deny');
    if (subagentDeny < 0) add('lead must deny wildcard child-agent launches');
    const allowedChildren = profile.permissions
      .filter((rule) => rule.action === 'subagent' && rule.effect === 'allow')
      .map((rule) => rule.resource);
    const expectedChildren = EXPECTED_AGENT_IDS.filter((agentId) => agentId !== 'faltu-lead');
    for (const child of expectedChildren) {
      const childIndex = indexOfRule('subagent', child, 'allow');
      if (childIndex < 0) add('lead is missing explicit child allowlist entry: ' + child);
      else if (subagentDeny >= 0 && childIndex <= subagentDeny) {
        add('child allowlist entry must follow wildcard subagent deny: ' + child);
      }
    }
    for (const child of allowedChildren) {
      if (!expectedChildren.includes(child)) add('unexpected child-agent permission: ' + child);
    }
    if (hasRule('subagent', '*', 'allow')) add('lead must not allow wildcard child-agent launches');

    for (const resource of LEAD_SENSITIVE_PATHS) {
      const askIndex = indexOfRule('edit', resource, 'ask');
      if (askIndex < 0) add('sensitive edit must require approval: ' + resource);
      else if (wildcardEditAllow >= 0 && askIndex <= wildcardEditAllow) {
        add('sensitive edit approval must follow broad edit allow: ' + resource);
      }
    }
    for (const command of LEAD_HARD_DENIES) {
      if (!hasRule('shell', command, 'deny')) add('missing destructive-command deny: ' + command);
    }
  } else {
    if (!hasRule('edit', '*', 'deny')) add('subagent must deny unrestricted edits');
    if (hasRule('edit', '*', 'allow')) add('subagent must not allow unrestricted edits');
    for (const resource of ['**', 'apps/**', 'packages/**']) {
      if (hasRule('edit', resource, 'allow')) {
        add('subagent must not grant broad write access to: ' + resource);
      }
    }
    if (!hasRule('subagent', '*', 'deny')) add('subagent must deny recursive delegation');
    if (profile.permissions.some((rule) => rule.action === 'subagent' && rule.effect === 'allow')) {
      add('subagent profiles must not allow child-agent launches');
    }
    if (!hasRule('shell', '*', 'deny') && !hasRule('shell', 'git push *', 'deny')) {
      add('subagent must deny shell access or explicitly deny pushes');
    }
    if (hasRule('shell', '*', 'allow')) add('subagent must not allow all shell commands');
  }

  const hasPermission = (action, resource, effect) =>
    profile.permissions.some(
      (rule) => rule.action === action && rule.resource === resource && rule.effect === effect,
    );
  const requirePermission = (action, resource, effect) => {
    if (!hasPermission(action, resource, effect)) {
      add('missing role boundary: ' + action + ' ' + resource + ' ' + effect);
    }
  };
  const forbidAllow = (resource) => {
    if (hasPermission('edit', resource, 'allow')) {
      add('role must not have write access to: ' + resource);
    }
  };

  if (id === 'frontend-web-engineer') {
    requirePermission('edit', 'apps/*-web/**', 'allow');
    requirePermission('edit', '**/*.test.*', 'deny');
    requirePermission('edit', '**/*.spec.*', 'deny');
    forbidAllow('apps/*-mobile/**');
    forbidAllow('apps/**');
    forbidAllow('apps/backend/**');
    forbidAllow('packages/**');
  }

  if (id === 'mobile-ux-engineer') {
    requirePermission('edit', 'apps/*-mobile/**', 'allow');
    requirePermission('edit', 'apps/*-web/**', 'deny');
    requirePermission('edit', 'apps/buyer-app/**', 'ask');
    requirePermission('edit', 'apps/delivery-app/**', 'ask');
    requirePermission('edit', '**/*.test.*', 'deny');
    requirePermission('edit', '**/*.spec.*', 'deny');
    requirePermission('edit', 'apps/*-mobile/.maestro/**', 'deny');
    forbidAllow('apps/**');
    forbidAllow('packages/**');
  }

  if (id === 'mobile-platform-engineer') {
    for (const resource of [
      'apps/*-mobile/app.config.*',
      'apps/*-mobile/app.json',
      'apps/*-mobile/eas.json',
      'apps/*-mobile/android/**',
      'apps/*-mobile/ios/**',
      'apps/*-mobile/src/**',
      'apps/*-mobile/package.json',
      'pnpm-lock.yaml',
      'package.json',
      '.github/workflows/**',
    ]) {
      let effect = 'allow';
      if (resource === 'apps/*-mobile/src/**') {
        effect = 'deny';
      } else if (
        ['apps/*-mobile/package.json', 'pnpm-lock.yaml', 'package.json', '.github/workflows/**'].includes(resource)
      ) {
        effect = 'ask';
      }
      requirePermission('edit', resource, effect);
    }
    requirePermission('shell', 'eas submit *', 'deny');
    requirePermission('shell', 'fastlane *', 'deny');
    forbidAllow('apps/*-mobile/src/**');
    forbidAllow('apps/**');
    forbidAllow('packages/**');
  }

  if (id === 'backend-data-engineer') {
    requirePermission('edit', 'apps/backend/**', 'allow');
    requirePermission('edit', 'packages/modules/**', 'deny');
    requirePermission('edit', 'packages/modules/cart/**', 'ask');
    requirePermission('edit', 'packages/modules/compliance/**', 'allow');
    requirePermission('edit', 'packages/modules/config/**', 'ask');
    requirePermission('edit', 'packages/modules/moderation/**', 'allow');
    requirePermission('edit', 'packages/modules/notification/**', 'allow');
    requirePermission('edit', 'packages/modules/support/**', 'ask');
    requirePermission('edit', 'packages/modules/catalog/**', 'ask');
    requirePermission('edit', 'packages/modules/inventory/**', 'ask');
    requirePermission('edit', 'packages/modules/order/**', 'ask');
    requirePermission('edit', 'packages/modules/payment/**', 'ask');
    requirePermission('edit', 'packages/modules/dispatch/**', 'ask');
    requirePermission('edit', 'packages/modules/returns/**', 'ask');
    requirePermission('edit', 'packages/modules/supplier/**', 'ask');
    requirePermission('edit', 'packages/db/prisma/**', 'ask');
    forbidAllow('packages/modules/support/**');
    const moduleDenyIndex = indexOfRule('edit', 'packages/modules/**', 'deny');
    const supportAskIndex = indexOfRule('edit', 'packages/modules/support/**', 'ask');
    if (moduleDenyIndex >= 0 && supportAskIndex >= 0 && supportAskIndex <= moduleDenyIndex) {
      add('support ownership approval must follow the broad module deny');
    }
  }

  if (id === 'support-resolution-engineer') {
    requirePermission('edit', 'packages/modules/support/**', 'allow');
    for (const resource of [
      'packages/modules/moderation/**',
      'packages/modules/order/**',
      'packages/modules/payment/**',
      'packages/modules/returns/**',
      'packages/modules/notification/**',
      'apps/backend/monolith/src/**',
      'packages/db/prisma/**',
    ]) {
      requirePermission('edit', resource, 'ask');
    }
    requirePermission('edit', 'apps/*-web/**', 'deny');
    requirePermission('edit', 'apps/*-mobile/**', 'deny');
    forbidAllow('apps/**');
    forbidAllow('packages/**');
  }

  if (id === 'test-automation-engineer') {
    for (const resource of [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.test.mjs',
      '**/*.spec.ts',
      '**/*.spec.tsx',
      '**/*.spec.mjs',
      'apps/*-mobile/.maestro/**',
      'scripts/e2e-*',
    ]) {
      requirePermission('edit', resource, 'allow');
    }
    for (const resource of ['.github/workflows/**', 'package.json', 'pnpm-lock.yaml']) {
      requirePermission('edit', resource, 'ask');
    }
    forbidAllow('apps/*-mobile/src/**');
    forbidAllow('apps/*-web/**');
    forbidAllow('apps/**');
    forbidAllow('packages/**');
  }

  return errors;
}

export function validateOpenCodeConfig(source) {
  let config;
  try {
    config = JSON.parse(source);
  } catch (error) {
    return ['opencode.json: invalid JSON: ' + error.message];
  }

  const permissions = Array.isArray(config.permissions) ? config.permissions : [];
  const protectedExternalAccess = permissions.some(
    (rule) =>
      rule.action === 'external_directory' &&
      rule.resource === '*' &&
      rule.effect === 'deny',
  );
  return protectedExternalAccess
    ? []
    : ['opencode.json: global external_directory * deny rule is required'];
}

export function discoverAgentIds(entries) {
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name.slice(0, -3))
    .sort();
}

export async function auditAgentDirectory(root) {
  const errors = [];
  const agentDir = path.join(root, '.opencode', 'agents');
  const entries = await readdir(agentDir, { withFileTypes: true });
  const actualIds = discoverAgentIds(entries);
  const expectedIds = [...EXPECTED_AGENT_IDS].sort();

  for (const id of expectedIds) {
    if (!actualIds.includes(id)) errors.push('missing agent profile: ' + id);
  }
  for (const id of actualIds) {
    if (!expectedIds.includes(id)) errors.push('unregistered agent profile: ' + id);
  }

  for (const id of EXPECTED_AGENT_IDS) {
    const filePath = path.join(agentDir, id + '.md');
    try {
      const source = await readFile(filePath, 'utf8');
      errors.push(...validateAgentProfile(id, source));
    } catch (error) {
      errors.push(id + ': unable to read profile: ' + error.message);
    }
  }

  try {
    const config = await readFile(path.join(root, 'opencode.json'), 'utf8');
    errors.push(...validateOpenCodeConfig(config));
  } catch (error) {
    errors.push('opencode.json: unable to read config: ' + error.message);
  }

  for (const relativePath of REFERENCE_DOCS) {
    try {
      const source = await readFile(path.join(root, relativePath), 'utf8');
      for (const id of EXPECTED_AGENT_IDS) {
        if (!source.includes(id)) {
          errors.push(relativePath + ': missing profile reference ' + id);
        }
      }
    } catch (error) {
      errors.push(relativePath + ': unable to read role index: ' + error.message);
    }
  }

  return errors;
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const errors = await auditAgentDirectory(root);
  if (errors.length > 0) {
    console.error('Agent policy check failed:');
    for (const error of errors) console.error(' - ' + error);
    process.exitCode = 1;
    return;
  }
  console.log('Agent policy check passed: 20 profiles, permission boundaries and role indexes are consistent.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Agent policy check failed unexpectedly:', error);
    process.exitCode = 1;
  });
}
