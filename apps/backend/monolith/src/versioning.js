export const API_VERSION_REGISTRY = [
    {
        version: '2026-07-01',
        releasedAt: '2026-07-01',
        deprecatedAt: '2026-08-01',
        sunsetAt: '2027-08-01',
    },
    {
        version: '2026-08-01',
        releasedAt: '2026-08-01',
        deprecatedAt: '2027-02-01',
        sunsetAt: '2028-08-01',
    },
];
export const OLDEST_API_VERSION = API_VERSION_REGISTRY[0];
export const CURRENT_API_VERSION = API_VERSION_REGISTRY[API_VERSION_REGISTRY.length - 1];
const VERSION_RE = /^\d{4}-\d{2}-\d{2}$/;
function deprecationHeaders(v) {
    const headers = {
        'Faltu-Version': v.version,
        'Faltu-Latest-Version': CURRENT_API_VERSION.version,
    };
    if (new Date() >= new Date(v.deprecatedAt)) {
        headers['Deprecation'] = new Date(v.sunsetAt).toUTCString();
        headers['Sunset'] = new Date(v.sunsetAt).toUTCString();
        headers['Faltu-Deprecation-At'] = v.deprecatedAt;
    }
    return headers;
}
/** Pure negotiation — ISO dates compare lexicographically. */
export function negotiateApiVersion(acceptVersion, registry = API_VERSION_REGISTRY) {
    const requested = acceptVersion?.trim() || OLDEST_API_VERSION.version;
    const active = registry.filter((v) => v.version <= CURRENT_API_VERSION.version);
    const match = active.find((v) => v.version === requested);
    if (match) {
        return { kind: 'ok', version: match.version, headers: deprecationHeaders(match) };
    }
    if (!VERSION_RE.test(requested) || requested > CURRENT_API_VERSION.version) {
        return { kind: 'unknown', requested };
    }
    return { kind: 'sunset', latestVersion: CURRENT_API_VERSION.version };
}
export function apiVersionMiddleware(registry = API_VERSION_REGISTRY) {
    return (req, res, next) => {
        const outcome = negotiateApiVersion(req.headers['accept-version'], registry);
        if (outcome.kind === 'ok') {
            for (const [name, value] of Object.entries(outcome.headers))
                res.set(name, value);
            req['apiVersion'] = outcome.version;
            next();
            return;
        }
        if (outcome.kind === 'sunset') {
            res.status(410).json({
                error: {
                    code: 'VERSION_SUNSET',
                    message: `API version ${req.headers['accept-version']} is no longer supported.`,
                    details: {
                        latestVersion: outcome.latestVersion,
                        migrationGuide: `https://docs.faltu.app/api-migration/${outcome.latestVersion}`,
                    },
                },
            });
            return;
        }
        res.status(400).json({
            error: {
                code: 'UNKNOWN_VERSION',
                message: `API version ${outcome.requested} is not a released version.`,
                details: { latestVersion: CURRENT_API_VERSION.version },
            },
        });
    };
}
//# sourceMappingURL=versioning.js.map