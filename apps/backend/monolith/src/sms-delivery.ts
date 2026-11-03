import { AppError } from '@faltu/utils/error';

/**
 * Production OTP authentication is unavailable without a configured SMS
 * webhook. Local development/test may use the intentionally masked console
 * fallback; any other environment fails closed.
 */
export function assertOtpSmsAvailable(nodeEnv: string | undefined, webhookUrl: string | undefined): void {
  if (!webhookUrl && nodeEnv !== 'development' && nodeEnv !== 'test') {
    throw new AppError(503, 'SMS_UNAVAILABLE', 'OTP delivery is not configured');
  }
}

/**
 * A 2xx response confirms that the configured webhook accepted the request.
 * It does not prove downstream carrier delivery; that remains provider-owned.
 */
export async function sendOtpSmsWebhook(
  webhookUrl: string,
  phone: string,
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: phone, body: `Your Faltu OTP is ${code}` }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    throw new AppError(502, 'SMS_DELIVERY_FAILED', 'OTP delivery failed. Try again shortly.');
  }

  if (!response.ok) {
    throw new AppError(502, 'SMS_PROVIDER_REJECTED', 'SMS provider did not accept the OTP request');
  }
}
