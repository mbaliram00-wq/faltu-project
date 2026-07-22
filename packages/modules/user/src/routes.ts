import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import type { AuthPayload } from '@faltu/utils/auth';

export const userRoutes: ReturnType<typeof Router> = Router();

userRoutes.get('/me', requireAuth, async (req, res) => {
  const user = (req as unknown as { user?: AuthPayload }).user!;
  res.json({ id: user.sub, role: user.role });
});
