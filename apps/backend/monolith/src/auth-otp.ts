import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { toPhoneE164 } from '@faltu/utils/phone';
import { otpHmacSecret, STORE_SCOPED_ROLES } from '@faltu/utils/auth';
import { REVOKED_PREFIX } from './auth-revoke.js';

const OTP_TTL_SEC = 300;
const SEND_MAX = 5;
/** Demo ceiling until an SMS provider contract sets the real budget. */
const GLOBAL_SEND_MAX = 200;
const VERIFY_MAX = 5;
const SEND_TTL_SEC = 3600;
const VERIFY_TTL_SEC = 900;
const REFRESH_TTL_SEC = 7 * 24 * 3600;

/**
 * Server-driven OTP policy (Swiggy parity): the client renders the countdown
 * and never decides length/expiry itself.
 */
export const OTP_POLICY = {
  otpLength: 6,
  expiresIn: OTP_TTL_SEC,
  resendAfter: 60,
} as const;

/**
 * Canonical phone identity (E.164, India default +91). Two equivalent inputs
 * (`9876543210`, `+919876543210`) resolve to one identity everywhere: Redis
 * OTP keys, rate-limit counters, DB lookup and account creation.
 */
export function normalizePhone(raw: string): string | null {
  return toPhoneE164(raw.trim());
}

/**
 * Legacy storage variants of a canonical phone: rows written before
 * canonicalization may hold bare digits — buyers historically sent
 * `9876543210`; some clients strip the `+` entirely. Read-compat only —
 * new rows are always written in canonical form. (Security audit, Phase 2:
 * duplicate representations are reported, never auto-merged.)
 */
export function legacyPhoneVariants(canonical: string): string[] {
  if (!canonical.startsWith('+')) return [];
  if (canonical.startsWith('+91')) return [canonical.slice(3), canonical.slice(1)];
  return [canonical.slice(1)];
}

/** Redis key namespaces (rate-limit counters, one per phone). */
export const otpSendKey = (phone: string): string => `faltu:auth:otp:send:${phone}`;
export const otpGlobalSendKey = (): string => 'faltu:auth:otp:send:global';
export const otpResendKey = (phone: string): string => `faltu:auth:otp:resend:${phone}`;
export const otpVerifyKey = (phone: string): string => `faltu:auth:otp:verify:${phone}`;
export const otpChallengeKey = (phone: string): string => `faltu:auth:otp:${phone}`;

/**
 * OTP storage: HMAC-SHA256 keyed by OTP_HMAC_SECRET. Unsalted SHA-256 over a
 * 6-digit code is offline-crackable from a Redis dump (~1M hashes/phone);
 * the keyed digest is not. Secret-failure throws — no insecure fallback.
 */
export function hashOtp(phone: string, code: string): string {
  return createHmac('sha256', otpHmacSecret()).update(`${phone}:${code}`).digest('hex');
}

/**
 * Atomic single-use consume (Redis runs the script alone — no interleaving):
 *   0 = no challenge (missing/expired)
 *   1 = digest mismatch (wrong code — challenge stays for remaining attempts)
 *   2 = digest match, challenge deleted (consumed once, never reusable)
 */
export const OTP_CONSUME_SCRIPT = `
local stored = redis.call('GET', KEYS[1])
if not stored then return 0 end
if stored ~= ARGV[1] then return 1 end
redis.call('DEL', KEYS[1])
return 2
`;

export const OTP_CONSUMED = 2;

export async function issueOtp(kv: { set: (k: string, v: string, ttlSec: number) => Promise<unknown> }, phone: string): Promise<string> {
  const code = String(randomInt(0, 10 ** OTP_POLICY.otpLength)).padStart(OTP_POLICY.otpLength, '0');
  await kv.set(otpChallengeKey(phone), hashOtp(phone, code), OTP_TTL_SEC);
  return code;
}

export async function checkOtp(
  kv: { eval: (script: string, numKeys: number, ...args: (string | number)[]) => Promise<unknown> },
  phone: string,
  code: string,
): Promise<boolean> {
  // Coerced / strict-equality by design: any non-2 result (Redis error shape,
  // string reply) is a failed verification, never an accidental success.
  const result = Number(await kv.eval(OTP_CONSUME_SCRIPT, 1, otpChallengeKey(phone), hashOtp(phone, code)));
  return result === OTP_CONSUMED;
}

export async function bumpPhoneLimit(kv: { incr: (k: string) => Promise<number>; expire: (k: string, ttlSec: number) => Promise<unknown>; ttl?: (k: string) => Promise<number> }, key: string, max: number, ttlSec: number): Promise<boolean> {
  const n = await kv.incr(key);
  // Start the fixed window only once. Refreshing EXPIRE on every request lets
  // a sustained sender keep the global bucket exhausted indefinitely.
  if (n === 1) await kv.expire(key, ttlSec);
  // Legacy keys may predate the fixed-window implementation. Repair only a
  // missing TTL; never extend an active window on subsequent increments.
  else if (kv.ttl && (await kv.ttl(key)) < 0) await kv.expire(key, ttlSec);
  return n <= max;
}

export async function issueRefreshToken(
  kv: { set: (k: string, v: string, ttlSec: number) => Promise<unknown> },
  userId: string,
  jti: string | undefined,
  role: string,
): Promise<string> {
  const token = randomBytes(32).toString('hex');
  // Bind the refresh credential to the role at issuance. A later database
  // role change must not let this credential mint a session with new rights.
  // Empty jti keeps a stable delimiter layout for callers without a family id.
  await kv.set(refreshKey(token), `${userId}:${jti ?? ''}:${role}`, REFRESH_TTL_SEC);
  return token;
}

