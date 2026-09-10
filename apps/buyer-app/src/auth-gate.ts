/**
 * Auth gate — first-run / signed-out view-model. Every API call needs a token;
 * the consumer decides where to redirect (login vs OTP vs silent refresh).
 */

export type AuthGateState =
  | { kind: 'unknown'; reason: 'no_token' }
  | { kind: 'expired'; reason: 'token_expired' }
  | { kind: 'ready'; reason: 'token_valid' };

export interface AuthGateView {
  state: AuthGateState;
  /** Copy the consumer renders in the modal/sheet body. */
  title: string;
  body: string;
  cta: string;
  /** Stable live-region status; wrap in `role="status" aria-atomic="true"`. */
  statusText: string;
}

export function authGate(getToken: () => string | null, tokenExpiresAt?: number | null, now: number = Date.now()): AuthGateView {
  const tok = getToken();
  if (tok == null || tok === '') {
    return {
      state: { kind: 'unknown', reason: 'no_token' },
      title: 'Sign in to continue',
      body: 'Sign in to place orders, track delivery, and earn streak rewards.',
      cta: 'Sign in',
      statusText: 'Sign in required',
    };
  }
  if (tokenExpiresAt != null && now >= tokenExpiresAt) {
    return {
      state: { kind: 'expired', reason: 'token_expired' },
      title: 'Session expired',
      body: 'Your session ended. Sign in again to continue.',
      cta: 'Sign in again',
      statusText: 'Session expired',
    };
  }
  return {
    state: { kind: 'ready', reason: 'token_valid' },
    title: '',
    body: '',
    cta: '',
    statusText: 'Signed in',
  };
}
