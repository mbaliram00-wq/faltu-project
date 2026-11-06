import { describe, expect, it } from 'vitest';
import { countTestDeclarations } from './sync-test-catalog.mjs';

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
