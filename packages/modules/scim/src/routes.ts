/**
 * SCIM 2.0 HTTP surface (RFC 7644): /Schemas /Users /Groups with bearer
 * token auth. Mounted at /scim/v2 in the monolith.
 */

import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  ScimProvisioning,
  ScimError,
  CORE_USER_SCHEMA,
  CORE_GROUP_SCHEMA,
  CORE_EXT_SCHEMA,
} from './index.js';

export interface ScimRouteDeps {
  provisioning: ScimProvisioning;
  /** bearer token from env — monolith reads SCIM_TOKEN */
  token: string;
}

// ponytail: built lazily — module-scope use of CORE_EXT_SCHEMA would TDZ,
// because the `export { scimRoutes } from './routes.js'` re-export evaluates
// this file before index.ts's consts initialize (ESM dependency order).
function schemasDoc() {
  return {
    schemas: [CORE_EXT_SCHEMA],
    totalResults: 3,
    Resources: [
      {
        id: CORE_USER_SCHEMA,
        name: 'User',
        attributes: [
          { name: 'userName', type: 'string', required: true },
          { name: 'externalId', type: 'string' },
          { name: 'active', type: 'boolean' },
          { name: 'emails', type: 'complex', subAttributes: [{ name: 'value', type: 'string' }] },
          { name: 'groups', type: 'complex' },
        ],
      },
      { id: CORE_GROUP_SCHEMA, name: 'Group', attributes: [{ name: 'displayName', type: 'string', required: true }] },
      { id: CORE_EXT_SCHEMA, name: 'Common Attributes', attributes: [{ name: 'meta', type: 'complex' }] },
    ],
  };
}

export function scimRoutes(deps: ScimRouteDeps): Router {
  const r = Router();
  r.use((req: Request, res: Response, next: NextFunction) => {
    const header = req.headers['authorization'];
    if (header !== `Bearer ${deps.token}`) {
      res.status(401).json(scimErrorBody(401, 'invalid bearer token'));
      return;
    }
    next();
  });

  r.get('/Schemas', (_req, res) => {
    res.json(schemasDoc());
  });

  r.post('/Users', async (req, res) => {
    try {
      const b = req.body as { externalId?: string; userName?: string; displayName?: string; emails?: { value: string; primary?: boolean; type?: string }[] };
      if (!b.userName) {
        res.status(400).json(scimErrorBody(400, 'userName required'));
        return;
      }
      const user = await deps.provisioning.createUser({
        externalId: b.externalId,
        userName: b.userName,
        displayName: b.displayName,
        emails: b.emails,
      });
      res.status(201).json(user);
    } catch (e) {
      handleScimError(e, res);
    }
  });

  r.get('/Users', async (req, res) => {
    try {
      const filter = req.query['filter'] ? String(req.query['filter']) : undefined;
      const users = await deps.provisioning.listUsers(filter);
      res.json(listResponse(users));
    } catch (e) {
      handleScimError(e, res);
    }
  });

  r.get('/Users/:id', async (req, res) => {
    const user = await deps.provisioning.getUser(req.params['id'] as string);
    if (!user) {
      res.status(404).json(scimErrorBody(404, `User ${req.params['id']} not found`));
      return;
    }
    res.json(user);
  });

  r.patch('/Users/:id', async (req, res) => {
    try {
      const ops = (req.body as { Operations?: { op: 'replace'; path?: string; value?: unknown }[] }).Operations;
      if (!ops) {
        res.status(400).json(scimErrorBody(400, 'Operations required'));
        return;
      }
      res.json(await deps.provisioning.patchUser(req.params['id'] as string, ops));
    } catch (e) {
      handleScimError(e, res);
    }
  });

  r.delete('/Users/:id', async (req, res) => {
    const ok = await deps.provisioning.deleteUser(req.params['id'] as string);
    if (!ok) {
      res.status(404).json(scimErrorBody(404, `User ${req.params['id']} not found`));
      return;
    }
    res.status(204).end();
  });

  r.post('/Groups', async (req, res) => {
    try {
      const b = req.body as { displayName?: string; members?: { value: string; display?: string }[] };
      if (!b.displayName) {
        res.status(400).json(scimErrorBody(400, 'displayName required'));
        return;
      }
      res.status(201).json(await deps.provisioning.createGroup({ displayName: b.displayName, members: b.members }));
    } catch (e) {
      handleScimError(e, res);
    }
  });

  r.get('/Groups', async (_req, res) => {
    res.json(listResponse(await deps.provisioning.listGroups()));
  });

  r.get('/Groups/:id', async (req, res) => {
    const g = await deps.provisioning.getGroup(req.params['id'] as string);
    if (!g) {
      res.status(404).json(scimErrorBody(404, `Group ${req.params['id']} not found`));
      return;
    }
    res.json(g);
  });

  r.patch('/Groups/:id', async (req, res) => {
    try {
      const ops = (req.body as { Operations?: { op: 'add' | 'remove' | 'replace'; path?: string; value?: unknown }[] }).Operations;
      if (!ops) {
        res.status(400).json(scimErrorBody(400, 'Operations required'));
        return;
      }
      res.json(await deps.provisioning.patchGroup(req.params['id'] as string, ops));
    } catch (e) {
      handleScimError(e, res);
    }
  });

  r.delete('/Groups/:id', async (req, res) => {
    const ok = await deps.provisioning.deleteGroup(req.params['id'] as string);
    if (!ok) {
      res.status(404).json(scimErrorBody(404, `Group ${req.params['id']} not found`));
      return;
    }
    res.status(204).end();
  });

  return r;
}

function listResponse(resources: unknown[]): {
  schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'];
  totalResults: number;
  Resources: unknown[];
  startIndex: number;
  itemsPerPage: number;
} {
  return {
    schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
    totalResults: resources.length,
    Resources: resources,
    startIndex: 1,
    itemsPerPage: resources.length,
  };
}

function scimErrorBody(status: number, detail: string): {
  schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'];
  status: string;
  detail: string;
} {
  return { schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'], status: String(status), detail };
}

function handleScimError(e: unknown, res: Response): void {
  if (e instanceof ScimError) {
    res.status(e.status).json(scimErrorBody(e.status, e.message));
    return;
  }
  res.status(500).json(scimErrorBody(500, 'internal error'));
}
