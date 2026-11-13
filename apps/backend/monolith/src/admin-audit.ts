import type { Request, RequestHandler } from 'express';

export interface AdminAuditEventInput {
  actorId: string;
  actorRole: 'admin';
  method: string;
  resourceType: string;
  route: string;
  outcome: 'STARTED' | 'SUCCESS' | 'FAILURE';
  responseStatus: number | null;
  requestId: string | null;
}

interface AuditPrincipal {
  sub?: unknown;
  role?: unknown;
}

function safeResourceType(path: string): string {
  const first = path.split('?')[0]?.split('/').filter(Boolean)[0] ?? 'root';
  return /^[a-z0-9_-]{1,48}$/i.test(first) ? first.toLowerCase() : 'other';
}

export function buildAdminAuditEvent(input: {
  method: string;
  path: string;
  actorId: string;
  responseStatus: number | null;
  requestId?: string | null;
}): AdminAuditEventInput {
  const resourceType = safeResourceType(input.path);
  const requestId = input.requestId && /^[a-zA-Z0-9._:-]{1,128}$/.test(input.requestId)
    ? input.requestId
    : null;
  return {
    actorId: input.actorId,
    actorRole: 'admin',
    method: input.method.toUpperCase(),
    resourceType,
    route: `/${resourceType}/*`,
    outcome: input.responseStatus === null ? 'STARTED' : input.responseStatus >= 400 ? 'FAILURE' : 'SUCCESS',
    responseStatus: input.responseStatus,
    requestId,
  };
}

/**
 * Persists a STARTED event before an authenticated admin mutation is allowed
 * to reach its route handler. If audit storage is down, the mutation is blocked.
 * A second append-only event records the HTTP outcome before the response is sent.
 *
 * It stores no request body, query string, credentials, customer details, or
 * payout destination data. Global expressAuth runs before this middleware.
 */
export function createAdminAuditMiddleware(
  write: (event: AdminAuditEventInput) => Promise<unknown>,
  onWriteError: (error: unknown, event: AdminAuditEventInput) => void,
): RequestHandler {
  const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  return (req, res, next) => {
    if (!mutatingMethods.has(req.method.toUpperCase())) {
      next();
      return;
    }
    // Auth lifecycle must remain usable during audit-store degradation; it is not a marketplace/admin resource mutation.
    if (req.path === '/auth' || req.path.startsWith('/auth/')) {
      next();
      return;
    }

    const principal = (req as Request & { user?: AuditPrincipal }).user;
    if (principal?.role !== 'admin' || typeof principal.sub !== 'string' || !principal.sub) {
      next();
      return;
    }

    const header = req.headers['x-correlation-id'];
    const requestId = typeof header === 'string' ? header : null;
    const base = {
      method: req.method,
      path: req.path,
      actorId: principal.sub,
      requestId,
    };
    const started = buildAdminAuditEvent({ ...base, responseStatus: null });

    void write(started).then(() => {
      const originalEnd = res.end.bind(res);
      let ending = false;
      const auditedEnd: typeof res.end = (...args) => {
        if (ending) return res;
        ending = true;
        const completed = buildAdminAuditEvent({ ...base, responseStatus: res.statusCode });
        void write(completed)
          .then(() => originalEnd(...args))
          .catch((error: unknown) => {
            // The STARTED row remains durable even if outcome persistence fails.
            onWriteError(error, completed);
            originalEnd(...args);
          });
        return res;
      };
      res.end = auditedEnd;
      next();
    }).catch((error: unknown) => {
      onWriteError(error, started);
      // Fail closed: the admin mutation handler is never reached.
      res.status(503).json({
        error: {
          code: 'AUDIT_UNAVAILABLE',
          message: 'Admin action blocked because the audit log is unavailable. Retry after service recovery.',
        },
      });
    });
  };
}
