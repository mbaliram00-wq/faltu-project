import { describe, expect, it } from 'vitest';
import { parseAgentProfile, validateAgentProfile } from './check-agents.mjs';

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
});
