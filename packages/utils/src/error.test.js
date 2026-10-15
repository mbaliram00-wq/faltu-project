import { describe, it, expect } from 'vitest';
import { AppError, notFound, badRequest, unauthorized, conflict } from './error.js';
describe('AppError', () => {
    it('creates a 404 error with notFound', () => {
        const err = notFound('Order');
        expect(err.statusCode).toBe(404);
        expect(err.code).toBe('NOT_FOUND');
        expect(err.message).toBe('Order not found');
    });
    it('serializes to JSON', () => {
        const err = badRequest('invalid input');
        expect(err.toJson()).toEqual({
            error: { code: 'BAD_REQUEST', message: 'invalid input' },
        });
    });
    it('creates a 401 error with unauthorized', () => {
        const err = unauthorized();
        expect(err.statusCode).toBe(401);
        expect(err.code).toBe('UNAUTHORIZED');
    });
    it('creates a 409 conflict', () => {
        const err = conflict('Insufficient stock', { code: 'INSUFFICIENT_STOCK' });
        expect(err.statusCode).toBe(409);
        expect(err.code).toBe('CONFLICT');
    });
});
//# sourceMappingURL=error.test.js.map