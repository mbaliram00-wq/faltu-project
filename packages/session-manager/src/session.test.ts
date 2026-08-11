import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { SessionManager, memSessionKv, SESSION_IDLE_TTL_SEC } from './index.js';

describe('SessionManager', () => {
  let kv: ReturnType<typeof memSessionKv>;
  let sm: SessionManager;

  beforeEach(() => {
    kv = memSessionKv();
    sm = new SessionManager(kv);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const base = {
    userId: 'u1',
    role: 'buyer',
    deviceType: 'web' as const,
    deviceId: 'd1',
  };

  it('creates and validates a session', async () => {
    const s = (await sm.create(base))!;
    expect(s.sessionId).toBeTruthy();
    expect(s.revoked).toBe(false);
    expect(Date.parse(s.expiresAt)).toBeGreaterThan(Date.parse(s.createdAt));
    const v = await sm.validate(s.sessionId);
    expect(v?.sessionId).toBe(s.sessionId);
  });

  it('unknown session validates to null', async () => {
    expect(await sm.validate('nope')).toBeNull();
  });

  it('slides idle clock on active use; idle-out kills', async () => {
    const s = (await sm.create(base))!;
    vi.advanceTimersByTime(20 * 60 * 1000); // 20min idle
    await sm.validate(s.sessionId); // slides → lastActive = t+20min
    vi.advanceTimersByTime(31 * 60 * 1000); // 31min since last slide
    expect(await sm.validate(s.sessionId)).toBeNull();
  });

  it('absolute 24h expiry never extends', async () => {
    const s = (await sm.create(base))!;
    vi.advanceTimersByTime(25 * 60 * 1000);
    await sm.validate(s.sessionId); // slide
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(await sm.validate(s.sessionId)).toBeNull();
  });

  it('terminate revokes and cleans indexes', async () => {
    const s = (await sm.create(base))!;
    expect(await sm.terminate(s.sessionId)).toBe(true);
    expect(await sm.validate(s.sessionId)).toBeNull();
    expect(await sm.listActive('u1')).toHaveLength(0);
  });

  it('terminateFamily kills every session in the family', async () => {
    const s1 = (await sm.create({ ...base, deviceId: 'd1' }))!;
    const s2 = (await sm.create({ ...base, deviceType: 'mobile', deviceId: 'm1' }))!;
    // different device → own family
    expect(s1.familyId).not.toBe(s2.familyId);
    await sm.terminateFamily(s1.familyId);
    expect(await sm.validate(s1.sessionId)).toBeNull();
    expect(await sm.validate(s2.sessionId)).not.toBeNull();
  });

  it('enforces one session per device', async () => {
    const s1 = (await sm.create({ ...base, deviceId: 'd1' }))!;
    const s2 = (await sm.create({ ...base, deviceId: 'd1' }))!; // same device re-login
    expect(s2.sessionId).not.toBe(s1.sessionId);
    expect(await sm.validate(s1.sessionId)).toBeNull();
    expect(await sm.validate(s2.sessionId)).not.toBeNull();
    // different deviceType coexists
    const s3 = (await sm.create({ ...base, deviceType: 'mobile', deviceId: 'm1' }))!;
    expect(await sm.validate(s2.sessionId)).not.toBeNull();
    expect(await sm.validate(s3.sessionId)).not.toBeNull();
  });

  it('terminateAll scoped by deviceType', async () => {
    const web = (await sm.create({ ...base, deviceId: 'd1' }))!;
    const mobile = (await sm.create({ ...base, deviceType: 'mobile', deviceId: 'm1' }))!;
    const killed = await sm.terminateAll('u1', { deviceType: 'web' });
    expect(killed).toBe(1);
    expect(await sm.validate(web!.sessionId)).toBeNull();
    expect(await sm.validate(mobile!.sessionId)).not.toBeNull();
  });

  it('listDevices reports counts', async () => {
    await sm.create({ ...base, deviceId: 'd1' });
    await sm.create({ ...base, deviceType: 'mobile', deviceId: 'm1' });
    const devs = await sm.listDevices('u1');
    expect(devs).toContainEqual({ deviceType: 'web', count: 1 });
    expect(devs).toContainEqual({ deviceType: 'mobile', count: 1 });
  });

  it('generates 10 one-time recovery codes; redeem consumes one', async () => {
    const codes = await sm.generateRecoveryCodes('u1');
    expect(codes).toHaveLength(10);
    const again = await sm.generateRecoveryCodes('u1');
    expect(again).toHaveLength(10);
    expect(again.some((c) => codes.includes(c))).toBe(false);
    expect(await sm.redeemRecoveryCode(codes[0]!)).toBeNull();
    const userId = await sm.redeemRecoveryCode(again[0]!);
    expect(userId).toBe('u1');
    expect(await sm.redeemRecoveryCode(again[0]!)).toBeNull();
  });

  it('redeem rejects unknown or malformed codes', async () => {
    expect(await sm.redeemRecoveryCode('nope')).toBeNull();
    expect(await sm.redeemRecoveryCode('')).toBeNull();
  });

  it('lock revokes all sessions and blocks new creates until unlock', async () => {
    await sm.create({ ...base, deviceId: 'd1' });
    await sm.create({ ...base, deviceType: 'mobile', deviceId: 'm1' });
    await sm.lock('u1');
    expect(await sm.isLocked('u1')).toBe(true);
    expect(await sm.listActive('u1')).toHaveLength(0);
    expect(await sm.create({ ...base, deviceId: 'd2' })).toBeNull();
    await sm.unlock('u1');
    expect(await sm.isLocked('u1')).toBe(false);
    expect(await sm.create({ ...base, deviceId: 'd2' })).not.toBeNull();
  });

  it('lock is per-user', async () => {
    await sm.lock('u1');
    expect(await sm.isLocked('u2')).toBe(false);
    expect(await sm.create({ ...base, userId: 'u2', deviceId: 'd1' })).not.toBeNull();
  });
});
