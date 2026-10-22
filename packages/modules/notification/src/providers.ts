/**
 * Outbound channel providers (NOTIFICATIONS.md): push (FCM HTTP v1), SMS and
 * email via generic webhook endpoints, plus console fallbacks. All providers
 * are best-effort — delivery failure never breaks order flows.
 */
import { createPrivateKey, createSign, randomBytes, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';

export interface ChannelSendInput {
  userId: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  /** FCM Android delivery priority ('high' = immediate, e.g. rider dispatch). */
  priority?: 'high';
}

export interface ChannelSendResult {
  channel: 'push' | 'sms' | 'email';
  ok: boolean;
  error?: string;
  /** Total sends when the retry budget kicked in (absent = single attempt). */
  attempts?: number;
}

export interface ChannelProvider {
  channel: 'push' | 'sms' | 'email';
  send(input: ChannelSendInput): Promise<ChannelSendResult>;
}

export interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  /** PEM string, or a pre-parsed KeyObject (tests). */
  private_key: string | KeyObject;
}

/** JWT bearer for FCM HTTP v1 (RS256 over the service-account private key). */
function signJwt(sa: FcmServiceAccount, audience: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: audience,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
      jti: randomBytes(16).toString('hex'),
    }),
  ).toString('base64url');
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const key =
    typeof sa.private_key === 'string' ? createPrivateKey(sa.private_key) : sa.private_key;
  const sig = signer.sign(key as Parameters<typeof signer.sign>[0], 'base64url');
  return `${header}.${payload}.${sig}`;
}

export interface FcmPushOpts {
  serviceAccount: FcmServiceAccount;
  /** Injectable fetch (tests). */
  fetchImpl?: typeof fetch;
  /** Default registration token when a user mapping is absent (dev/mock). */
  deviceToken?: string;
  /** Resolve user → FCM device token (missing → deviceToken fallback). */
  getDeviceToken?: (userId: string) => Promise<string | null>;
  /**
   * FCM says the registration token is dead (UNREGISTERED / expired) — drop
   * the mapping so the next push does not keep failing on it forever.
   */
  onTokenInvalid?: (userId: string, token: string) => Promise<void>;
}

/**
 * Real FCM HTTP v1 client. Bearer minted from the service-account JSON;
 * message targeted at the user's device token (or the configured mock token).
 */
export function fcmPushProvider(opts: FcmPushOpts): ChannelProvider {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const getToken = opts.getDeviceToken ?? (async () => opts.deviceToken ?? null);
  const oauthUrl = 'https://oauth2.googleapis.com/token';
  const fcmUrl = `https://fcm.googleapis.com/v1/projects/${opts.serviceAccount.project_id}/messages:send`;
  return {
    channel: 'push',
    async send({ userId, title, body, data, priority }) {
      try {
        const token = await getToken(userId);
        if (!token) {
          return { channel: 'push', ok: false, error: 'no_device_token' };
        }
        const tokenRes = await fetchImpl(oauthUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: signJwt(opts.serviceAccount, fcmUrl),
          }),
        });
        if (!tokenRes.ok) {
          return { channel: 'push', ok: false, error: `token ${tokenRes.status}` };
        }
        const { access_token: accessToken } = (await tokenRes.json()) as {
          access_token?: string;
        };
        if (!accessToken) return { channel: 'push', ok: false, error: 'no_access_token' };
        const msgRes = await fetchImpl(fcmUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            message: {
              token,
              notification: { title, body },
              data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
              ...(priority ? { android: { priority } } : {}),
            },
          }),
        });
        if (!msgRes.ok) {
          // FCM v1 error body: { error: { status, details[] } } — an expired
          // device token must not stay registered forever.
          const raw = (await msgRes.json().catch(() => null)) as {
            error?: {
              status?: string;
              details?: [{ errorCode?: string } & Record<string, unknown>];
            };
          } | null;
          const status = raw?.error?.status ?? '';
          const errorCode =
            raw?.error?.details?.find((d) => d && typeof d === 'object' && 'errorCode' in d)?.errorCode ?? '';
          if (status === 'UNREGISTERED' || errorCode === 'messaging/registration-token-not-registered') {
            await opts.onTokenInvalid?.(userId, token);
            return { channel: 'push', ok: false, error: 'unregistered_token' };
          }
          return { channel: 'push', ok: false, error: `fcm ${msgRes.status}` };
        }
        return { channel: 'push', ok: true };
      } catch (err) {
        return { channel: 'push', ok: false, error: String(err) };
      }
    },
  };
}

