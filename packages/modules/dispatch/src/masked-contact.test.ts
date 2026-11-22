import { describe, expect, it, vi } from 'vitest';
import {
  createExotelLeadAssistAllocator,
  deallocateExotelLeadAssistAllocation,
  normalizeIndiaE164,
  isValidMaskedIndiaNumber,
  isMaskedContactOrderStatus,
} from './masked-contact.js';

describe('masked-contact eligibility', () => {
  it('allows only active assigned or in-transit deliveries', () => {
    for (const status of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']) {
      expect(isMaskedContactOrderStatus(status)).toBe(true);
    }
    for (const status of ['CREATED', 'PACKED', 'FAILED_DELIVERY', 'RE_ATTEMPT', 'DELIVERED', 'RETURNED', 'CANCELLED', 'SETTLED']) {
      expect(isMaskedContactOrderStatus(status)).toBe(false);
    }
  });
});

describe('isValidMaskedIndiaNumber', () => {
  it('accepts a +91 virtual number and rejects escaped or malformed text', () => {
    expect(isValidMaskedIndiaNumber('+914048212136')).toBe(true);
    expect(isValidMaskedIndiaNumber('+919876543210')).toBe(true);
    expect(isValidMaskedIndiaNumber('\\\\+914048212136')).toBe(false);
    expect(isValidMaskedIndiaNumber('914048212136')).toBe(false);
    expect(isValidMaskedIndiaNumber(null)).toBe(false);
    expect(isValidMaskedIndiaNumber(123)).toBe(false);
  });
});

describe('normalizeIndiaE164', () => {
  it('normalizes Indian mobile numbers stored in either supported format', () => {
    expect(normalizeIndiaE164('9876543210')).toBe('+919876543210');
    expect(normalizeIndiaE164('+91 98765 43210')).toBe('+919876543210');
    expect(normalizeIndiaE164('919876543210')).toBe('+919876543210');
  });

  it('rejects non-Indian, malformed, short and landline numbers', () => {
    for (const phone of ['', '12345', '+12025550123', '01123456789', '0000000000']) {
      expect(normalizeIndiaE164(phone)).toBeNull();
    }
  });
});

describe('Exotel Lead Assist allocator', () => {
  const base = {
    tenantId: 'tenant-123',
    accountSid: 'account-123',
    token: 'provider-issued-secret-123456',
    durationSeconds: 600,
  };

  it('creates a one-way, time-bounded allocation and returns only the virtual number', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({
        success: true,
        status: 200,
        data: {
          connection_id: 'faltu:order:abc123',
          aparty_numbers: ['+919876543210'],
          bparty_numbers: ['+919123456789'],
          usage: 'oneway',
          state: 'active',
          greenvn: '+914048212136',
          greenvn_id: 'provider-allocation-1',
        },
      }), { status: 200 }),
    );
    const allocate = createExotelLeadAssistAllocator({ ...base, fetchImpl: fetchImpl as typeof fetch });
    const result = await allocate({
      connectionId: 'faltu:order:abc123',
      riderPhone: '+919876543210',
      customerPhone: '9123456789',
    });

    expect(result).toEqual({
      allocationId: 'provider-allocation-1',
      maskedNumber: '+914048212136',
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://leadassist.exotel.in/v1/tenants/tenant-123/greenvn');
    expect(init?.method).toBe('POST');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Basic /);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      connection_id: 'faltu:order:abc123',
      aparty_numbers: ['+919876543210'],
      bparty_numbers: ['+919123456789'],
      usage: 'oneway',
      deallocation_policy: { duration: '600s' },
    });
    expect(body).not.toHaveProperty('aparty_pins');
    expect(body).not.toHaveProperty('bparty_pins');
  });

  it('accepts Exotel response payloads using the documented green_vn field spelling', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({
        success: true,
        status: 200,
        data: {
          connection_id: 'faltu:order:abc123',
          aparty_numbers: ['+919876543210'],
          bparty_numbers: ['+919123456789'],
          usage: 'oneway',
          state: 'active',
          green_vn: '+914048212136',
          greenvn_id: 'provider-allocation-underscored',
        },
      }), { status: 200 }),
    );
    const allocate = createExotelLeadAssistAllocator({ ...base, fetchImpl: fetchImpl as typeof fetch });
    await expect(allocate({
      connectionId: 'faltu:order:abc123',
      riderPhone: '9876543210',
      customerPhone: '9123456789',
    })).resolves.toEqual({
      allocationId: 'provider-allocation-underscored',
      maskedNumber: '+914048212136',
    });
  });

  it('rejects an invalid rider or buyer phone before any provider request', async () => {
    const fetchImpl = vi.fn();
    const allocate = createExotelLeadAssistAllocator({ ...base, fetchImpl: fetchImpl as typeof fetch });
    await expect(allocate({
      connectionId: 'faltu:order:abc123',
      riderPhone: '12345',
      customerPhone: '9876543210',
    })).rejects.toThrow('valid, distinct Indian rider and customer number');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('does not return provider error bodies or phone data to the caller', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      success: false,
      status: 402,
      message: 'Account not provisioned for +919876543210',
    }), { status: 402 }));
    const allocate = createExotelLeadAssistAllocator({ ...base, fetchImpl: fetchImpl as typeof fetch });
    await expect(allocate({
      connectionId: 'faltu:order:abc123',
      riderPhone: '9876543210',
      customerPhone: '9123456789',
    })).rejects.toThrow('Masked-call allocation could not be created');
  });

  it('requires a provider-approved TTL within the documented bounds', () => {
    expect(() => createExotelLeadAssistAllocator({ ...base, durationSeconds: 299 })).toThrow();
    expect(() => createExotelLeadAssistAllocator({ ...base, durationSeconds: 14_688_001 })).toThrow();
  });

  it('explicitly deallocates the provider virtual number when an active assignment ends', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({
        success: true,
        status: 200,
        data: { state: 'vault', greenvn_id: 'provider-allocation-1' },
      }), { status: 200 }),
    );
    await deallocateExotelLeadAssistAllocation(
      { ...base, fetchImpl: fetchImpl as typeof fetch },
      'provider-allocation-1',
    );
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://leadassist.exotel.in/v1/tenants/tenant-123/greenvn/provider-allocation-1');
    expect(init?.method).toBe('DELETE');
    expect((init?.headers as Record<string, string>).Authorization).toMatch(/^Basic /);
  });

  it('rejects malformed allocation identifiers before the provider request', async () => {
    const fetchImpl = vi.fn();
    await expect(deallocateExotelLeadAssistAllocation(
      { ...base, fetchImpl: fetchImpl as typeof fetch },
      '../another-tenant/allocation',
    )).rejects.toThrow('Invalid masked-call allocation identifier');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects short connection ids and same-party calls', async () => {
    const fetchImpl = vi.fn();
    const allocate = createExotelLeadAssistAllocator({ ...base, fetchImpl: fetchImpl as typeof fetch });
    await expect(allocate({
      connectionId: 'short',
      riderPhone: '9876543210',
      customerPhone: '9123456789',
    })).rejects.toThrow('connection identifier');
    await expect(allocate({
      connectionId: 'faltu:order:abc123',
      riderPhone: '9876543210',
      customerPhone: '9876543210',
    })).rejects.toThrow('valid, distinct Indian rider and customer');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
