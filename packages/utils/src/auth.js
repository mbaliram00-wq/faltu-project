import { jwtVerify, SignJWT } from 'jose';
function getSecretKey() {
    const secret = process.env['JWT_SECRET'];
    if (!secret || secret === '<your-jwt-secret>') {
        throw new Error('JWT_SECRET must be set to a valid secret');
    }
    return new TextEncoder().encode(secret);
}
export async function expressAuth(req, _res, next) {
    const header = req.headers['authorization'];
    if (!header?.startsWith('Bearer ')) {
        next();
        return;
    }
    const token = header.slice(7);
    const user = await verifyToken(token);
    if (user) {
        req.user = user;
    }
    next();
}
export function requireAuth(req, res, next) {
    const user = req.user;
    if (!user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
        return;
    }
    next();
}
export function requireRole(...roles) {
    return (req, res, next) => {
        const user = req.user;
        if (!user || !roles.includes(user.role)) {
            res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
            return;
        }
        next();
    };
}
/** Reject risk-downgraded (restricted) sessions on sensitive actions. */
export function requireUnrestricted(req, res, next) {
    const user = req.user;
    if (user?.restricted) {
        res.status(403).json({ error: { code: 'RESTRICTED', message: 'Verify your identity to continue' } });
        return;
    }
    next();
}
export async function signToken(payload, opts = {}) {
    return new SignJWT({
        sub: payload.sub,
        role: payload.role,
        storeId: payload.storeId,
        ...(payload.restricted ? { restricted: true } : {}),
        ...(opts.cnf ? { cnf: { jkt: opts.cnf.jkt } } : {}),
    })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('24h')
        .sign(getSecretKey());
}
/** Verify a JWT against JWT_SECRET; null on any failure (non-throwing). */
export async function verifyToken(token) {
    try {
        const { payload } = await jwtVerify(token, getSecretKey());
        if (typeof payload['sub'] !== 'string')
            return null;
        const cnf = payload['cnf'];
        return {
            sub: payload['sub'],
            role: payload['role'] ?? 'buyer',
            storeId: payload['storeId'],
            ...(payload['restricted'] === true ? { restricted: true } : {}),
            ...(cnf && typeof cnf.jkt === 'string' ? { cnf: { jkt: cnf.jkt } } : {}),
        };
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=auth.js.map