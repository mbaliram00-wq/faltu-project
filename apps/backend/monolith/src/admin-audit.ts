import type { Request, RequestHandler } from 'express';

export interface AdminAuditEventInput {
  actorId: string;
  actorRole: 'admin';
  method: string;
  resourceType: string;
  route: string;
  outcome: 'SUCCESS' | 'FAILURE';
  responseStatus: number;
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
  responseStatus: number;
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
    outcome: input.responseStatus >= 400 ? 'FAILURE' : 'SUCCESS',
    responseStatus: input.responseStatus,
    requestId,
  };
}

/**
 * Records authenticated admin mutations after the handler has decided its
 * response but before the response is sent. It stores no request body, query
 * string, credentials, customer details, or payout destination data.
 *
 * Global expressAuth runs before this middleware, so the principal is already
 * database/session validated. Admin GET requests are intentionally excluded.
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

    const principal = (req as Request & { user?: AuditPrincipal }).user;
    if (principal?.role !== 'admin' || typeof principal.sub !== 'string' || !principal.sub) {
      next();
      return;
    }

    const originalEnd = res.end.bind(res);
    let ending = false;
    const auditedEnd: typeof res.end = (...args) => {
      if (ending) return res;
      ending = true;
      const header = req.headers['x-correlation-id'];
      const requestId = typeof header === 'string' ? header : null;
      const event = buildAdminAuditEvent({
        method: req.method,
        path: req.path,
        actorId: principal.sub,
        responseStatus: res.statusCode,
        requestId,
      });

      void write(event)
        .then(() => originalEnd(...args))
        .catch((error: unknown) => {
          // The business operation may already have committed. Preserve its
          // response and emit an operational error; never claim the write was audited.
          onWriteError(error, event);
          originalEnd(...args);
        });
      return res;
    };
    res.end = auditedEnd;
    next();
  };
}
