import { describe, expect, it } from 'vitest';
import {
  EXPECTED_AGENT_IDS,
  discoverAgentIds,
  parseAgentProfile,
  validateAgentProfile,
  validateOpenCodeConfig,
} from './check-agents.mjs';

const validSubagent = [
  '---',
  'description: Test role',
  'mode: subagent',
  'steps: 8',
  'permissions:',
  '  - action: edit',
  '    resource: "*"',
  '    effect: deny',
  '  - action: read',
  '    resource: "*.env"',
  '    effect: deny',
  '  - action: read',
  '    resource: "*.env.*"',
  '    effect: deny',
  '  - action: read',
  '    resource: ".env.example"',
  '    effect: allow',
  '  - action: subagent',
  '    resource: "*"',
  '    effect: deny',
  '  - action: shell',
  '    resource: "*"',
  '    effect: deny',
  '---',
  '',
  'Read-only test profile.',
].join('\n');

const permission = (action, resource, effect) =>
  [
    '  - action: ' + action,
    '    resource: "' + resource + '"',
    '    effect: ' + effect,
  ].join('\n');

function profileWithRules(id, rules) {
  const header = validSubagent.replace('description: Test role', 'description: ' + id);
  const marker = '\n---\n\nRead-only test profile.';
  return header.replace(marker, '\n' + rules.join('\n') + marker);
}

function validLeadProfile() {
  const rules = [
    permission('edit', '*', 'allow'),
    permission('edit', 'apps/backend/monolith/src/auth*', 'ask'),
    permission('edit', 'apps/backend/monolith/src/server.ts', 'ask'),
    permission('edit', 'packages/modules/payment/**', 'ask'),
    permission('edit', 'packages/modules/payout-settlement/**', 'ask'),
    permission('edit', 'packages/modules/webhooks/**', 'ask'),
    permission('edit', 'packages/db/prisma/**', 'ask'),
    permission('edit', 'packages/modules/order/src/state-machine.ts', 'ask'),
    permission('shell', '*', 'ask'),
    permission('shell', 'git push origin master*', 'deny'),
    permission('shell', 'git push origin main*', 'deny'),
    permission('shell', 'git push --force*', 'deny'),
    permission('shell', 'git push -f*', 'deny'),
    permission('shell', 'git reset --hard*', 'deny'),
    permission('shell', 'git clean *', 'deny'),
    permission('shell', 'gh pr merge *', 'deny'),
    permission('shell', 'gh release create *', 'deny'),
    permission('subagent', '*', 'deny'),
    ...EXPECTED_AGENT_IDS.filter((id) => id !== 'faltu-lead').map((id) =>
      permission('subagent', id, 'allow'),
    ),
    permission('read', '*.env', 'deny'),
    permission('read', '*.env.*', 'deny'),
    permission('read', '.env.example', 'allow'),
  ];

  return [
    '---',
    'description: Faltu lead fixture',
    'mode: primary',
    'steps: 8',
    'permissions:',
    ...rules,
    '---',
    '',
    'Lead test profile.',
  ].join('\n');
}

