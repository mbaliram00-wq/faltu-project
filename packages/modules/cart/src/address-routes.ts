import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';

export interface Address {
  id: string;
  userId: string;
  label: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  isDefault: boolean;
  createdAt: string;
}

// ponytail: in-memory store, replace with Prisma/Redis when persistence needed
const addresses = new Map<string, Address[]>();

export function createAddressRoutes(): Router {
  // Name must stay `addressRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const addressRoutes: ReturnType<typeof Router> = Router();

  // List addresses
  addressRoutes.get(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const userAddresses = addresses.get(user.sub) ?? [];
      res.json({ addresses: userAddresses });
    }),
  );

  // Create address
  addressRoutes.post(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { label, address, city, state, pincode, lat, lng } = req.body as {
        label?: string;
        address?: string;
        city?: string;
        state?: string;
        pincode?: string;
        lat?: number;
        lng?: number;
      };
      if (!address || lat === undefined || lng === undefined) {
        throw badRequest('address, lat, lng required');
      }
      const existing = addresses.get(user.sub) ?? [];
      const newAddress: Address = {
        id: crypto.randomUUID(),
        userId: user.sub,
        label: label ?? 'Home',
        address,
        city: city ?? '',
        state: state ?? '',
        pincode: pincode ?? '',
        lat,
        lng,
        isDefault: existing.length === 0,
        createdAt: new Date().toISOString(),
      };
      existing.push(newAddress);
      addresses.set(user.sub, existing);
      res.status(201).json(newAddress);
    }),
  );

  // Update address
  addressRoutes.patch(
    '/:addressId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { addressId } = req.params;
      const existing = addresses.get(user.sub) ?? [];
      const addr = existing.find((a) => a.id === addressId);
      if (!addr) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Address not found' } });
        return;
      }
      Object.assign(addr, req.body);
      res.json(addr);
    }),
  );

  // Delete address
  addressRoutes.delete(
    '/:addressId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { addressId } = req.params;
      const existing = addresses.get(user.sub) ?? [];
      const idx = existing.findIndex((a) => a.id === addressId);
      if (idx === -1) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Address not found' } });
        return;
      }
      existing.splice(idx, 1);
      addresses.set(user.sub, existing);
      res.status(204).send();
    }),
  );

  // Set default
  addressRoutes.put(
    '/:addressId/default',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const { addressId } = req.params;
      const existing = addresses.get(user.sub) ?? [];
      for (const a of existing) {
        a.isDefault = a.id === addressId;
      }
      addresses.set(user.sub, existing);
      res.json({ success: true });
    }),
  );

  return addressRoutes;
}