/**
 * Generic channel via a webhook endpoint (SMS gateway / email provider of
 * choice). POSTs `{ to, title, body, data }` JSON; ok on 2xx.
 */
export function webhookChannelProvider(
  channel: 'sms' | 'email',
  url: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): ChannelProvider {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 3000;
  return {
    channel,
    async send({ userId, title, body, data }) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const res = await fetchImpl(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: userId, title, body, data }),
            signal: ctrl.signal,
          });
          if (!res.ok) return { channel, ok: false, error: `${channel} ${res.status}` };
          return { channel, ok: true };
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        return { channel, ok: false, error: String(err) };
      }
    },
  };
}

/** Console fallback — logs the payload (dev default when no provider wired). */
export function consoleChannelProvider(channel: 'push' | 'sms' | 'email'): ChannelProvider {
  return {
    channel,
    async send({ title, body }) {
      console.log(`[${channel}] ${title}: ${body}`);
      return { channel, ok: true };
    },
  };
}

/** SETNX-backed dedupe store (Redis in prod; memory in tests). */
export interface DedupeKv {
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
}

/**
 * One bounded retry for transient channel failures (network drop, 5xx, 429) —
 * permanent errors (401, 404, unregistered token) replay the same doom, so
 * they are never retried. Backoff is linear (`delayMs * attempt number`).
 */
export interface DeliverRetry {
  /** Extra attempts after the first (default 0 = send once, as before). */
  attempts?: number;
  /** First backoff base in ms (default 500; attempt N waits delayMs*N). */
  delayMs?: number;
  /** Injectable sleep (tests pass immediate). */
  sleep?: (ms: number) => Promise<void>;
}

function isTransientSendError(r: ChannelSendResult): boolean {
  const e = r.error ?? '';
  return /\b(5\d\d|429)\b|\bECONN\b|ECONNREFUSED|ENOTFOUND|failed to fetch|fetch failed|aborterror/i.test(e);
}

const defaultSleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

/**
 * Quiet-hours check (NOTIFICATION preferences, NOTIFICATIONS.md §4).
 * `start`/`end` are "HH:MM" wall-clock in the given IANA timezone.
 * Rules: equal times = no quiet window; start < end = within [start, end);
 * start > end = overnight window wrapping midnight.
 */
export function isQuietHour(
  start: string | null,
  end: string | null,
  timezone: string,
  now: Date = new Date(),
): boolean {
  if (!start || !end) return false;
  const [sh = NaN, sm = NaN] = start.split(':').map((s) => Number(s));
  const [eh = NaN, em = NaN] = end.split(':').map((s) => Number(s));
  if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) {
    return false;
  }
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const [h = NaN, m = NaN] = fmt.format(now).split(':').map((s) => Number(s));
  const t = h * 60 + m;
  const s = sh * 60 + sm;
  const e = eh * 60 + em;
  if (s === e) return false;
  if (s < e) return t >= s && t < e;
  return t >= s || t < e; // overnight
}

/**
 * Preference filter: drop channels the user disabled + all when in quiet
 * hours (NOTIFICATIONS.md §4). Pure — prefs resolved by the caller.
 */
export function filterChannelsFor(
  providers: ChannelProvider[],
  prefs: { channels: Record<string, boolean>; quietStart: string | null; quietEnd: string | null; timezone: string },
  now: Date = new Date(),
): ChannelProvider[] {
  if (isQuietHour(prefs.quietStart, prefs.quietEnd, prefs.timezone, now)) return [];
  return providers.filter((p) => prefs.channels[p.channel] !== false);
}

