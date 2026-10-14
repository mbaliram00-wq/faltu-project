import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { validate } from './validate.js';
describe('validate', () => {
    it('returns a middleware function', () => {
        const schema = z.object({ name: z.string() });
        const middleware = validate(schema);
        expect(typeof middleware).toBe('function');
        expect(middleware.length).toBe(3);
    });
});
//# sourceMappingURL=validate.test.js.map