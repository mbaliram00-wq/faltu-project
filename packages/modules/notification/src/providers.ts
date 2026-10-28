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

/**
 * Token-type detection (Stage 1 W9). Expo push tokens are bracketed
 * (`ExponentPushToken[...]` / `ExpoPushToken[...]`); FCM registration tokens
 * are long opaque strings. Used to reject an incompatible provider/token
 * combination instead of silently sending a token to the wrong service.
 */
export function isExpoPushToken(token: string): boolean {
  return /^ExponentPushToken\[.+/i.test(token) || /^ExpoPushToken\[.+/i.test(token);
}

export function isFcmRegistrationToken(token: string): boolean {
  // FCM tokens are long (>50 chars) opaque strings without brackets.
  return !isExpoPushToken(token) && token.length >= 50;
}

/**
 * Validate that a token is compatible with the selected provider kind.
 * Returns null on success, or an error string on mismatch.
 */
export function validateTokenType(
  token: string,
  providerKind: 'expo' | 'fcm',
): string | null {
  if (providerKind === 'expo' && !isExpoPushToken(token)) {
    return 'incompatible_token_type: expected Expo push token, got FCM-shaped token';
  }
  if (providerKind === 'fcm' && isExpoPushToken(token)) {
    return 'incompatible_token_type: expected FCM registration token, got Expo push token';
  }
  return null;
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
        const typeErr = validateTokenType(token, 'fcm');
        if (typeErr) {
          return { channel: 'push', ok: false, error: typeErr };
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
 * Expo push provider (EXPO PUSH SERVICE.md). Sends Expo push tokens through
 * https://exp.host/--/api/v2/push/send — the compatible sender for the buyer
 * app's expo-notifications tokens. FCM HTTP v1 is NOT used here: Expo tokens
 * are not FCM registration tokens, and sending one to FCM fails with
 * "InvalidRegistration".
 *
 * Authentication: Expo push access tokens are OPTIONAL. When EXPO_ACCESS_TOKEN is
 * set, it is sent as `Authorization: Bearer <token>` (recommended for
 * production — prevents token abuse). When unset, anonymous sends work but are
 * rate-limited and not recommended for production.
 *
 * Ticket errors:
 *   - "DeviceNotRegistered" / "InvalidCredentials" → permanent (token dead)
 *   - "MessageTooBig" / "MessageRateExceeded" → permanent or retryable
 *   - network error / 429 / 5xx → retryable (handled by deliverChannels)
 *
 * Receipts: Expo returns a ticket id on success. Receipt retrieval
 * (https://exp.host/--/api/v2/push/getReceipts) is the caller's responsibility
 * — this provider returns the ticket id in the result so the caller can poll
 * receipts later. We do not block on receipts (they arrive asynchronously).
 */
export interface ExpoPushOpts {
  /** Expo push access token (optional — anonymous sends work but are rate-limited). */
  accessToken?: string;
  /** Injectable fetch (tests). */
  fetchImpl?: typeof fetch;
  /** Default registration token when a user mapping is absent (dev/mock). */
  deviceToken?: string;
  /** Resolve user → Expo push token (missing → deviceToken fallback). */
  getDeviceToken?: (userId: string) => Promise<string | null>;
  /**
   * Expo said the registration token is dead (DeviceNotRegistered) — drop the
   * mapping so the next push does not keep failing on it forever.
   */
  onTokenInvalid?: (userId: string, token: string) => Promise<void>;
}

export function expoPushProvider(opts: ExpoPushOpts = {}): ChannelProvider {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const getToken = opts.getDeviceToken ?? (async () => opts.deviceToken ?? null);
  const expoUrl = 'https://exp.host/--/api/v2/push/send';
  return {
    channel: 'push',
    async send({ userId, title, body, data, priority }) {
      try {
        const token = await getToken(userId);
        if (!token) {
          return { channel: 'push', ok: false, error: 'no_device_token' };
        }
        const typeErr = validateTokenType(token, 'expo');
        if (typeErr) {
          return { channel: 'push', ok: false, error: typeErr };
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (opts.accessToken) headers['Authorization'] = `Bearer ${opts.accessToken}`;
        const msgRes = await fetchImpl(expoUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            to: token,
            title,
            body,
            data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
            priority: priority === 'high' ? 'high' : 'default',
            sound: 'default',
          }),
        });
        if (!msgRes.ok) {
          return { channel: 'push', ok: false, error: `expo ${msgRes.status}` };
        }
        const raw = (await msgRes.json().catch(() => null)) as {
          data?: { status?: string; id?: string; message?: string; details?: { error?: string } };
        } | null;
        const ticket = raw?.data;
        if (!ticket) {
          return { channel: 'push', ok: false, error: 'expo_no_ticket' };
        }
        if (ticket.status === 'error') {
          const errorCode = ticket.details?.error ?? '';
          if (errorCode === 'DeviceNotRegistered' || errorCode === 'InvalidCredentials') {
            await opts.onTokenInvalid?.(userId, token);
            return { channel: 'push', ok: false, error: `expo_${errorCode}` };
          }
          // MessageTooBig, MessageRateExceeded → permanent (no retry)
          if (errorCode === 'MessageTooBig' || errorCode === 'MessageRateExceeded') {
            return { channel: 'push', ok: false, error: `expo_${errorCode}` };
          }
          return { channel: 'push', ok: false, error: `expo_${ticket.message ?? 'unknown'}` };
        }
        // status === 'ok' — ticket id returned for receipt polling
        return { channel: 'push', ok: true, error: ticket.id ? `ticket:${ticket.id}` : undefined };
      } catch (err) {
        return { channel: 'push', ok: false, error: String(err) };
      }
    },
  };
}

/**
 * Smart push provider (Stage 1 W11). Routes each device token to its compatible
 * sender instead of relying on a single global provider — an Expo token sent
 * through FCM fails with "InvalidRegistration", and an FCM token sent through
 * Expo fails with "DeviceNotRegistered".
 *
 * Holds both an Expo provider and an FCM provider (whichever are configured).
 * On send(), resolves the user's token, determines its type, and delegates to
 * the compatible provider. If no compatible provider is configured, returns an
 * error without hitting the network.
 */
export interface SmartPushOpts {
  expo?: ExpoPushOpts;
  fcm?: FcmPushOpts;
  /** Injectable fetch (tests) — forwarded to both providers. */
  fetchImpl?: typeof fetch;
  /** Default registration token when a user mapping is absent (dev/mock). */
  deviceToken?: string;
  /** Resolve user → device token (missing → deviceToken fallback). */
  getDeviceToken?: (userId: string) => Promise<string | null>;
  /** FCM said a registration token is dead — drop the mapping. */
  onTokenInvalid?: (userId: string, token: string) => Promise<void>;
}

export function smartPushProvider(opts: SmartPushOpts = {}): ChannelProvider {
  const expo = opts.expo ? expoPushProvider({ ...opts.expo, fetchImpl: opts.fetchImpl ?? opts.expo.fetchImpl, deviceToken: opts.deviceToken ?? opts.expo.deviceToken, getDeviceToken: opts.getDeviceToken ?? opts.expo.getDeviceToken, onTokenInvalid: opts.onTokenInvalid ?? opts.expo.onTokenInvalid }) : null;
  const fcm = opts.fcm ? fcmPushProvider({ ...opts.fcm, fetchImpl: opts.fetchImpl ?? opts.fcm.fetchImpl, deviceToken: opts.deviceToken ?? opts.fcm.deviceToken, getDeviceToken: opts.getDeviceToken ?? opts.fcm.getDeviceToken, onTokenInvalid: opts.onTokenInvalid ?? opts.fcm.onTokenInvalid }) : null;
  const getToken = opts.getDeviceToken ?? (async () => opts.deviceToken ?? null);
  return {
    channel: 'push',
    async send(input) {
      const token = await getToken(input.userId);
      if (!token) {
        return { channel: 'push', ok: false, error: 'no_device_token' };
      }
      if (isExpoPushToken(token)) {
        if (!expo) {
          return { channel: 'push', ok: false, error: 'no_expo_provider_configured' };
        }
        return expo.send(input);
      }
      if (isFcmRegistrationToken(token)) {
        if (!fcm) {
          return { channel: 'push', ok: false, error: 'no_fcm_provider_configured' };
        }
        return fcm.send(input);
      }
      // Unknown token type — try Expo first (more permissive), then FCM
      if (expo) return expo.send(input);
      if (fcm) return fcm.send(input);
      return { channel: 'push', ok: false, error: 'no_push_provider_configured' };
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

/**
 * Console fallback — logs the payload (dev default when no provider wired).
 *
 * In production (NODE_ENV=production) a console-only push send is NOT a
 * success: returning ok:true would let a missing provider configuration
 * masquerade as delivered. The push channel returns ok:false with a clear
 * error so the gap is observable instead of silent.
 */
export function consoleChannelProvider(
  channel: 'push' | 'sms' | 'email',
  opts: { production?: boolean } = {},
): ChannelProvider {
  const production = opts.production ?? (process.env['NODE_ENV'] === 'production');
  return {
    channel,
    async send({ title, body }) {
      // Redacted: never print notification title/body (PII) to stdout.
      console.log(`[${channel}] (redacted notification)`);
      void title; void body;
      if (channel === 'push' && production) {
        return { channel, ok: false, error: 'push_not_configured' };
      }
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
  // Provider selection is EXPLICIT: Expo push takes precedence when configured,
  // because the buyer app registers Expo push tokens (expo-notifications) and
  // Expo tokens are NOT FCM registration tokens — sending one to FCM fails with
  // "InvalidRegistration". FCM stays available for native FCM tokens (other
  // clients). Console fallback when neither is configured.
  const expoAccessToken = env['EXPO_ACCESS_TOKEN'];
  const expoEnabled = env['EXPO_PUSH_ENABLED'] === '1' || !!expoAccessToken;
  if (expoEnabled) {
    providers.push(
      expoPushProvider({
        accessToken: expoAccessToken,
        deviceToken: env['PUSH_DEVICE_TOKEN'],
        getDeviceToken: opts.getDeviceToken,
        onTokenInvalid: opts.onTokenInvalid,
      }),
    );
  } else {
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
        providers.push(consoleChannelProvider('push', { production: env['NODE_ENV'] === 'production' }));
      }
    } else {
      providers.push(consoleChannelProvider('push', { production: env['NODE_ENV'] === 'production' }));
    }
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

/**
 * Smart channel providers (Stage 1 W11). Configures BOTH Expo and FCM push
 * providers when their credentials are available, and routes each device token
 * to its compatible sender. Use this when the system may store both Expo and
 * native FCM tokens (e.g. buyer app uses Expo, partner app uses FCM).
 */
export function createSmartChannelProviders(
  env: Record<string, string | undefined> = process.env,
  opts: {
    getDeviceToken?: (userId: string) => Promise<string | null>;
    onTokenInvalid?: (userId: string, token: string) => Promise<void>;
  } = {},
): ChannelProvider[] {
  const providers: ChannelProvider[] = [];
  const expoAccessToken = env['EXPO_ACCESS_TOKEN'];
  const expoEnabled = env['EXPO_PUSH_ENABLED'] === '1' || !!expoAccessToken;
  const saRaw = env['FCM_SERVICE_ACCOUNT'];
  let fcmOpts: FcmPushOpts | undefined;
  if (saRaw) {
    try {
      const content = saRaw.startsWith('{') ? saRaw : readFileSync(saRaw, 'utf8');
      const sa = JSON.parse(content) as FcmServiceAccount;
      if (sa.project_id && sa.client_email && sa.private_key) {
        fcmOpts = {
          serviceAccount: sa,
          deviceToken: env['PUSH_DEVICE_TOKEN'],
          getDeviceToken: opts.getDeviceToken,
          onTokenInvalid: opts.onTokenInvalid,
        };
      }
    } catch {
      // FCM disabled — smart provider will use Expo only
    }
  }
  const expoOpts: ExpoPushOpts | undefined = expoEnabled
    ? {
        accessToken: expoAccessToken,
        deviceToken: env['PUSH_DEVICE_TOKEN'],
        getDeviceToken: opts.getDeviceToken,
        onTokenInvalid: opts.onTokenInvalid,
      }
    : undefined;

  if (expoOpts || fcmOpts) {
    providers.push(
      smartPushProvider({
        expo: expoOpts,
        fcm: fcmOpts,
        getDeviceToken: opts.getDeviceToken,
        onTokenInvalid: opts.onTokenInvalid,
      }),
    );
  } else {
    providers.push(consoleChannelProvider('push', { production: env['NODE_ENV'] === 'production' }));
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
