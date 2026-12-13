import crypto from 'node:crypto';
import { CLINIC_SLOT_TIMES, resolveClinicSlot, type ResolvedClinicSlot, type SlotSchedule } from './slotTime.ts';

export const DEFAULT_CLINIC_SLOTS: readonly string[] = CLINIC_SLOT_TIMES.map(t => t.label);

export const RETENTION_POLICY_DAYS = {
  defaultTranscriptDays: 30,
  safetyTicketDays: 30,
  supportTicketDays: 90,
  appointmentDays: 90,
  pendingActionHours: 24,
} as const;

export interface CanonicalParamsResult {
  canonicalParams: Record<string, unknown>;
  canonicalJson: string;
  paramsHash: string;
}

function normalizeValue(key: string, value: unknown): unknown {
  if (typeof value === 'string') {
    const collapsed = value.replace(/\s+/g, ' ').trim();
    if (key === 'orderId') {
      return collapsed.toUpperCase();
    }
    if (key === 'doctor' || key === 'slot' || key === 'patientName' || key === 'newDate') {
      return collapsed.toLowerCase();
    }
    return collapsed;
  }
  if (Array.isArray(value)) {
    return value.map(item => normalizeValue(key, item));
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return Object.keys(obj)
      .sort()
      .reduce<Record<string, unknown>>((acc, k) => {
        acc[k] = normalizeValue(k, obj[k]);
        return acc;
      }, {});
  }
  return value;
}

/**
 * Canonicalizes tool arguments and computes a deterministic SHA-256 hash.
 * Confirmation control fields (`confirmed`, `actionId`) are excluded so
 * request and confirmation turns with identical business parameters share the same hash,
 * while any parameter tampering produces a distinct hash.
 */
export function canonicalizeToolParams(
  toolName: string,
  params: Record<string, unknown>
): CanonicalParamsResult {
  const safeParams = params || {};
  const canonicalParams = Object.keys(safeParams)
    .filter(k => k !== 'confirmed' && k !== 'actionId')
    .sort()
    .reduce<Record<string, unknown>>((acc, k) => {
      const normalized = normalizeValue(k, safeParams[k]);
      if (normalized !== undefined && normalized !== '') {
        acc[k] = normalized;
      }
      return acc;
    }, {});

  const canonicalJson = JSON.stringify({ toolName, params: canonicalParams });
  const paramsHash = crypto.createHash('sha256').update(canonicalJson).digest('hex').slice(0, 32);

  return { canonicalParams, canonicalJson, paramsHash };
}

export interface ProductionSecurityCheckInput {
  webhookEncryptionKey?: string;
  allowLocalWebhooks?: boolean;
  isDev: boolean;
  sessionSecret: string;
  adminPasscode: string;
  bootstrapToken: string;
  hasExistingSuperAdmin: boolean;
}

