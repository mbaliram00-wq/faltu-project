/**
 * Exotel Lead Assist (GreenVN) adapter.
 *
 * Calls are server-created only. The adapter receives phone numbers from the
 * authenticated order-assignment lookup and never returns or logs either
 * number. The rider receives only the allocated virtual number.
 */
export interface ExotelLeadAssistOptions {
  tenantId: string;
  accountSid: string;
  token: string;
  durationSeconds: number;
  fetchImpl?: typeof fetch;
}

export interface ExotelLeadAssistAllocationInput {
  connectionId: string;
  riderPhone: string;
  customerPhone: string;
}

export interface ExotelLeadAssistAllocation {
  allocationId: string;
  maskedNumber: string;
}

interface ExotelAllocationResponse {
  success?: boolean;
  status?: number;
  data?: {
    state?: string;
    /** Exotel docs/examples currently spell this both `greenvn` and `green_vn`. */
    greenvn?: string;
    green_vn?: string;
    greenvn_id?: string;
    connection_id?: string;
    usage?: string;
  } | null;
}

/** Validate an Exotel GreenVN number before exposing or caching it. */
export function isValidMaskedIndiaNumber(value: unknown): value is string {
  return typeof value === 'string' && /^\+91\d{8,10}$/.test(value);
}

/** Normalize the two formats used by Faltu's Indian phone sign-in to E.164. */
/** Short-lived customer contact is allowed only during an active delivery.
 * Failed-delivery and reattempt states need explicit Privacy/Operations approval. */
export function isMaskedContactOrderStatus(status: string): boolean {
  return status === 'ASSIGNED' || status === 'PICKED_UP' || status === 'IN_TRANSIT';
}

export function normalizeIndiaE164(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  let normalized: string;
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    normalized = `+91${digits}`;
  } else if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    normalized = `+${digits}`;
  } else {
    return null;
  }
  return /^\+91[6-9]\d{9}$/.test(normalized) ? normalized : null;
}

export function createExotelLeadAssistAllocator(options: ExotelLeadAssistOptions) {
  const tenantId = options.tenantId.trim();
  const accountSid = options.accountSid.trim();
  const token = options.token.trim();
  const durationSeconds = options.durationSeconds;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  if (!tenantId || !accountSid || !token) {
    throw new Error('Exotel Lead Assist credentials are incomplete');
  }
  if (!Number.isInteger(durationSeconds) || durationSeconds < 300 || durationSeconds > 14_688_000) {
    throw new Error('Exotel Lead Assist duration must be 300 seconds–170 days');
  }

  const endpoint = `https://leadassist.exotel.in/v1/tenants/${encodeURIComponent(tenantId)}/greenvn`;
  const authorization = `Basic ${Buffer.from(`${accountSid}:${token}`).toString('base64')}`;

  return async (input: ExotelLeadAssistAllocationInput): Promise<ExotelLeadAssistAllocation> => {
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(input.connectionId)) {
      throw new Error('Invalid masked-call connection identifier');
    }
    const riderPhone = normalizeIndiaE164(input.riderPhone);
    const customerPhone = normalizeIndiaE164(input.customerPhone);
    if (!riderPhone || !customerPhone || riderPhone === customerPhone) {
      throw new Error('A valid, distinct Indian rider and customer number is required');
    }

    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: authorization,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
        },
        body: JSON.stringify({
          connection_id: input.connectionId,
          aparty_numbers: [riderPhone],
          bparty_numbers: [customerPhone],
          // Delivery rider initiates the call; the customer cannot call back
          // through this allocation.
          usage: 'oneway',
          deallocation_policy: { duration: `${durationSeconds}s` },
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      // Do not expose provider exception text: it can contain request details.
      throw new Error('Masked-call provider is temporarily unavailable');
    }

    const payload = (await response.json().catch(() => null)) as ExotelAllocationResponse | null;
    const data = payload?.data;
    // Exotel's own allocation examples use `greenvn`, while its response
    // field table and DELETE/GET examples also use `green_vn`. Accept both
    // documented spellings, but validate the value before exposing it.
    const maskedNumber = data?.greenvn ?? data?.green_vn;
    if (
      !response.ok ||
      payload?.success !== true ||
      payload.status !== 200 ||
      data?.state !== 'active' ||
      data.usage !== 'oneway' ||
      typeof maskedNumber !== 'string' ||
      !isValidMaskedIndiaNumber(maskedNumber) ||
      typeof data.greenvn_id !== 'string' ||
      data.greenvn_id.length === 0
    ) {
      // Only a stable reason reaches callers/logs; never echo the provider body.
      throw new Error('Masked-call allocation could not be created');
    }

    return {
      allocationId: data.greenvn_id,
      maskedNumber,
    };
  };
}


/**
 * Revoke a provider allocation as soon as the active rider/order relationship
 * ends. Exotel also has its own TTL as a fallback if this request fails.
 */
export async function deallocateExotelLeadAssistAllocation(
  options: ExotelLeadAssistOptions,
  allocationId: string,
): Promise<void> {
  const tenantId = options.tenantId.trim();
  const accountSid = options.accountSid.trim();
  const token = options.token.trim();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  if (!tenantId || !accountSid || !token) {
    throw new Error('Exotel Lead Assist credentials are incomplete');
  }
  if (!/^[A-Za-z0-9._:-]{1,160}$/.test(allocationId)) {
    throw new Error('Invalid masked-call allocation identifier');
  }

  let response: Response;
  try {
    response = await fetchImpl(
      `https://leadassist.exotel.in/v1/tenants/${encodeURIComponent(tenantId)}/greenvn/${encodeURIComponent(allocationId)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${token}`).toString('base64')}`,
          'Cache-Control': 'no-cache',
        },
        signal: AbortSignal.timeout(8_000),
      },
    );
  } catch {
    throw new Error('Masked-call deallocation is temporarily unavailable');
  }

  const payload = (await response.json().catch(() => null)) as ExotelAllocationResponse | null;
  if (!response.ok || payload?.success !== true || payload.status !== 200 || payload.data?.state !== 'vault') {
    throw new Error('Masked-call allocation could not be revoked');
  }
}
