import { ipKeyGenerator } from 'express-rate-limit';
const authOf = (req) => req.user;
export const ipKey = (req) => ipKeyGenerator(req.ip ?? 'unknown');
export const userIdKey = (req) => authOf(req)?.sub ?? ipKeyGenerator(req.ip ?? 'unknown');
export const riderIdKey = (req) => authOf(req)?.sub ?? ipKeyGenerator(req.ip ?? 'unknown');
export const adminKey = (req) => {
    const auth = authOf(req);
    return auth?.role === 'admin' ? `admin:${auth.sub}` : ipKeyGenerator(req.ip ?? 'unknown');
};
export const supportKey = (req) => {
    const auth = authOf(req);
    return auth?.role === 'support' || auth?.role === 'admin' ? `support:${auth.sub}` : ipKeyGenerator(req.ip ?? 'unknown');
};
export const deviceKey = (req) => {
    const deviceId = req.headers['x-device-id'] ?? ipKeyGenerator(req.ip ?? 'unknown');
    return `device:${authOf(req)?.sub ?? 'anon'}:${deviceId}`;
};
//# sourceMappingURL=rate-limit-keys.js.map