export interface ProductionSecurityCheckResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export function verifyProductionSecurityConfig(
  input: ProductionSecurityCheckInput
): ProductionSecurityCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (input.isDev) {
    if (!input.sessionSecret || input.sessionSecret.length < 32) {
      warnings.push(
        'DEV MODE: SESSION_SECRET is unset or shorter than 32 chars; using an ephemeral signing key for this dev process.'
      );
    }
    if (!input.adminPasscode && !input.bootstrapToken && !input.hasExistingSuperAdmin) {
      warnings.push(
        'DEV MODE: First-run admin bootstrap is open locally. Configure ADMIN_PASSCODE or ADMIN_BOOTSTRAP_TOKEN before production.'
      );
    }
    return { ok: true, errors, warnings };
  }

  if (!input.sessionSecret || input.sessionSecret.length < 32) {
    errors.push(
      'PRODUCTION STARTUP BLOCKED: SESSION_SECRET must be set and at least 32 characters long.'
    );
  }

  if (!input.adminPasscode && !input.bootstrapToken && !input.hasExistingSuperAdmin) {
    errors.push(
      'PRODUCTION STARTUP BLOCKED: Configure ADMIN_PASSCODE or ADMIN_BOOTSTRAP_TOKEN (or initialize a super_admin user) before starting in production.'
    );
  }

  if (!input.webhookEncryptionKey || input.webhookEncryptionKey.length < 32) {
    errors.push(
      'PRODUCTION STARTUP BLOCKED: WEBHOOK_ENCRYPTION_KEY must be set (32+ characters) so tenant webhook secrets are encrypted with a key that is independent of SESSION_SECRET. On the first boot keep SESSION_SECRET unchanged: it is used once to migrate existing secrets.'
    );
  }

  if (input.allowLocalWebhooks) {
    warnings.push(
      'SECURITY WARNING: ALLOW_LOCAL_WEBHOOKS is enabled in production. Tenant admins can point webhooks at private or loopback addresses (SSRF). Disable it unless you are testing.'
    );
  }
  if (input.adminPasscode && input.adminPasscode.length < 16) {
    warnings.push('SECURITY WARNING: ADMIN_PASSCODE is shorter than 16 characters. Prefer named admin accounts (Google sign-in or password) over a shared passcode.');
  }
  if (input.bootstrapToken && input.bootstrapToken.length < 16) {
    warnings.push('SECURITY WARNING: ADMIN_BOOTSTRAP_TOKEN is shorter than 16 characters.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates a requested slot against the offered OPD times and the real calendar
 * (Monday-Saturday, not in the past, no stray words). See `resolveClinicSlot`.
 */
export function isValidClinicSlot(
  slot: string,
  nowMs: number = Date.now(),
  schedule?: SlotSchedule
): { valid: boolean; reason?: string; resolved?: ResolvedClinicSlot } {
  const resolved = resolveClinicSlot(slot, nowMs, { schedule });
  return resolved.valid ? { valid: true, resolved } : { valid: false, reason: resolved.reason, resolved };
}

// ---------------------------------------------------------------------------
// Confirmation classifier
// ---------------------------------------------------------------------------
// Boundary-aware for every script (a plain `\b` does not work for Devanagari, Odia or Bengali),
// so short words such as Bengali "না" (no) never match inside longer words such as "নাম" (name).

const WORD_START = '(?<![\\p{L}\\p{M}\\p{N}_])';
const WORD_END = '(?![\\p{L}\\p{M}\\p{N}_])';

function phraseRegex(phrases: readonly string[], flags = 'giu'): RegExp {
  const sorted = [...phrases].sort((a, b) => b.length - a.length).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
  return new RegExp(`${WORD_START}(?:${sorted.join('|')})${WORD_END}`, flags);
}

const NEGATION_PHRASES = [
  // English / Hinglish
  'no', 'nope', 'not', 'dont', "don't", 'do not', 'never', 'cancel', 'cancelled', 'canceled', 'stop', 'wait', 'maybe',
  'hold on', 'later', 'not now', 'nahi', 'nahin', 'nai', 'mat', 'ruk', 'ruko', 'rehne do', 'abhi nahi',
  // Hindi
  'नहीं', 'नही', 'मत', 'रुक', 'रुको', 'रद्द', 'कैंसिल', 'बाद में', 'रहने दो',
  // Odia
  'ନା', 'ନାହିଁ', 'ନୁହେଁ', 'ରୋକ', 'ବାତିଲ', 'ପରେ',
  // Bengali
  'না', 'নয়', 'থামুন', 'থামো', 'বাতিল', 'পরে',
] as const;

const AFFIRMATION_PHRASES = [
  // English / Hinglish
  'yes', 'yeah', 'yep', 'yup', 'ok', 'okay', 'sure', 'confirm', 'confirmed', 'proceed', 'go ahead', 'done', 'correct', 'right',
  'haan', 'haa', 'han', 'ha', 'ji haan', 'ji', 'thik hai', 'theek hai', 'thik', 'theek', 'bilkul', 'pakka', 'kar do', 'kardo', 'karo',
  // Hindi
  'हाँ', 'हां', 'जी हाँ', 'जी हां', 'जी', 'ठीक है', 'ठीक', 'बिल्कुल', 'पक्का', 'कर दो', 'कर दीजिए', 'करो',
  // Odia
  'ହଁ', 'ହଁ ଆଜ୍ଞା', 'ଆଜ୍ଞା', 'ଠିକ୍ ଅଛି', 'ଠିକ ଅଛି', 'ନିଶ୍ଚୟ', 'କରନ୍ତୁ', 'କରିଦିଅ',
  // Bengali
  'হ্যাঁ', 'হ্যা', 'ঠিক আছে', 'নিশ্চয়', 'করুন', 'করে দিন',
] as const;

// Words that may accompany a confirmation without adding a new request.
const FILLER_PHRASES = [
  'please', 'pls', 'plz', 'kindly', 'thanks', 'thank you', 'thankyou', 'sir', 'madam', 'maam', 'the', 'it', 'that', 'this', 'booking',
  'book', 'appointment', 'slot', 'then', 'so', 'now', 'dhanyavaad', 'shukriya', 'कृपया', 'धन्यवाद', 'ଦୟାକରି', 'ଧନ୍ୟବାଦ', 'দয়া করে', 'ধন্যবাদ',
] as const;

const QUESTION_WORDS = [
  'what', 'when', 'where', 'which', 'who', 'whom', 'why', 'how', 'kya', 'kab', 'kitna', 'kitne', 'kaise', 'kyun', 'kahan', 'kaun',
  'क्या', 'कब', 'कितना', 'कैसे', 'क्यों', 'कहाँ', 'कौन', 'କଣ', 'କେବେ', 'କେତେ', 'କିପରି', 'କାହିଁକି', 'କେଉଁଠି', 'কী', 'কখন', 'কত', 'কেন', 'কোথায়', 'কে',
] as const;

const NEGATION_RE = phraseRegex(NEGATION_PHRASES);
const AFFIRMATION_RE = phraseRegex(AFFIRMATION_PHRASES);
const FILLER_RE = phraseRegex(FILLER_PHRASES);
const QUESTION_WORD_RE = phraseRegex(QUESTION_WORDS);

/** Longest utterance (characters) still treated as a bare confirmation. */
const MAX_CONFIRMATION_CHARS = 60;
/** Words allowed to remain after removing affirmations and fillers. */
const MAX_LEFTOVER_WORDS = 2;

/**
 * Deterministic confirmation classifier derived strictly from the caller's latest message.
 *
 * A confirmation must (1) contain an affirmation, (2) contain no negation or hedge in any
 * supported script, (3) not be a question, and (4) be essentially only an affirmation: after
 * removing affirmations and polite fillers at most two words may remain. So "yes", "haan kar do",
 * "हाँ", "ହଁ" confirm, while "ok what are the fees?", "yes I have insurance", "हाँ, अभी नहीं" do not.
 */
export function evaluateUserConfirmation(userText: string): boolean {
  const clean = (userText || '').normalize('NFC').trim();
  if (!clean || clean.length > MAX_CONFIRMATION_CHARS) return false;
  if (/[?？؟]/.test(clean)) return false;

  NEGATION_RE.lastIndex = 0;
  if (NEGATION_RE.test(clean)) return false;
  QUESTION_WORD_RE.lastIndex = 0;
  if (QUESTION_WORD_RE.test(clean)) return false;
  AFFIRMATION_RE.lastIndex = 0;
  if (!AFFIRMATION_RE.test(clean)) return false;

  const leftover = clean
    .replace(AFFIRMATION_RE, ' ')
    .replace(FILLER_RE, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return leftover.length <= MAX_LEFTOVER_WORDS;
}
