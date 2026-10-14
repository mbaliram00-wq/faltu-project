export class AppError extends Error {
    statusCode;
    code;
    details;
    headers;
    constructor(statusCode, code, message, details, headers) {
        super(message);
        this.name = 'AppError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        this.headers = headers;
    }
    toJson() {
        return {
            error: {
                code: this.code,
                message: this.message,
                details: this.details,
            },
        };
    }
}
export function asyncHandler(fn) {
    return (req, res, next) => {
        void fn(req, res, next).catch(next);
    };
}
export function notFound(resource) {
    return new AppError(404, 'NOT_FOUND', `${resource} not found`);
}
export function badRequest(message, details) {
    return new AppError(400, 'BAD_REQUEST', message, details);
}
export function unauthorized(message = 'Unauthorized') {
    return new AppError(401, 'UNAUTHORIZED', message);
}
export function forbidden(message = 'Forbidden') {
    return new AppError(403, 'FORBIDDEN', message);
}
export function conflict(message, details) {
    return new AppError(409, 'CONFLICT', message, details);
}
//# sourceMappingURL=error.js.map