/**
 * React hooks over @faltu/api-client. Token held in memory by App.tsx.
 * No backend changes; every request goes through createApiClient.
 */

import { createApiClient, type Order, type Payment, type SupportCase, type DispatchQueueItem, type RiderLoad, type ReturnRequest, type WelfareAccrual, type Notification, type ApiError } from '@faltu/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';

// Direct member access: Expo inlines `process.env.EXPO_PUBLIC_*` at build time.
// Optional chaining is NOT matched by that transform, so it would silently fall
// back to localhost in a production bundle.
const _supportApiUrl = process.env.EXPO_PUBLIC_API_URL;
if (!_supportApiUrl && typeof __DEV__ !== 'undefined' && __DEV__ === false && process.env.NODE_ENV !== 'test') {
  throw new Error('EXPO_PUBLIC_API_URL is required for production builds');
}
export const API_BASE = _supportApiUrl || 'http://localhost:3000';
const BASE = API_BASE;
let client: ReturnType<typeof createApiClient> | null = null;
let tokenRef: { value: string | null } = { value: null };

export function setToken(t: string | null): void {
  tokenRef.value = t;
}

function getClient(): ReturnType<typeof createApiClient> {
  if (!client) {
    client = createApiClient({
      baseUrl: BASE,
      getToken: async () => tokenRef.value,
    });
  }
  return client;
}

function useQuery<T>(
  fetcher: () => Promise<T>,
  deps: unknown[] = [],
  enabled = true
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(!enabled);
  const ctrl = useRef<AbortController | null>(null);
  const version = useRef(0);

  useEffect(() => {
    version.current += 1;
    const v = version.current;
    ctrl.current?.abort();
    ctrl.current = new AbortController();
    setIsLoading(true);
    setError(null);
    fetcher()
      .then((res) => {
        if (v !== version.current || ctrl.current?.signal.aborted) return;
        setData(res);
        setIsLoading(false);
      })
      .catch((e) => {
        if (v !== version.current || ctrl.current?.signal.aborted) return;
        setError((e as ApiError)?.message ?? 'A network error occurred');
        setIsLoading(false);
      });
    return () => {
      ctrl.current?.abort();
    };
  }, deps);

  const refetch = useCallback(async (): Promise<boolean> => {
    version.current += 1;
    ctrl.current?.abort();
    ctrl.current = new AbortController();
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetcher();
      if (ctrl.current?.signal.aborted) return false;
      setData(res);
      setIsLoading(false);
      return true;
    } catch (e) {
      if (ctrl.current?.signal.aborted) return false;
      setError((e as ApiError)?.message ?? 'A network error occurred');
      setIsLoading(false);
      return false;
    }
  }, [fetcher]);

  return { data, error, isLoading, refetch };
}

export function useOrders() {
  return useQuery(() => getClient().listOrders(), []);
}

/**
 * Order detail: base payload (items, store, totals) plus the timeline, which
 * carries the server-authoritative eligibility flags (actions.canCancel /
 * canSettle). Eligibility is decided by the backend, never re-derived here.
 */
export function useOrder(id: string | null | undefined) {
  return useQuery(
    async () => {
      if (!id) return null;
      const client = getClient();
      const paymentLookup = client.getPaymentByOrder(id).then(
        (payment) => ({ payment, paymentError: null as string | null }),
        (error: unknown) => ({
          // A missing payment is valid for unpaid/COD orders. Other failures mean
          // the Support agent cannot safely determine whether a refund case is required.
          payment: null,
          paymentError: (error as ApiError)?.status === 404
            ? null
            : (error as ApiError)?.message ?? 'Payment status could not be verified',
        }),
      );
      const [order, timeline, paymentResult] = await Promise.all([
        client.getOrder(id, { includeEvents: true }),
        client.getOrderTimeline(id),
        paymentLookup,
      ]);
      return { order, timeline, ...paymentResult };
    },
    [id],
    !!id
  );
}

export function useSupportCases(orderId?: string | null) {
  return useQuery(
    () => orderId
      ? getClient().listSupportCases({ orderId, limit: 200 })
      : Promise.resolve([] as SupportCase[]),
    [orderId],
  );
}

export function useSupportCase(id: string | null | undefined) {
  return useQuery(() => {
    if (!id) return Promise.resolve(null as unknown as SupportCase);
    return getClient().getSupportCase(id);
  }, [id], !!id);
}

export function useMyDispatchAssignments() {
  return useQuery(() => getClient().listDispatchLoads({ hasActive: true }), []);
}

export function useRiderJobs(riderId: string | null | undefined) {
  return useQuery(
    () => {
      if (!riderId) return Promise.resolve([] as DispatchQueueItem[]);
      return getClient().listMyDispatchAssignments(riderId);
    },
    [riderId],
    !!riderId
  );
}

export function useReturnRequests() {
  return useQuery(() => getClient().listReturnRequests(), []);
}

export function useWelfareAccruals() {
  return useQuery(() => getClient().listWelfareAccruals(), []);
}

export function useNotifications() {
  return useQuery(() => getClient().listNotifications(), []);
}

export function useNotificationsUnread() {
  return useQuery(() => getClient().getNotificationUnreadCount(), []);
}

/** One-shot calls for actions (no hook). All go through createApiClient. */
export const api = {
  cancelOrder: (orderId: string, opts?: { reason?: string; code?: string; caseId?: string }) =>
    getClient().cancelOrder(orderId, opts),
  settleOrder: (orderId: string) => getClient().settleOrder(orderId),
  refundPayment: (paymentId: string, caseId: string) =>
    getClient().refundPayment(paymentId, { caseId }),
  replySupportCase: (id: string, body: { body: string }) => getClient().replySupportCase(id, body),
};
