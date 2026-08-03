/**
 * Mock PSP seam for local/demo. Real Razorpay/etc. plug in via webhook auth
 * (shared secret or HMAC) — see webhook-auth.ts.
 */
import { hmacSha256Hex } from './webhook-auth.js';

export interface MockPspCheckout {
  paymentId: string;
  orderId: string;
  amountPaisa: number;
  /** Simulated gateway transaction id */
  gatewayTxId: string;
}

/** Build Stage-1 webhook body + headers a mock PSP would send. */
export function mockPspWebhook(
  checkout: MockPspCheckout,
  webhookSecret: string,
  mode: 'shared-secret' | 'hmac' = 'shared-secret',
): {
  body: { paymentId: string; gatewayTxId: string };
  headers: Record<string, string>;
  rawBody: string;
} {
  const body = { paymentId: checkout.paymentId, gatewayTxId: checkout.gatewayTxId };
  const rawBody = JSON.stringify(body);
  if (mode === 'hmac') {
    return {
      body,
      rawBody,
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': hmacSha256Hex(rawBody, webhookSecret),
      },
    };
  }
  return {
    body,
    rawBody,
    headers: {
      'content-type': 'application/json',
      'x-webhook-secret': webhookSecret,
    },
  };
}

/** Deterministic gateway id for tests/demos. */
export function mockGatewayTxId(paymentId: string): string {
  return `mock_tx_${paymentId.replace(/-/g, '').slice(0, 16)}`;
}
