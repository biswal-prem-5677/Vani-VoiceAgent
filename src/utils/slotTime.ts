/**
 * Single source of truth for clinic appointment slots.
 *
 * Callers (and the model) describe slots in free text: "Tomorrow 10:00 AM",
 * "Wednesday 10:00 AM", "10 am". All of those can mean the same real moment, so
 * the database must never compare the raw text. Everything is resolved here to a
 * canonical IST key (`YYYY-MM-DD HH:mm`) which is what the unique index uses.
 *
 * The clinic runs on IST (UTC+05:30). OPD runs Monday-Saturday.
 */

export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Offered OPD slot times (labels are what callers hear). */
export const CLINIC_SLOT_TIMES: readonly { label: string; hour: number; minute: number }[] = [
  { label: '10:00 AM', hour: 10, minute: 0 },
  { label: '11:30 AM', hour: 11, minute: 30 },
  { label: '04:00 PM', hour: 16, minute: 0 },
  { label: '05:30 PM', hour: 17, minute: 30 },
];

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const FILLER_WORDS = new Set(['at', 'on', 'for', 'the', 'morning', 'evening']);

const TIME_RE = /(?<![\d:])(10(?::00)?\s*am|11:30\s*am|0?4(?::00)?\s*pm|0?5:30\s*pm)(?![\d:])/i;

export interface ResolvedClinicSlot {
  valid: boolean;
  reason?: string;
  /** Absolute start time (UTC epoch ms). */
  startMs?: number;
  /** Canonical IST key `YYYY-MM-DD HH:mm`; stable across wording. */
  key?: string;
  /** IST calendar date `YYYY-MM-DD`. */
  dateIso?: string;
  /** Offered label such as `10:00 AM`. */
  timeLabel?: string;
}

