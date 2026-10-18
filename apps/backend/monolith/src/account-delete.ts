/**
 * Buyer account deletion — Google Play / DPDP in-app self-service.
 *
 * Erases personal contact data + device linkage; orders/payments are retained
 * for finance/compliance retention (disclosed in the buyer UI). The User row
 * survives as the FK anchor: the phone is nulled (login + lookup impossible,
 * re-registration with the same phone starts a fresh account), deletedAt is
 * stamped, and /auth/refresh rejects deleted rows — so residual session leeway
 * is capped by the stateless access-token TTL (24h). A full token kill would
 * need server-side session state; if that becomes an ask, gate it here.
 */
export interface AccountDeleteStore {
  deviceToken: { deleteMany(args: { where: { userId: string } }): Promise<unknown> };
  notificationPreference: { deleteMany(args: { where: { userId: string } }): Promise<unknown> };
  notification: { deleteMany(args: { where: { userId: string } }): Promise<unknown> };
  user: {
    update(args: {
      where: { id: string };
      data: { deletedAt: Date; phone: null; name: null; email: null };
    }): Promise<unknown>;
  };
}

export async function deleteBuyerAccount(prisma: AccountDeleteStore, userId: string): Promise<void> {
  // Push registrations + notification prefs + notification content reference
  // the buyer directly; everything else (orders, payments, returns) stays for
  // finance/ops history. Order matters only for readability, not FKs.
  await prisma.deviceToken.deleteMany({ where: { userId } });
  await prisma.notificationPreference.deleteMany({ where: { userId } });
  await prisma.notification.deleteMany({ where: { userId } });
  await prisma.user.update({
    where: { id: userId },
    data: { deletedAt: new Date(), phone: null, name: null, email: null },
  });
}
