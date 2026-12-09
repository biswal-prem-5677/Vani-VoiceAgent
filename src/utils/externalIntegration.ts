import { IST_OFFSET_MS, resolveClinicSlot } from './slotTime.ts';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { AppointmentRecord, TenantConfig } from '../types/index.ts';

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

export interface WebhookValidationResult {
  valid: boolean;
  reason?: string;
  normalizedUrl?: string;
  /** Addresses that passed validation. Delivery connects to these directly so DNS cannot change between check and use. */
  pinnedAddresses?: PinnedAddress[];
}

const PRIVATE_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /^localhost\.localdomain$/i,
  /\.(?:internal|local|localhost|arpa)$/i,
  /\.(?:nip\.io|sslip\.io|xip\.io|localtest\.me)$/i,
  /^127\.\d+\.\d+\.\d+$/,
  /^10\.\d+\.\d+\.\d+$/,
  /^192\.168\.\d+\.\d+$/,
  /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/,
  /^169\.254\.\d+\.\d+$/,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^fc00:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
  /^metadata\.google\.internal$/i,
];

/** Expand an IPv6 address (including `::` and embedded dotted IPv4) into eight 16-bit groups. */
function expandIpv6(ip: string): number[] | null {
  let text = ip.toLowerCase();
  const dotted = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (dotted) {
    const v4 = dotted[1].split('.').map(Number);
    if (v4.some(n => n > 255)) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    text = `${text.slice(0, -dotted[1].length)}${hi}:${lo}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail].map(g => parseInt(g || '0', 16));
  return groups.length === 8 && groups.every(g => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

function groupsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/**
 * True when an address must never be contacted by outbound webhooks: loopback, private, link-local,
 * CGNAT, multicast, documentation, and every IPv6 form that can embed or translate to such an IPv4 address
 * (IPv4-mapped, IPv4-compatible, NAT64, 6to4, Teredo).
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const clean = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!clean) return true;

  if (net.isIPv4(clean)) {
    const [a, b, c] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local and cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24 and TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast and reserved
    return false;
  }

  if (!net.isIPv6(clean)) return true;
  const g = expandIpv6(clean);
  if (!g) return true;

  if (g.slice(0, 6).every(x => x === 0)) return true; // ::, ::1 and the deprecated IPv4-compatible range ::/96
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return isBlockedIpAddress(groupsToIpv4(g[6], g[7])); // IPv4-mapped
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    if (g[2] === 1) return true; // 64:ff9b:1::/48 local-use NAT64
    if (g.slice(2, 6).every(x => x === 0)) return isBlockedIpAddress(groupsToIpv4(g[6], g[7])); // NAT64
    return true;
  }
  if (g[0] === 0x2002) return isBlockedIpAddress(groupsToIpv4(g[1], g[2])); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // discard-only
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true; // deprecated site-local fec0::/10
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

/**
 * Synchronous URL validation against SSRF targets.
 * Blocks loopback, RFC-1918 private networks, link-local, special-use IETF/TEST-NET blocks,
 * `.internal`/`.local` suffixes (after stripping trailing dots), and cloud metadata endpoints
 * unless allowLocal is explicitly enabled (for controlled integration testing).
 */
export function validateOutboundWebhookUrl(
  rawUrl: string,
  allowLocal = false
): WebhookValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Webhook URL is empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Malformed webhook URL.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded credentials in webhook URLs are not allowed.' };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'https:' && !(allowLocal && protocol === 'http:')) {
    return {
      valid: false,
      reason: 'Outbound webhooks require HTTPS in production.',
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!hostname) {
    return { valid: false, reason: 'Webhook URL hostname is missing.' };
  }

  if (!allowLocal) {
    if (net.isIP(hostname) && isBlockedIpAddress(hostname)) {
      return {
        valid: false,
        reason: `Blocked private or internal IP "${hostname}" for SSRF protection.`,
      };
    }
    if (PRIVATE_HOST_PATTERNS.some(re => re.test(hostname))) {
      return {
        valid: false,
        reason: `Blocked private or internal host "${hostname}" for SSRF protection.`,
      };
    }
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Resolves and validates the webhook host once, and returns the validated addresses so delivery can
 * connect to exactly those (see `postJsonToPinnedAddress`). This closes the DNS-rebinding window.
 */
export async function resolveAndValidateOutboundWebhookUrl(
  rawUrl: string,
  allowLocal = false
): Promise<WebhookValidationResult> {
  const basic = validateOutboundWebhookUrl(rawUrl, allowLocal);
  if (!basic.valid || !basic.normalizedUrl) {
    return basic;
  }

  const parsed = new URL(basic.normalizedUrl);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');

  if (net.isIP(hostname)) {
    if (!allowLocal && isBlockedIpAddress(hostname)) {
      return { valid: false, reason: `Blocked private IP "${hostname}" for SSRF protection.` };
    }
    return { ...basic, pinnedAddresses: [{ address: hostname, family: net.isIPv6(hostname) ? 6 : 4 }] };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { valid: false, reason: `Could not resolve webhook host "${hostname}".` };
    }
    if (!allowLocal) {
      for (const rec of records) {
        if (isBlockedIpAddress(rec.address)) {
          return {
            valid: false,
            reason: `Webhook host "${hostname}" resolved to blocked internal IP (${rec.address}).`,
          };
        }
      }
    }
    return {
      ...basic,
      pinnedAddresses: records.map(r => ({ address: r.address, family: (r.family === 6 ? 6 : 4) as 4 | 6 })),
    };
  } catch {
    return { valid: false, reason: `DNS resolution failed for webhook host "${hostname}".` };
  }
}

/**
 * POST a JSON body while connecting only to a pre-validated address. The hostname still drives the Host header
 * and TLS server name, but DNS is never consulted again, so a host that changes its DNS answer between validation
 * and delivery (DNS rebinding) cannot redirect the request to an internal address. Redirects are never followed.
 */
function postJsonToPinnedAddress(
  targetUrl: string,
  pinned: PinnedAddress,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number
): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = new URL(targetUrl);
    const transport = url.protocol === 'https:' ? https : http;
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: { ...headers, 'Content-Length': String(Buffer.byteLength(body)) },
        servername: net.isIP(hostname) ? undefined : hostname,
        signal: AbortSignal.timeout(timeoutMs),
        lookup: (_host: string, options: any, callback: any) => {
          if (options && options.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
          else callback(null, pinned.address, pinned.family);
        },
      } as http.RequestOptions,
      response => {
        response.resume();
        response.on('end', () => resolve(response.statusCode || 0));
        response.on('error', reject);
      }
    );
    request.on('error', reject);
    request.write(body);
    request.end();
  });
}

function deriveAesKey(masterSecret: string): Buffer {
  return crypto.createHash('sha256').update(`vanivoice-aes:${masterSecret}`, 'utf8').digest();
}

export function encryptSecretAtRest(plaintext: string, masterSecret: string): string {
  const clean = (plaintext || '').trim();
  if (!clean || clean.startsWith('enc:v1:')) return clean;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveAesKey(masterSecret), iv);
  const ciphertext = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

export interface DecryptedSecret {
  value: string;
  /** Index of the key that worked, or -1 when the stored value was plaintext (legacy, not yet encrypted). */
  keyIndex: number;
}

/**
 * Try each master secret in order (preferred key first, legacy keys after).
 * Returns null when the value is encrypted but no key can open it, so callers can fail loudly
 * instead of silently continuing with an empty secret.
 */
export function decryptSecretAtRestWithKeys(storedValue: string | undefined, masterSecrets: readonly string[]): DecryptedSecret | null {
  const clean = (storedValue || '').trim();
  if (!clean) return { value: '', keyIndex: -1 };
  if (!clean.startsWith('enc:v1:')) return { value: clean, keyIndex: -1 };
  for (let i = 0; i < masterSecrets.length; i += 1) {
    if (!masterSecrets[i]) continue;
    const opened = decryptSecretAtRest(clean, masterSecrets[i]);
    if (opened) return { value: opened, keyIndex: i };
  }
  return null;
}

export function decryptSecretAtRest(storedValue: string | undefined, masterSecret: string): string {
  const clean = (storedValue || '').trim();
  if (!clean) return '';
  if (!clean.startsWith('enc:v1:')) return clean;
  const parts = clean.split(':');
  if (parts.length !== 5) return '';
  try {
    const iv = Buffer.from(parts[2], 'base64url');
    const tag = Buffer.from(parts[3], 'base64url');
    const ciphertext = Buffer.from(parts[4], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveAesKey(masterSecret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/**
 * Computes a Stripe-style HMAC-SHA256 webhook signature header (`t=<ts>,v1=<hex>`).
 */
export function signWebhookPayload(
  secret: string,
  timestampSec: number,
  rawBody: string
): string {
  const signedContent = `${timestampSec}.${rawBody}`;
  const digest = crypto.createHmac('sha256', secret).update(signedContent, 'utf8').digest('hex');
  return `t=${timestampSec},v1=${digest}`;
}

export function verifyWebhookSignature(
  secret: string,
  signatureHeader: string,
  rawBody: string,
  maxAgeSeconds = 300
): boolean {
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/.exec((signatureHeader || '').trim());
  if (!match) return false;
  const ts = Number(match[1]);
  if (Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - ts) > maxAgeSeconds) {
      return false;
    }
  }
  const expected = signWebhookPayload(secret, ts, rawBody);
  const a = Buffer.from(signatureHeader.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function escapeIcsText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

function parseSlotStartDate(slot: string, createdAtMs: number): Date {
  // Resolve against the booking time with the same rules the booking path uses (IST, offered times only).
  const resolved = resolveClinicSlot(slot, createdAtMs || Date.now(), { allowPast: true });
  if (resolved.valid && resolved.startMs !== undefined) return new Date(resolved.startMs);

  // Legacy rows whose text no longer parses: fall back to 10:00 IST on the day after creation.
  const ist = new Date((createdAtMs || Date.now()) + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1, 10, 0, 0) - IST_OFFSET_MS);
}

/**
 * Generates an RFC-5545 .ics calendar invite for a confirmed or cancelled clinic appointment.
 */
export function buildCalendarIcs(
  appointment: AppointmentRecord,
  tenant: Pick<TenantConfig, 'name' | 'humanHandoffContact'>
): string {
  const dtStart = parseSlotStartDate(appointment.slot, appointment.createdAt);
  const dtEnd = new Date(dtStart.getTime() + 30 * 60 * 1000);
  const dtStamp = formatIcsUtc(new Date(appointment.createdAt || Date.now()));
  const method = appointment.status === 'cancelled' ? 'CANCEL' : 'REQUEST';
  const status = appointment.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED';

  const summary = escapeIcsText(
    `${tenant.name}: Appointment with ${appointment.doctor} (${appointment.patientName})`
  );
  const description = escapeIcsText(
    `Booking Ref: ${appointment.id}\nDoctor: ${appointment.doctor}\nSlot: ${appointment.slot}\nPatient: ${appointment.patientName}\nSupport Desk: ${tenant.humanHandoffContact.department} (${tenant.humanHandoffContact.phone})`
  );

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VaniVoice AI//Clinic Appointment Ledger//EN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${appointment.id}@vanivoice.local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${formatIcsUtc(dtStart)}`,
    `DTEND:${formatIcsUtc(dtEnd)}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${escapeIcsText(tenant.name)}`,
    `STATUS:${status}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export interface WebhookDispatchInput {
  targetUrl: string;
  signingSecret: string;
  secretHeaderName?: string;
  payloadJson: string;
  idempotencyKey: string;
  allowLocal?: boolean;
  maxAttempts?: number;
  backoffMs?: number[];
  timeoutMs?: number;
}

export interface WebhookDispatchOutcome {
  status: 'delivered' | 'failed';
  attemptCount: number;
  lastStatusCode: number | null;
  lastError: string | null;
  latencyMs: number;
}

/**
 * Dispatches a signed outbound webhook with bounded exponential backoff retries and SSRF validation.
 */
export async function dispatchWebhookWithRetry(
  input: WebhookDispatchInput
): Promise<WebhookDispatchOutcome> {
  const startedAt = performance.now();
  const validation = await resolveAndValidateOutboundWebhookUrl(input.targetUrl, Boolean(input.allowLocal));
  if (!validation.valid || !validation.normalizedUrl) {
    return {
      status: 'failed',
      attemptCount: 1,
      lastStatusCode: null,
      lastError: validation.reason || 'Invalid webhook URL.',
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
    };
  }

  const maxAttempts = Math.min(5, Math.max(1, input.maxAttempts ?? 3));
  const backoff = input.backoffMs ?? [0, 150, 400];
  const timeoutMs = input.timeoutMs ?? 4000;
  const headerName = (input.secretHeaderName || 'X-VaniVoice-Signature').trim() || 'X-VaniVoice-Signature';

  let lastStatusCode: number | null = null;
  let lastError: string | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const baseDelay = backoff[attempt - 1] ?? 0;
    if (baseDelay > 0) {
      const jitter = crypto.randomInt(0, Math.max(10, Math.round(baseDelay * 0.25)));
      await new Promise(resolve => setTimeout(resolve, baseDelay + jitter));
    }

    const timestampSec = Math.floor(Date.now() / 1000);
    const signature = signWebhookPayload(input.signingSecret, timestampSec, input.payloadJson);

    try {
      const addresses = validation.pinnedAddresses || [];
      if (addresses.length === 0) {
        throw new Error('No validated address available for webhook delivery.');
      }
      // Rotate across validated addresses on retries so one dead record does not fail the delivery.
      const pinned = addresses[(attempt - 1) % addresses.length];
      const statusCode = await postJsonToPinnedAddress(
        validation.normalizedUrl,
        pinned,
        {
          'Content-Type': 'application/json',
          [headerName]: signature,
          'X-Idempotency-Key': input.idempotencyKey,
        },
        input.payloadJson,
        timeoutMs
      );
      const response = { status: statusCode, ok: statusCode >= 200 && statusCode < 300 };
      lastStatusCode = response.status;

      if (response.ok) {
        return {
          status: 'delivered',
          attemptCount: attempt,
          lastStatusCode,
          lastError: null,
          latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        };
      }
      lastError = `Webhook target responded with HTTP ${response.status}`;
      // Do not retry non-transient 4xx client errors
      if (response.status >= 400 && response.status < 500) {
        return {
          status: 'failed',
          attemptCount: attempt,
          lastStatusCode,
          lastError,
          latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    status: 'failed',
    attemptCount: maxAttempts,
    lastStatusCode,
    lastError: lastError || 'Webhook delivery failed after bounded retries.',
    latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
  };
}