export interface ResolveOptions {
  /** Used when back-filling old rows: do not reject a time that has already passed. */
  allowPast?: boolean;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function istParts(ms: number): { y: number; m: number; d: number; dow: number } {
  const ist = new Date(ms + IST_OFFSET_MS);
  return { y: ist.getUTCFullYear(), m: ist.getUTCMonth(), d: ist.getUTCDate(), dow: ist.getUTCDay() };
}

function startMsFor(y: number, m: number, d: number, hour: number, minute: number): number {
  return Date.UTC(y, m, d, hour, minute, 0) - IST_OFFSET_MS;
}

function toDateIso(ms: number): string {
  const p = istParts(ms);
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
}

function matchOfferedTime(text: string): { hour: number; minute: number; label: string; matched: string } | null {
  const m = TIME_RE.exec(text);
  if (!m) return null;
  const compact = m[1].toLowerCase().replace(/\s+/g, '');
  const found = CLINIC_SLOT_TIMES.find(t => {
    const hour12 = t.hour % 12 === 0 ? 12 : t.hour % 12;
    const suffix = t.hour >= 12 ? 'pm' : 'am';
    const full = `${hour12}:${pad(t.minute)}${suffix}`;
    const noMinutes = t.minute === 0 ? `${hour12}${suffix}` : full;
    const padded = `${pad(hour12)}:${pad(t.minute)}${suffix}`;
    return compact === full || compact === noMinutes || compact === padded;
  });
  if (!found) return null;
  return { hour: found.hour, minute: found.minute, label: found.label, matched: m[0] };
}

/**
 * Resolve free-text slot wording to a real moment.
 * Rules: only offered times are accepted; leftover words are rejected; the day may be
 * Today / Tomorrow / a weekday / omitted (= next occurrence); Sundays and past times are rejected.
 */
export function resolveClinicSlot(slotText: string, nowMs: number = Date.now(), options: ResolveOptions = {}): ResolvedClinicSlot {
  const clean = (slotText || '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return { valid: false, reason: 'Appointment slot is empty.' };

  const offered = CLINIC_SLOT_TIMES.map(t => t.label).join(', ');
  const time = matchOfferedTime(clean);
  if (!time) {
    return { valid: false, reason: `Slot "${clean}" is outside configured OPD slots (${offered}).` };
  }

  const rest = clean
    .replace(time.matched, ' ')
    .toLowerCase()
    .split(/[\s,.;:]+/)
    .filter(Boolean)
    .filter(w => !FILLER_WORDS.has(w));

  let dayToken: string | null = null;
  const unknown: string[] = [];
  for (const word of rest) {
    if (word === 'today' || word === 'tomorrow' || (WEEKDAYS as readonly string[]).includes(word)) {
      if (dayToken) {
        return { valid: false, reason: 'Please give only one day for the appointment (Today, Tomorrow, or Monday-Saturday).' };
      }
      dayToken = word;
    } else {
      unknown.push(word);
    }
  }
  if (unknown.length > 0) {
    return {
      valid: false,
      reason: `Unrecognized slot wording "${unknown.join(' ')}". Choose Today, Tomorrow, or Monday-Saturday with one of the offered times (${offered}).`,
    };
  }

  const nowParts = istParts(nowMs);
  const sundayReason = 'Routine outpatient OPD is closed on Sundays. Please pick Monday through Saturday.';
  const startFor = (offset: number) => startMsFor(nowParts.y, nowParts.m, nowParts.d + offset, time.hour, time.minute);
  const dowFor = (offset: number) => istParts(startFor(offset)).dow;

  let offset: number;
  if (dayToken === 'sunday') {
    return { valid: false, reason: sundayReason };
  } else if (dayToken === 'today') {
    offset = 0;
    if (!options.allowPast && startFor(0) <= nowMs) {
      return { valid: false, reason: `${time.label} today has already passed. Please choose a later slot or another day.` };
    }
  } else if (dayToken === 'tomorrow') {
    offset = 1;
  } else if (dayToken) {
    const target = (WEEKDAYS as readonly string[]).indexOf(dayToken);
    const diff = (target - nowParts.dow + 7) % 7;
    offset = diff === 0 ? (startFor(0) > nowMs ? 0 : 7) : diff;
  } else {
    // No day given: next occurrence of that time, skipping Sundays.
    offset = startFor(0) > nowMs ? 0 : 1;
    while (dowFor(offset) === 0) offset += 1;
  }

  if (dowFor(offset) === 0) {
    return { valid: false, reason: sundayReason };
  }

  const startMs = startFor(offset);
  const dateIso = toDateIso(startMs);
  return {
    valid: true,
    startMs,
    dateIso,
    key: `${dateIso} ${pad(time.hour)}:${pad(time.minute)}`,
    timeLabel: time.label,
  };
}

/** Canonical key for a stored row; falls back to a text key for legacy rows that no longer parse. */
export function slotKeyForStoredRow(slotText: string, createdAtMs: number): string {
  const resolved = resolveClinicSlot(slotText, createdAtMs, { allowPast: true });
  if (resolved.valid && resolved.key) return resolved.key;
  return `legacy:${(slotText || '').replace(/\s+/g, ' ').trim().toLowerCase()}`;
}

/** `Dr. Jena (Cardiology)` and `dr jena` must be the same doctor. */
export function normalizeDoctorKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bdr\b\.?/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Resolve a day word (or nothing) to an IST calendar date for availability lookups. */
export function resolveDayToDateIso(dayText: string | undefined, nowMs: number = Date.now()): string | null {
  const probe = resolveClinicSlot(`${dayText || ''} ${CLINIC_SLOT_TIMES[CLINIC_SLOT_TIMES.length - 1].label}`, nowMs, {
    allowPast: true,
  });
  return probe.valid && probe.dateIso ? probe.dateIso : null;
}

/**
 * Offered slot labels that are still free and still in the future on a given IST date.
 * `bookedKeys` holds canonical keys of confirmed appointments for the relevant doctor(s).
 */
export function availableSlotLabelsForDate(dateIso: string, bookedKeys: ReadonlySet<string>, nowMs: number = Date.now()): string[] {
  const [y, m, d] = dateIso.split('-').map(Number);
  return CLINIC_SLOT_TIMES.filter(t => {
    const key = `${dateIso} ${pad(t.hour)}:${pad(t.minute)}`;
    if (bookedKeys.has(key)) return false;
    return startMsFor(y, m - 1, d, t.hour, t.minute) > nowMs;
  }).map(t => t.label);
}

/**
 * Availability for a doctor. With no day, each offered time is checked at its next
 * occurrence (the same rule `resolveClinicSlot` applies when a caller omits the day), so
 * "book 10:00 AM" and "what is free?" always agree. With a day, that IST date is used.
 * Returns `null` when the requested day is not bookable (for example a Sunday).
 */
export function availableSlotLabels(dayText: string | undefined, bookedKeys: ReadonlySet<string>, nowMs: number = Date.now()): string[] | null {
  const day = (dayText || '').trim();
  if (!day) {
    return CLINIC_SLOT_TIMES.filter(t => {
      const next = resolveClinicSlot(t.label, nowMs);
      return next.valid && next.key !== undefined && !bookedKeys.has(next.key);
    }).map(t => t.label);
  }
  const dateIso = resolveDayToDateIso(day, nowMs);
  if (!dateIso) return null;
  return availableSlotLabelsForDate(dateIso, bookedKeys, nowMs);
}
