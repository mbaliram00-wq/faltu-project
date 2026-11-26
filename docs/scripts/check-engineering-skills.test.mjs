import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  EXPECTED_SKILL_IDS,
  validateEngineeringSkills,
  validateSkillContent,
} from './check-engineering-skills.mjs';

const tempDirs = [];
const routingDocs = [
  'AGENTS.md',
  '.opencode/agent-directory.md',
  '.opencode/agents/faltu-lead.md',
  'docs/standards/AI_AGENT_OPERATIONS.md',
  'docs/standards/OPENCODE_AGENT_TEAM.md',
];

function write(root, path, text) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text, 'utf8');
}

function validSkill(id) {
  return [
    '---',
    'name: ' + id,
    'description: Use for a narrowly scoped Faltu engineering task with verifiable outcome and constrained access.',
    '---',
    '# Faltu ' + id,
    '',
    'Read AGENTS.md for repository authority, observe ownership and record exact-head evidence.',
    'Verify tests, permissions, durable invariants and rollback before treating a task as complete.'.repeat(8),
    '',
  ].join('\n');
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'faltu-skill-check-'));
  tempDirs.push(root);
  const routing = EXPECTED_SKILL_IDS.join(' ');
  for (const doc of routingDocs) write(root, doc, routing);
  for (const id of EXPECTED_SKILL_IDS) {
    write(root, '.opencode/skills/' + id + '/SKILL.md', validSkill(id));
  }
  return root;
}

afterEach(() => {
  for (const path of tempDirs.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe('Faltu OpenCode skill policy', () => {
  it('accepts a correctly formatted task-specific skill', () => {
    const id = 'faltu-commerce-integrity';
    const valid = validSkill(id);
    expect(validateSkillContent(id, valid)).toEqual([]);
    expect(validateSkillContent(id, valid.replaceAll('\n', '\r\n'))).toEqual([]);
  });

  it('rejects malformed frontmatter, ambiguous metadata and misleading skill bodies', () => {
    expect(validateSkillContent('faltu-commerce-integrity', '# Faltu\nRead AGENTS.md')).toContain(
      'faltu-commerce-integrity: missing YAML frontmatter',
    );
    expect(validateSkillContent('faltu-commerce-integrity', validSkill('wrong-id'))).toContain(
      'faltu-commerce-integrity: name must match folder and skill ID',
    );
    expect(validateSkillContent('Bad_Name', validSkill('Bad_Name')).join(' ')).toContain('invalid portable skill ID');
    expect(validateSkillContent('faltu-commerce-integrity', validSkill('faltu-commerce-integrity').replace(
      /^description:.*$/m,
      'description: short',
    )).join(' ')).toContain('40-400 chars');
    const id = 'faltu-commerce-integrity';
    const valid = validSkill(id);
    expect(validateSkillContent(id, valid.replace('name: ' + id, 'name: ' + id + '\nname: wrong'))).toContain(id + ': expected exactly one name');
    expect(validateSkillContent(id, valid.replace('description: Use', 'description: A second valid-looking description for the same skill.\ndescription: Use'))).toContain(id + ': expected exactly one description');
    expect(validateSkillContent(id, valid.replace('# Faltu ' + id, '# Unrelated title\n## Faltu subheading'))).toContain(id + ': missing Faltu title');
    expect(validateSkillContent(id, valid.replace('# Faltu ' + id, '<!-- # Faltu title -->'))).toContain(id + ': missing Faltu title');
    expect(validateSkillContent(id, valid.replaceAll('AGENTS.md', 'root guide').replace('description: Use', 'description: AGENTS.md Use'))).toContain(id + ': missing root instruction authority');
  });

  it('accepts the complete five-skill routing contract', () => {
    expect(validateEngineeringSkills(fixture())).toEqual([]);
    expect(validateEngineeringSkills()).toEqual([]);
  });

  it('rejects a compatibility-source duplicate and a missing docs reference', () => {
    const root = fixture();
    write(root, '.agents/skills/faltu-commerce-integrity/SKILL.md', validSkill('faltu-commerce-integrity'));
    write(root, 'docs/standards/AI_AGENT_OPERATIONS.md', 'faltu-engineering-delivery');
    const errors = validateEngineeringSkills(root).join('\n');
    expect(errors).toContain('Duplicate compatibility skill could shadow faltu-commerce-integrity');
    expect(errors).toContain('Missing skill routing faltu-ux-acceptance');
  });

  it('rejects accidental skill deletion or undeclared new skill', () => {
    const root = fixture();
    rmSync(join(root, '.opencode/skills/faltu-ux-acceptance'), { recursive: true, force: true });
    write(root, '.opencode/skills/surprise-skill/SKILL.md', validSkill('surprise-skill'));
    const errors = validateEngineeringSkills(root).join('\n');
    expect(errors).toContain('Missing skill directory: faltu-ux-acceptance');
    expect(errors).toContain('Unexpected skill ID: surprise-skill');
  });
});
