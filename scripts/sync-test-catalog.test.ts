import { describe, expect, it } from 'vitest';
import { countTestDeclarations, render } from './sync-test-catalog.mjs';

describe('countTestDeclarations', () => {
  it('counts direct and .each test declarations', () => {
    const source = `
      const regex = /test\\(/;
      const label = "it('inside a string is not a test')";
      // test('inside a comment is not a test')
      regex.test('sample');
      describe('suite', () => {
        it('direct declaration', () => {});
        test(
          'multiline declaration',
          () => {},
        );
        it.each([1, 2])('parameterized it', () => {});
        test.each([1, 2])(
          'parameterized test',
          () => {},
        );
      });
    `;

    expect(countTestDeclarations(source)).toBe(4);
  });

  it('counts conditional Vitest declarations without counting modifier configuration calls', () => {
    const source = [
      "it.skipIf(process.platform === 'win32')('windows-specific case', () => {});",
      "test.runIf(!!process.env.CI)('CI-only test', () => {});",
      "it.only('focused test', () => {});",
      "test.skip('disabled test', () => {});",
      "test.todo('pending coverage');",
      "test.fails('known regression', () => {});",
      "test.each([1, 2])('parameterized', () => {});",
      "const notATest = it.skipIf(false);",
    ].join('\n');
    expect(countTestDeclarations(source)).toBe(7);
  });
  it('does not count matcher and regular-expression methods', () => {
    const source = `
      const pattern = /it\\(/;
      it('the one declaration', () => {
        expect(pattern.test('value')).toBe(false);
        expect('test(').toBe('test(');
      });
    `;

    expect(countTestDeclarations(source)).toBe(1);
  });

  it('ignores declarations mentioned only inside comments and template literals', () => {
    const source = `
      // it('commented out')
      /* test('commented out') */
      const example = \`it('inside template text')\`;
    `;

    expect(countTestDeclarations(source)).toBe(0);
  });
});

describe('live repository test catalog discovery', () => {
  // Full-repo discovery outruns the 5s default under parallel verify load.
  it('includes Vitest tooling suites but excludes separately executed agent-skill tests', { timeout: 60_000 }, () => {
    const catalog = render();
    expect(catalog).toContain('| `docs/scripts/app-portfolio.test.mjs` | repo-checks | 4 tests |');
    expect(catalog).toContain('| `docs/scripts/check-repo-hygiene.test.mjs` | repo-checks | 5 tests |');
    expect(catalog).toContain('| `scripts/backup-postgres.test.mjs` | repo-tooling | 6 tests |');
    expect(catalog).toContain('| `scripts/diagnose-actions-run.test.mjs` | repo-tooling | 11 tests |');
    expect(catalog).toContain('| `scripts/eco.test.mjs` | repo-tooling | 4 tests |');
    expect(catalog).toContain('| `scripts/guard-local-maintenance.test.mjs` | repo-tooling | 5 tests |');
    expect(catalog).toContain('| `scripts/db-deploy.test.ts` | repo-tooling | 65 tests |');
    expect(catalog).toContain('| `scripts/db-deploy.integration.test.ts` | repo-tooling | 16 tests |');
    expect(catalog).not.toContain('.agents/skills/archify/test/');
  });
});
