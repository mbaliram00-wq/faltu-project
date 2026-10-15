import { ZodError } from 'zod';
export function validate(schema, source = 'body') {
    return (req, res, next) => {
        const result = schema.safeParse(req[source]);
        if (!result.success) {
            res.status(400).json({
                error: {
                    code: 'VALIDATION_ERROR',
                    message: 'Request validation failed',
                    details: formatZodError(result.error),
                },
            });
            return;
        }
        if (source === 'query') {
            // ponytail: Node 24 IncomingMessage.query is a getter-only; assignment throws
            Object.assign(req.query, result.data);
        }
        else {
            req[source] = result.data;
        }
        next();
    };
}
function formatZodError(error) {
    return error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code,
    }));
}
//# sourceMappingURL=validate.js.map