/**
 * Best-effort fan-out of a notification across all configured channels.
 * Never throws — the durable in-app inbox is the source of truth.
 * Optional dedupe: `dedupe.key` marked delivered via SETNX before any send —
 * a duplicate call for the same notification id is skipped entirely
 * (duplicate ORDER_STATUS events cannot double-push).
 */
export async function deliverChannels(
  input: ChannelSendInput,
  providers: ChannelProvider[] = [],
  dedupe?: { key: string; kv: DedupeKv },
  retry?: DeliverRetry,
): Promise<ChannelSendResult[]> {
  if (dedupe) {
    const claimed = await dedupe.kv.setNx(
      `faltu:notif:delivered:${dedupe.key}`,
      '1',
      24 * 3600,
    );
    if (!claimed) return [];
  }
  const maxExtra = Math.min(Math.max(retry?.attempts ?? 0, 0), 3);
  const sleep = retry?.sleep ?? defaultSleep;
  const delayMs = retry?.delayMs ?? 500;
  const results: ChannelSendResult[] = [];
  for (const p of providers) {
    let extra = 0;
    let res: ChannelSendResult;
    try {
      res = await p.send(input);
    } catch (err) {
      res = { channel: p.channel, ok: false, error: String(err) };
    }
    while (!res.ok && extra < maxExtra && isTransientSendError(res)) {
      extra++;
      await sleep(delayMs * extra);
      try {
        res = await p.send(input);
      } catch (err) {
        res = { channel: p.channel, ok: false, error: String(err) };
      }
    }
    results.push(extra > 0 ? { ...res, attempts: 1 + extra } : res);
  }
  return results;
}

/**
 * Env-driven provider set for the monolith:
 * - push: FCM_SERVICE_ACCOUNT (JSON path or inline) → real FCM client; else console.
 * - sms: SMS_WEBHOOK_URL → webhook; else console.
 * - email: EMAIL_WEBHOOK_URL → webhook; else console.
 * PUSH_DEVICE_TOKEN (mock device) optional for push tests.
 */
export function createChannelProviders(
  env: Record<string, string | undefined> = process.env,
  opts: {
    getDeviceToken?: (userId: string) => Promise<string | null>;
    /** FCM said a registration token is dead — drop the mapping (store.ts). */
    onTokenInvalid?: (userId: string, token: string) => Promise<void>;
  } = {},
): ChannelProvider[] {
  const providers: ChannelProvider[] = [];
  const saRaw = env['FCM_SERVICE_ACCOUNT'];
  if (saRaw) {
    let sa: FcmServiceAccount;
    try {
      const content = saRaw.startsWith('{') ? saRaw : readFileSync(saRaw, 'utf8');
      sa = JSON.parse(content) as FcmServiceAccount;
      if (!sa.project_id || !sa.client_email || !sa.private_key) {
        throw new Error('FCM_SERVICE_ACCOUNT missing project_id/client_email/private_key');
      }
      providers.push(
        fcmPushProvider({
          serviceAccount: sa,
          deviceToken: env['PUSH_DEVICE_TOKEN'],
          getDeviceToken: opts.getDeviceToken,
          onTokenInvalid: opts.onTokenInvalid,
        }),
      );
    } catch (err) {
      console.warn(`[notifications] FCM disabled: ${String(err)}`);
      providers.push(consoleChannelProvider('push'));
    }
  } else {
    providers.push(consoleChannelProvider('push'));
  }
  providers.push(
    env['SMS_WEBHOOK_URL']
      ? webhookChannelProvider('sms', env['SMS_WEBHOOK_URL'])
      : consoleChannelProvider('sms'),
  );
  providers.push(
    env['EMAIL_WEBHOOK_URL']
      ? webhookChannelProvider('email', env['EMAIL_WEBHOOK_URL'])
      : consoleChannelProvider('email'),
  );
  return providers;
}
