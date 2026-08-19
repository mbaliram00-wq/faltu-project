/**
 * Passkey HTTP surface: /auth/passkey/register|login options|verify.
 * On success, `issueToken` is called — monolith wires JWT + SessionManager
 * create + RiskEngine evaluate. Challenge ids travel client-side as
 * `expectedChallenge` (one-shot KV).
 */

import { Router, type Request, type Response } from 'express';
import {
  PasskeyService,
  PasskeyError,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from './index.js';

export interface PasskeyRouteDeps {
  service: PasskeyService;
  /** success → session-bound token (monolith composes signToken + session + risk) */
  issueToken: (input: { userId: string; credentialId: string; ip: string; res: Response }) => Promise<{
    token: string | null;
    stepUpRequired?: boolean;
  }>;
}

export function passkeyRoutes(deps: PasskeyRouteDeps): Router {
  const r = Router();

  r.post('/register/options', async (req: Request, res: Response) => {
    try {
      const { userId, userName } = req.body as { userId: string; userName: string };
      if (!userId || !userName) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'userId and userName required' } });
        return;
      }
      res.json({ options: await deps.service.registrationOptions({ userId, userName }) });
    } catch (e) {
      handleError(e, res);
    }
  });

  r.post('/register/verify', async (req: Request, res: Response) => {
    try {
      const { response, expectedChallenge, userId, userName } = req.body as {
        response: RegistrationResponseJSON;
        expectedChallenge: string;
        userId: string;
        userName: string;
      };
      if (!expectedChallenge) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'expectedChallenge required' } });
        return;
      }
      await deps.service.registrationVerify({ response, expectedChallenge, userId, userName });
      res.status(201).json({ ok: true });
    } catch (e) {
      handleError(e, res);
    }
  });

  r.post('/login/options', async (req: Request, res: Response) => {
    try {
      const { userId } = req.body as { userId?: string };
      res.json({ options: await deps.service.loginOptions({ userId }) });
    } catch (e) {
      handleError(e, res);
    }
  });

  r.post('/login/verify', async (req: Request, res: Response) => {
    try {
      const { response, expectedChallenge } = req.body as {
        response: AuthenticationResponseJSON;
        expectedChallenge: string;
      };
      if (!expectedChallenge) {
        res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'expectedChallenge required' } });
        return;
      }
      const { userId, credentialId } = await deps.service.loginVerify({ response, expectedChallenge });
      const issued = await deps.issueToken({ userId, credentialId, ip: req.ip ?? '', res });
      res.json({ token: issued.token, userId, ...(issued.stepUpRequired ? { stepUpRequired: true } : {}) });
    } catch (e) {
      handleError(e, res);
    }
  });

  return r;
}

function handleError(e: unknown, res: Response): void {
  if (e instanceof PasskeyError) {
    res.status(401).json({ error: { code: e.code, message: e.message } });
    return;
  }
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'internal error' } });
}