/**
 * Atomic refresh-token consume. Redis runs this alone — validity, session
 * revocation and consumption are one indivisible transition:
 *   result == ''       no row (missing/expired) OR the row's session id is on
 *                      the revocation deny-list — the row is consumed either
 *                      way and the caller must fail closed (no successor)
 *   result == <value>  the (now deleted) row: 'userId:jti:role' for current
 *                      credentials, or an older role-less row that the route
 *                      rejects and requires the user to re-authenticate
 * A returned value cannot resurrect anything: its row is already gone.
 */
export const REFRESH_CONSUME_SCRIPT = `
local stored = redis.call('GET', KEYS[1])
if not stored then return '' end
local sep = string.find(stored, ':')
local secondSep = sep and string.find(stored, ':', sep + 1)
local jti = nil
if sep then
  if secondSep then
    jti = string.sub(stored, sep + 1, secondSep - 1)
  else
    -- Legacy userId:jti rows remain revocable during the seven-day drain.
    jti = string.sub(stored, sep + 1)
  end
end
if jti and jti ~= '' and redis.call('EXISTS', ARGV[1] .. jti) == 1 then
  redis.call('DEL', KEYS[1])
  return ''
end
redis.call('DEL', KEYS[1])
return stored
`;

export const refreshKey = (token: string): string => `faltu:auth:refresh:${token}`;

export async function verifyRefreshToken(
  kv: { eval: (script: string, numKeys: number, ...args: (string | number)[]) => Promise<unknown> },
  token: string,
): Promise<{ userId: string; jti?: string; role?: string } | null> {
  const raw = await kv.eval(REFRESH_CONSUME_SCRIPT, 1, refreshKey(token), REVOKED_PREFIX);
  // Strict coercion by design: a non-string reply (number, buffer, nil) can
  // only be a consumed credential or a malformed Redis result — fail closed.
  const stored = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
  if (!stored) return null;
  const firstSep = stored.indexOf(':');
  if (firstSep === -1) return { userId: stored }; // Legacy: no family or issuance role.
  const secondSep = stored.indexOf(':', firstSep + 1);
  if (secondSep === -1) {
    // Legacy userId:jti credentials do not carry an issuance role. The route
    // rejects them and requires OTP re-authentication rather than guessing.
    return { userId: stored.slice(0, firstSep), jti: stored.slice(firstSep + 1) };
  }
  return {
    userId: stored.slice(0, firstSep),
    jti: stored.slice(firstSep + 1, secondSep) || undefined,
    role: stored.slice(secondSep + 1) || undefined,
  };
}

/** A refresh is permitted only when its issuance role is still authoritative. */
export function refreshRoleMatches(issuedRole: string | undefined, currentRole: string): boolean {
  return typeof issuedRole === 'string' && issuedRole.length > 0 && issuedRole === currentRole;
}

export const OTP_LIMITS = { SEND_MAX, VERIFY_MAX, SEND_TTL_SEC, VERIFY_TTL_SEC, REFRESH_TTL_SEC, GLOBAL_SEND_MAX };

/** Dev-login is restricted to explicitly enabled local development. */
export function devLoginEnabled(nodeEnv: string | undefined, flag: string | undefined): boolean {
  return nodeEnv === 'development' && flag === '1';
}

/** Client may name at most this many acceptable roles. It never grants one. */
const ACCEPT_ROLE_CAP = 4;

export type OtpIdentityDecision = 'create-buyer' | 'sign-in' | 'role-mismatch' | 'disabled';

export type StaffAssignmentState =
  | { state: 'skip' }
  | { state: 'active'; storeId: string }
  | { state: 'disabled' }
  | { state: 'unassigned' };

/** Strip anything that is not a role token before it is compared or echoed. */
export function sanitizeRole(raw: string | undefined): string {
  return (raw ?? '').replace(/[^a-z-]/gi, '').slice(0, 32);
}

/**
 * Roles this login will accept. `acceptRoles` is a constraint, not a grant.
 * Omitted → the single `role` hint, defaulting to buyer (public sign-up).
 */
export function acceptedRoles(role: string | undefined, acceptRoles: unknown): string[] {
  const fromList = Array.isArray(acceptRoles)
    ? acceptRoles.map((r) => sanitizeRole(String(r))).filter(Boolean).slice(0, ACCEPT_ROLE_CAP)
    : [];
  if (fromList.length > 0) return fromList;
  return [sanitizeRole(role) || 'buyer'];
}

/**
 * Whether verify may create a buyer. A staff/admin hint for an unknown phone
 * must not insert a buyer row — User.role is one role per phone, so that insert
 * would lock the number out of the role they were trying to use.
 */
export function decideOtpIdentity(
  accept: string[],
  existing: { role: string; deletedAt?: Date | null } | null,
): OtpIdentityDecision {
  if (existing?.deletedAt) return 'disabled';
  if (!existing) {
    return accept.length === 1 && accept[0] === 'buyer' ? 'create-buyer' : 'role-mismatch';
  }
  if (!accept.includes(existing.role)) return 'role-mismatch';
  return 'sign-in';
}

/** Active Staff row wins. Inactive-only is disabled. No rows is unassigned. */
export function classifyStaffAssignment(
  role: string,
  rows: { storeId: string; active: boolean }[],
): StaffAssignmentState {
  if (!STORE_SCOPED_ROLES.has(role)) return { state: 'skip' };
  const active = rows.find((r) => r.active && r.storeId);
  if (active) return { state: 'active', storeId: active.storeId };
  if (rows.length > 0) return { state: 'disabled' };
  return { state: 'unassigned' };
}


/** Store-scoped identities must have an active persisted Staff assignment. */
export function staffAssignmentAllowsAuthentication(role: string, assignment: StaffAssignmentState): boolean {
  return !STORE_SCOPED_ROLES.has(role) || assignment.state === 'active';
}
