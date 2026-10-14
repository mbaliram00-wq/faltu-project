import { describe, it, expect } from 'vitest';
import { logger } from './logger.js';
describe('logger', () => {
    it('exports a pino instance', () => {
        expect(logger).toBeDefined();
        expect(typeof logger.info).toBe('function');
        expect(typeof logger.error).toBe('function');
        expect(typeof logger.fatal).toBe('function');
    });
    it('logs without throwing', () => {
        expect(() => logger.info('test message')).not.toThrow();
    });
});
//# sourceMappingURL=logger.test.js.map