describe('agent profile policy parser', () => {
  it('parses V2 frontmatter and preserves permission order', () => {
    const profile = parseAgentProfile(validSubagent);
    expect(profile.hasFrontmatter).toBe(true);
    expect(profile.mode).toBe('subagent');
    expect(profile.steps).toBe(8);
    expect(profile.permissions.map((rule) => rule.effect)).toEqual([
      'deny',
      'deny',
      'deny',
      'allow',
      'deny',
      'deny',
    ]);
  });

  it('accepts a least-privilege non-recursive subagent profile', () => {
    expect(validateAgentProfile('rea-researcher', validSubagent)).toEqual([]);
  });

  it('rejects recursive delegation and missing environment-file protection', () => {
    const recursive = validSubagent.replace(
      '  - action: subagent\n    resource: "*"\n    effect: deny',
      '  - action: subagent\n    resource: "*"\n    effect: allow',
    );
    const unprotected = validSubagent.replace(
      '  - action: read\n    resource: "*.env.*"\n    effect: deny\n',
      '',
    );
    expect(validateAgentProfile('rea-researcher', recursive).join('\n')).toContain(
      'must deny recursive delegation',
    );
    expect(validateAgentProfile('rea-researcher', unprotected).join('\n')).toContain(
      'missing required permission: read *.env.* deny',
    );
  });

  it('rejects malformed or non-positive step limits', () => {
    const noSteps = validSubagent.replace('steps: 8', 'steps: 0');
    expect(validateAgentProfile('rea-researcher', noSteps).join('\n')).toContain(
      'steps must be a positive integer',
    );
  });

  it('accepts the coordinator only with an explicit, ordered child allowlist', () => {
    expect(validateAgentProfile('faltu-lead', validLeadProfile())).toEqual([]);
    const missingChild = validLeadProfile().replace(
      permission('subagent', 'payments-ledger-engineer', 'allow') + '\n',
      '',
    );
    expect(validateAgentProfile('faltu-lead', missingChild).join('\n')).toContain(
      'lead is missing explicit child allowlist entry: payments-ledger-engineer',
    );
  });

  it('rejects a sensitive-path ask rule placed before a broad edit allow', () => {
    const unsafeOrder = validLeadProfile()
      .replace(permission('edit', '*', 'allow') + '\n', '')
      .replace(
        permission('read', '.env.example', 'allow') + '\n',
        permission('read', '.env.example', 'allow') +
          '\n' +
          permission('edit', '*', 'allow') +
          '\n',
      );
    expect(validateAgentProfile('faltu-lead', unsafeOrder).join('\n')).toContain(
      'sensitive edit approval must follow broad edit allow',
    );
  });

  it('keeps web implementation separate from mobile and shared-package ownership', () => {
    const valid = profileWithRules('frontend-web-engineer', [
      permission('edit', 'apps/*-web/**', 'allow'),
      permission('edit', '**/*.test.*', 'deny'),
      permission('edit', '**/*.spec.*', 'deny'),
    ]);
    expect(validateAgentProfile('frontend-web-engineer', valid)).toEqual([]);

    const webWithMobileWrite = profileWithRules('frontend-web-engineer', [
      permission('edit', 'apps/*-web/**', 'allow'),
      permission('edit', 'apps/*-mobile/**', 'allow'),
      permission('edit', '**/*.test.*', 'deny'),
      permission('edit', '**/*.spec.*', 'deny'),
    ]);
    expect(validateAgentProfile('frontend-web-engineer', webWithMobileWrite).join('\n')).toContain(
      'role must not have write access to: apps/*-mobile/**',
    );
  });

  it('keeps native platform work out of screen and feature implementation', () => {
    const profile = profileWithRules('mobile-platform-engineer', [
      permission('edit', 'apps/*-mobile/app.config.*', 'allow'),
      permission('edit', 'apps/*-mobile/app.json', 'allow'),
      permission('edit', 'apps/*-mobile/eas.json', 'allow'),
      permission('edit', 'apps/*-mobile/android/**', 'allow'),
      permission('edit', 'apps/*-mobile/ios/**', 'allow'),
      permission('edit', 'apps/*-mobile/src/**', 'deny'),
      permission('edit', 'apps/*-mobile/package.json', 'ask'),
      permission('edit', 'pnpm-lock.yaml', 'ask'),
      permission('edit', 'package.json', 'ask'),
      permission('edit', '.github/workflows/**', 'ask'),
      permission('shell', 'eas submit *', 'deny'),
      permission('shell', 'fastlane *', 'deny'),
    ]);
    expect(validateAgentProfile('mobile-platform-engineer', profile)).toEqual([]);
  });

  it('limits test automation to test code and the existing mobile E2E harness', () => {
    const testRules = [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.test.mjs',
      '**/*.spec.ts',
      '**/*.spec.tsx',
      '**/*.spec.mjs',
      'apps/*-mobile/.maestro/**',
      'scripts/e2e-*',
    ].map((rule) => permission('edit', rule, 'allow'));
    testRules.push(
      permission('edit', '.github/workflows/**', 'ask'),
      permission('edit', 'package.json', 'ask'),
      permission('edit', 'pnpm-lock.yaml', 'ask'),
    );
    const profile = profileWithRules('test-automation-engineer', testRules);
    expect(validateAgentProfile('test-automation-engineer', profile)).toEqual([]);
  });


  it('treats every Markdown file inside the agent directory as a profile candidate', () => {
    const entries = [
      { name: 'faltu-lead.md', isFile: () => true },
      { name: 'README.md', isFile: () => true },
      { name: 'notes.txt', isFile: () => true },
      { name: 'nested.md', isFile: () => false },
    ];
    expect(discoverAgentIds(entries)).toEqual(['README', 'faltu-lead']);
  });

  it('registers exactly 20 agent profiles including the new implementation and support specialists', () => {
    expect(EXPECTED_AGENT_IDS).toHaveLength(20);
    expect(EXPECTED_AGENT_IDS).toContain('frontend-web-engineer');
    expect(EXPECTED_AGENT_IDS).toContain('mobile-platform-engineer');
    expect(EXPECTED_AGENT_IDS).toContain('test-automation-engineer');
    expect(EXPECTED_AGENT_IDS).toContain('support-resolution-engineer');
  });

  it('keeps shared backend implementation from bypassing domain-owned modules', () => {
    const rules = [
      permission('edit', 'apps/backend/**', 'allow'),
      permission('edit', 'packages/modules/**', 'deny'),
      permission('edit', 'packages/modules/cart/**', 'ask'),
      permission('edit', 'packages/modules/compliance/**', 'allow'),
      permission('edit', 'packages/modules/config/**', 'ask'),
      permission('edit', 'packages/modules/moderation/**', 'allow'),
      permission('edit', 'packages/modules/notification/**', 'allow'),
      permission('edit', 'packages/modules/support/**', 'ask'),
      permission('edit', 'packages/modules/catalog/**', 'ask'),
      permission('edit', 'packages/modules/inventory/**', 'ask'),
      permission('edit', 'packages/modules/order/**', 'ask'),
      permission('edit', 'packages/modules/payment/**', 'ask'),
      permission('edit', 'packages/modules/dispatch/**', 'ask'),
      permission('edit', 'packages/modules/returns/**', 'ask'),
      permission('edit', 'packages/modules/supplier/**', 'ask'),
      permission('edit', 'packages/db/prisma/**', 'ask'),
    ];
    expect(validateAgentProfile('backend-data-engineer', profileWithRules('backend-data-engineer', rules))).toEqual([]);

    const unsafeRules = rules.filter((rule) => !rule.includes('packages/modules/support/**'));
    unsafeRules.push(permission('edit', 'packages/modules/support/**', 'allow'));
    const backendWithSupportWrite = profileWithRules('backend-data-engineer', unsafeRules);
    const errors = validateAgentProfile('backend-data-engineer', backendWithSupportWrite).join('\\n');
    expect(errors).toContain('missing role boundary: edit packages/modules/support/** ask');
    expect(errors).toContain('role must not have write access to: packages/modules/support/**');
  });

  it('keeps support-case implementation separate from order, money and app UI truth', () => {
    const profile = profileWithRules('support-resolution-engineer', [
      permission('edit', 'packages/modules/support/**', 'allow'),
      permission('edit', 'packages/modules/moderation/**', 'ask'),
      permission('edit', 'packages/modules/order/**', 'ask'),
      permission('edit', 'packages/modules/payment/**', 'ask'),
      permission('edit', 'packages/modules/returns/**', 'ask'),
      permission('edit', 'packages/modules/notification/**', 'ask'),
      permission('edit', 'apps/backend/monolith/src/**', 'ask'),
      permission('edit', 'packages/db/prisma/**', 'ask'),
      permission('edit', 'apps/*-web/**', 'deny'),
      permission('edit', 'apps/*-mobile/**', 'deny'),
    ]);
    expect(validateAgentProfile('support-resolution-engineer', profile)).toEqual([]);
  });

  it('requires global external-directory denial in root OpenCode config', () => {
    expect(
      validateOpenCodeConfig(
        JSON.stringify({
          permissions: [
            { action: 'external_directory', resource: '*', effect: 'deny' },
          ],
        }),
      ),
    ).toEqual([]);
    expect(validateOpenCodeConfig('{"permissions": []}').join('\n')).toContain(
      'global external_directory * deny rule is required',
    );
  });
});
