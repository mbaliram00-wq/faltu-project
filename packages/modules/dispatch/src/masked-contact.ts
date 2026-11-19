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
    greenvn?: string;
    greenvn_id?: string;
    connection_id?: string;
    usage?: string;
  } | null;
}

/** Normalize the two formats used by Faltu's Indian phone sign-in to E.164. */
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
    if (
      !response.ok ||
      payload?.success !== true ||
      payload.status !== 200 ||
      data?.state !== 'active' ||
      data.usage !== 'oneway' ||
      typeof data.greenvn !== 'string' ||
      !/^\+91[6-9]\d{9}$/.test(data.greenvn) ||
      typeof data.greenvn_id !== 'string' ||
      data.greenvn_id.length === 0
    ) {
      // Only a stable reason reaches callers/logs; never echo the provider body.
      throw new Error('Masked-call allocation could not be created');
    }

    return {
      allocationId: data.greenvn_id,
      maskedNumber: data.greenvn,
    };
  };
}
