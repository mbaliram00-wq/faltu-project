import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';

export interface WalletBalance {
  userId: string;
  balancePaisa: number;
  currency: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  type: 'credit' | 'debit';
  amountPaisa: number;
  description: string;
  createdAt: string;
}

// ponytail: in-memory store, replace with Prisma/Redis when persistence needed
const wallets = new Map<string, WalletBalance>();
const transactions = new Map<string, WalletTransaction[]>();

export function createWalletRoutes(): Router {
  // Name must stay `walletRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const walletRoutes: ReturnType<typeof Router> = Router();

  // Get balance
  walletRoutes.get(
    '/balance',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const wallet = wallets.get(user.sub) ?? { userId: user.sub, balancePaisa: 0, currency: 'INR' };
      wallets.set(user.sub, wallet);
      res.json(wallet);
    }),
  );

  // Top up
  walletRoutes.post(
    '/topup',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { amountPaisa } = req.body as { amountPaisa?: number };
      if (!amountPaisa || amountPaisa <= 0) {
        throw badRequest('amountPaisa required and must be > 0');
      }
      const wallet = wallets.get(user.sub) ?? { userId: user.sub, balancePaisa: 0, currency: 'INR' };
      wallet.balancePaisa += amountPaisa;
      wallets.set(user.sub, wallet);
      const tx: WalletTransaction = {
        id: crypto.randomUUID(),
        userId: user.sub,
        type: 'credit',
        amountPaisa,
        description: `Wallet top-up of ₹${(amountPaisa / 100).toFixed(2)}`,
        createdAt: new Date().toISOString(),
      };
      const txs = transactions.get(user.sub) ?? [];
      txs.push(tx);
      transactions.set(user.sub, txs);
      res.json({ wallet, transaction: tx });
    }),
  );

  // Transaction history
  walletRoutes.get(
    '/transactions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const txs = transactions.get(user.sub) ?? [];
      res.json({ transactions: txs });
    }),
  );

  // Deduct (internal use)
  walletRoutes.post(
    '/deduct',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { amountPaisa, description } = req.body as { amountPaisa?: number; description?: string };
      if (!amountPaisa || amountPaisa <= 0) {
        throw badRequest('amountPaisa required');
      }
      const wallet = wallets.get(user.sub) ?? { userId: user.sub, balancePaisa: 0, currency: 'INR' };
      if (wallet.balancePaisa < amountPaisa) {
        res.status(400).json({ error: { code: 'INSUFFICIENT_BALANCE', message: 'Not enough balance' } });
        return;
      }
      wallet.balancePaisa -= amountPaisa;
      wallets.set(user.sub, wallet);
      const tx: WalletTransaction = {
        id: crypto.randomUUID(),
        userId: user.sub,
        type: 'debit',
        amountPaisa,
        description: description ?? 'Wallet payment',
        createdAt: new Date().toISOString(),
      };
      const txs = transactions.get(user.sub) ?? [];
      txs.push(tx);
      transactions.set(user.sub, txs);
      res.json({ wallet, transaction: tx });
    }),
  );

  return walletRoutes;
}
