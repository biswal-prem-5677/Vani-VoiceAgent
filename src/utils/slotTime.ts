/**
 * Single source of truth for clinic appointment slots.
 *
 * Callers (and the model) describe slots in free text: "Tomorrow 10:00 AM", "Wednesday 10:00 AM", "10 am",
 * "सोमवार सुबह 10 बजे", "ସୋମବାର ସକାଳ ୧୦ଟାରେ", "সোমবার সকাল ১০টায়", "kal subah 10 baje". All of those can mean the same
 * real moment, so the database must never compare the raw text. Everything is resolved here to a canonical IST key
 * (`YYYY-MM-DD HH:mm`) which is what the unique index uses.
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
type DayName = 'today' | 'tomorrow' | (typeof WEEKDAYS)[number];

/**
 * Day words in the supported languages (English, Hinglish, Hindi, Odia, Bengali) mapped to a canonical day.
 * "kal" can mean yesterday or tomorrow in Hindi; for booking it always means tomorrow.
 * Latin-script words must match exactly; Indic-script words also match with a case suffix attached
 * (for example Odia "ସୋମବାରରେ" = "on Monday").
 */
const DAY_LEXICON: Record<string, DayName> = {
  today: 'today', aaj: 'today', aaji: 'today', 'आज': 'today', 'ଆଜି': 'today', 'আজ': 'today',
  tomorrow: 'tomorrow', kal: 'tomorrow', kali: 'tomorrow', 'कल': 'tomorrow', 'କାଲି': 'tomorrow', 'কাল': 'tomorrow',
  monday: 'monday', somvar: 'monday', somwar: 'monday', 'सोमवार': 'monday', 'ସୋମବାର': 'monday', 'সোমবার': 'monday',
  tuesday: 'tuesday', mangalvar: 'tuesday', mangalwar: 'tuesday', 'मंगलवार': 'tuesday', 'ମଙ୍ଗଳବାର': 'tuesday', 'মঙ্গলবার': 'tuesday',
  wednesday: 'wednesday', budhvar: 'wednesday', budhwar: 'wednesday', 'बुधवार': 'wednesday', 'ବୁଧବାର': 'wednesday', 'বুধবার': 'wednesday',
  thursday: 'thursday', guruvar: 'thursday', brihaspativar: 'thursday', vrihaspativar: 'thursday', 'गुरुवार': 'thursday', 'बृहस्पतिवार': 'thursday', 'ଗୁରୁବାର': 'thursday', 'বৃহস্পতিবার': 'thursday',
  friday: 'friday', shukravar: 'friday', shukrawar: 'friday', 'शुक्रवार': 'friday', 'ଶୁକ୍ରବାର': 'friday', 'শুক্রবার': 'friday',
  saturday: 'saturday', shanivar: 'saturday', shaniwar: 'saturday', sanibar: 'saturday', 'शनिवार': 'saturday', 'ଶନିବାର': 'saturday', 'শনিবার': 'saturday',
  sunday: 'sunday', ravivar: 'sunday', ravivaar: 'sunday', rabibar: 'sunday', 'रविवार': 'sunday', 'ରବିବାର': 'sunday', 'রবিবার': 'sunday',
};

const MORNING_WORDS = new Set(['morning', 'subah', 'subha', 'सुबह', 'ସକାଳ', 'সকাল', 'am', 'a.m', 'a.m.']);
const EVENING_WORDS = new Set([
  'evening', 'afternoon', 'shaam', 'sham', 'dopahar', 'शाम', 'दोपहर', 'ସନ୍ଧ୍ୟା', 'ଅପରାହ୍ନ', 'সন্ধ্যা', 'বিকেল', 'দুপুর', 'pm', 'p.m', 'p.m.',
]);

/** Words that may accompany a day or time without adding meaning ("at", "ko", "बजे", "টায়" ...). */
const FILLER_WORDS = new Set([
  'at', 'on', 'for', 'the', 'ko', 'par', 'pe', 'ke', 'liye', 'mein', 'me', 'baje', 'bje',
  'को', 'पर', 'के', 'लिए', 'में', 'बजे', 'ଟା', 'ଟାରେ', 'ଟାୟ', 'ବେଳେ', 'ରେ', 'টা', 'টায়', 'টার', 'এ',
  ...MORNING_WORDS, ...EVENING_WORDS,
]);

const TIME_SUFFIX_RE = /^(?:baje|bje|बजे|ଟା|ଟାରେ|ଟାୟ|ଟି|টা|টায়|টার)$/;

function normalizeSpoken(text: string): string {
  return (text || '')
    .normalize('NFC')
    .replace(/[\u0966-\u096F]/g, d => String(d.charCodeAt(0) - 0x0966)) // Devanagari digits
    .replace(/[\u09E6-\u09EF]/g, d => String(d.charCodeAt(0) - 0x09e6)) // Bengali digits
    .replace(/[\u0B66-\u0B6F]/g, d => String(d.charCodeAt(0) - 0x0b66)) // Odia digits
    .toLowerCase();
}

function isLatin(word: string): boolean {
  return [...word].every(ch => ch.charCodeAt(0) < 128);
}

function lookupDay(word: string): DayName | null {
  if (DAY_LEXICON[word]) return DAY_LEXICON[word];
  if (!isLatin(word)) {
    for (const [form, day] of Object.entries(DAY_LEXICON)) {
      if (!isLatin(form) && form.length >= 3 && word.startsWith(form)) return day;
    }
  }
  return null;
}

function splitWords(text: string): string[] {
  return text.split(/[\s,.;:।]+/).filter(Boolean);
}

export type SlotErrorCode = 'empty' | 'offered_times' | 'unknown_words' | 'multiple_days' | 'sunday' | 'past' | 'doctor_day' | 'doctor_time';

export interface ResolvedClinicSlot {
  valid: boolean;
  /** English explanation for logs and API consumers. Callers localise using `code` (see `slotErrorMessage`). */
  reason?: string;
  code?: SlotErrorCode;
  /** Parameters for the localised message (offered times, the time that already passed). */
  params?: { times?: string[]; time?: string; days?: string[] };
  /** Absolute start time (UTC epoch ms). */
  startMs?: number;
  /** Canonical IST key `YYYY-MM-DD HH:mm`; stable across wording. */
  key?: string;
  /** IST calendar date `YYYY-MM-DD`. */
  dateIso?: string;
  /** Offered label such as `10:00 AM`. */
  timeLabel?: string;
}

/** The days and times a particular doctor sits (a `DoctorSchedule` satisfies this). */
export interface SlotSchedule {
  days: readonly string[];
  times: readonly string[];
}

export interface ResolveOptions {
  /** Used when back-filling old rows: do not reject a time that has already passed. */
  allowPast?: boolean;
  /** Restrict to one doctor's working days and times. */
  schedule?: SlotSchedule;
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

const TIME_RE = /(?<![\d:])(10(?::00)?\s*am|11:30\s*am|0?4(?::00)?\s*pm|0?5:30\s*pm)(?![\d:])/i;

interface MatchedTime {
  hour: number;
  minute: number;
  label: string;
  /** Exact text consumed by the time expression (removed before looking at the remaining words). */
  matched: string;
}

function pad12(t: { hour: number; minute: number }): { hour12: number; suffix: 'am' | 'pm' } {
  return { hour12: t.hour % 12 === 0 ? 12 : t.hour % 12, suffix: t.hour >= 12 ? 'pm' : 'am' };
}

/** English "10:00 AM" style, strictly one of the offered times. */
function matchOfferedTimeEnglish(text: string): MatchedTime | null {
  const m = TIME_RE.exec(text);
  if (!m) return null;
  const compact = m[1].toLowerCase().replace(/\s+/g, '');
  const found = CLINIC_SLOT_TIMES.find(t => {
    const { hour12, suffix } = pad12(t);
    const full = `${hour12}:${pad(t.minute)}${suffix}`;
    const noMinutes = t.minute === 0 ? `${hour12}${suffix}` : full;
    const padded = `${pad(hour12)}:${pad(t.minute)}${suffix}`;
    return compact === full || compact === noMinutes || compact === padded;
  });
  return found ? { hour: found.hour, minute: found.minute, label: found.label, matched: m[0] } : null;
}

/**
 * Spoken style in any supported language: "10 baje", "सुबह 10 बजे", "ସକାଳ ୧୦ଟାରେ", "সকাল ১০টায়", "4 pm".
 * The text is already digit-normalised. With a morning/evening word the hour is interpreted accordingly;
 * without one, the number must identify exactly one offered time ("10" is 10:00 AM, "4" is 4:00 PM).
 * Returns `'not_offered'` when a time was clearly given but it is not one of the offered slots.
 */
function matchOfferedTimeSpoken(text: string): MatchedTime | 'not_offered' | null {
  const m = /(?<![\d:.-])(\d{1,2})(?::(\d{2}))?(?![\d:])/.exec(text);
  if (!m) return null;
  const hourRaw = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  if (hourRaw > 23 || minute > 59) return 'not_offered';

  const words = splitWords(text);
  const meridiem = words.some(w => EVENING_WORDS.has(w)) ? 'pm' : words.some(w => MORNING_WORDS.has(w)) ? 'am' : null;
  const matches = CLINIC_SLOT_TIMES.filter(t => {
    if (t.minute !== minute) return false;
    if (hourRaw >= 13) return t.hour === hourRaw; // 24-hour clock
    const { hour12, suffix } = pad12(t);
    if (hour12 !== (hourRaw === 0 ? 12 : hourRaw)) return false;
    return meridiem ? suffix === meridiem : true;
  });
  if (matches.length !== 1) return 'not_offered';
  return { hour: matches[0].hour, minute: matches[0].minute, label: matches[0].label, matched: m[0] };
}

/**
 * Resolve free-text slot wording to a real moment.
 * Rules: only offered times are accepted; leftover words are rejected; the day may be
 * Today / Tomorrow / a weekday / omitted (= next occurrence); Sundays and past times are rejected.
 * Day words, digits and time words in English, Hinglish, Hindi, Odia and Bengali are understood.
 */
export function resolveClinicSlot(slotText: string, nowMs: number = Date.now(), options: ResolveOptions = {}): ResolvedClinicSlot {
  const clean = normalizeSpoken((slotText || '').replace(/[()]/g, ' ')).replace(/\s+/g, ' ').trim();
  if (!clean) return { valid: false, code: 'empty', reason: 'Appointment slot is empty.' };

  const offered = CLINIC_SLOT_TIMES.map(t => t.label).join(', ');
  const notOffered = (): ResolvedClinicSlot => ({
    valid: false,
    code: 'offered_times',
    params: { times: CLINIC_SLOT_TIMES.map(t => t.label) },
    reason: `Slot "${clean}" is outside configured OPD slots (${offered}).`,
  });

  let time: MatchedTime | null = matchOfferedTimeEnglish(clean);
  if (!time) {
    const spoken = matchOfferedTimeSpoken(clean);
    if (spoken === null || spoken === 'not_offered') return notOffered();
    time = spoken;
  }

  const rest = splitWords(clean.replace(time.matched, ' ')).filter(w => !FILLER_WORDS.has(w) && !TIME_SUFFIX_RE.test(w));

  let dayToken: DayName | null = null;
  const unknown: string[] = [];
  for (const word of rest) {
    const day = lookupDay(word);
    if (day) {
      if (dayToken) {
        return {
          valid: false,
          code: 'multiple_days',
          reason: 'Please give only one day for the appointment (Today, Tomorrow, or Monday-Saturday).',
        };
      }
      dayToken = day;
    } else {
      unknown.push(word);
    }
  }
  if (unknown.length > 0) {
    return {
      valid: false,
      code: 'unknown_words',
      params: { times: CLINIC_SLOT_TIMES.map(t => t.label) },
      reason: `Unrecognized slot wording "${unknown.join(' ')}". Choose Today, Tomorrow, or Monday-Saturday with one of the offered times (${offered}).`,
    };
  }

  const schedule = options.schedule;
  if (schedule && !schedule.times.includes(time.label)) {
    return {
      valid: false,
      code: 'doctor_time',
      params: { times: [...schedule.times] },
      reason: `That doctor does not sit at ${time.label}. Available times: ${schedule.times.join(', ')}.`,
    };
  }
  const dayAllowed = (dow: number) => !schedule || schedule.days.includes(WEEKDAYS[dow]);
  const doctorDayError = (): ResolvedClinicSlot => ({
    valid: false,
    code: 'doctor_day',
    params: { days: schedule ? [...schedule.days] : [] },
    reason: `That doctor does not sit on that day. Days: ${schedule ? schedule.days.join(', ') : ''}.`,
  });

  const nowParts = istParts(nowMs);
  const sundayReason = 'Routine outpatient OPD is closed on Sundays. Please pick Monday through Saturday.';
  const startFor = (offset: number) => startMsFor(nowParts.y, nowParts.m, nowParts.d + offset, time.hour, time.minute);
  const dowFor = (offset: number) => istParts(startFor(offset)).dow;

  let offset: number;
  if (dayToken === 'sunday') {
    return { valid: false, code: 'sunday', reason: sundayReason };
  } else if (dayToken === 'today') {
    offset = 0;
    if (!options.allowPast && startFor(0) <= nowMs) {
      return {
        valid: false,
        code: 'past',
        params: { time: time.label },
        reason: `${time.label} today has already passed. Please choose a later slot or another day.`,
      };
    }
  } else if (dayToken === 'tomorrow') {
    offset = 1;
  } else if (dayToken) {
    const target = (WEEKDAYS as readonly string[]).indexOf(dayToken);
    const diff = (target - nowParts.dow + 7) % 7;
    offset = diff === 0 ? (startFor(0) > nowMs ? 0 : 7) : diff;
  } else {
    // No day given: next occurrence of that time on a day the doctor sits (never a Sunday).
    offset = startFor(0) > nowMs ? 0 : 1;
    for (let guard = 0; guard < 14 && (dowFor(offset) === 0 || !dayAllowed(dowFor(offset))); guard += 1) offset += 1;
  }

  if (dowFor(offset) === 0) {
    return { valid: false, code: 'sunday', reason: sundayReason };
  }
  if (!dayAllowed(dowFor(offset))) {
    return doctorDayError();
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
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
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
export function availableSlotLabelsForDate(
  dateIso: string,
  bookedKeys: ReadonlySet<string>,
  nowMs: number = Date.now(),
  schedule?: SlotSchedule
): string[] {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (schedule && !schedule.days.includes(WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()])) return [];
  return CLINIC_SLOT_TIMES.filter(t => {
    if (schedule && !schedule.times.includes(t.label)) return false;
    const key = `${dateIso} ${pad(t.hour)}:${pad(t.minute)}`;
    if (bookedKeys.has(key)) return false;
    return startMsFor(y, m - 1, d, t.hour, t.minute) > nowMs;
  }).map(t => t.label);
}

/**
 * Availability for a doctor. With no day, each offered time is checked at its next
 * occurrence (the same rule `resolveClinicSlot` applies when a caller omits the day), so
 * "book 10:00 AM" and "what is free?" always agree. With a day (word or ISO date), that IST date is used.
 * Returns `null` when the requested day is not bookable (for example a Sunday).
 */
export function availableSlotLabels(
  dayText: string | undefined,
  bookedKeys: ReadonlySet<string>,
  nowMs: number = Date.now(),
  schedule?: SlotSchedule
): string[] | null {
  const day = (dayText || '').trim();
  if (!day) {
    return CLINIC_SLOT_TIMES.filter(t => {
      if (schedule && !schedule.times.includes(t.label)) return false;
      const next = resolveClinicSlot(t.label, nowMs, { schedule });
      return next.valid && next.key !== undefined && !bookedKeys.has(next.key);
    }).map(t => t.label);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return availableSlotLabelsForDate(day, bookedKeys, nowMs, schedule);
  const dateIso = resolveDayToDateIso(day, nowMs);
  if (!dateIso) return null;
  return availableSlotLabelsForDate(dateIso, bookedKeys, nowMs, schedule);
}

/** Weekday name (English, lower case) of an IST calendar date `YYYY-MM-DD`. */
export function weekdayOfDate(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Find a doctor by canonical name, short name ("jena") or any alias, in any script. */
export function findDoctorSchedule<T extends { name: string; aliases?: string[] }>(doctors: readonly T[] | undefined, spoken: string): T | undefined {
  if (!doctors || doctors.length === 0) return undefined;
  const wanted = normalizeDoctorKey(spoken);
  if (!wanted) return undefined;
  const matches = (candidate: string) => {
    const key = normalizeDoctorKey(candidate);
    if (key.length === 0) return false;
    if (key === wanted || key.startsWith(`${wanted} `) || wanted.startsWith(`${key} `) || wanted.split(' ').includes(key)) return true;
    // Indic scripts attach suffixes to names (Odia "ଜେନାଙ୍କ" = "Jena's"), so an alias may be a prefix of the spoken word.
    return !isLatin(key) && wanted.split(' ').some(word => word.startsWith(key));
  };
  return doctors.find(d => matches(d.name) || (d.aliases || []).some(matches));
}

/** Loose hints from free speech (any supported language). Used by the offline demo pipeline, never for validation. */
export function extractSlotHints(text: string): { day?: string; time?: string } {
  const clean = normalizeSpoken(text);
  const words = splitWords(clean);
  const hints: { day?: string; time?: string } = {};

  for (const word of words) {
    const day = lookupDay(word);
    if (day) {
      hints.day = day === 'today' ? 'Today' : day === 'tomorrow' ? 'Tomorrow' : day.charAt(0).toUpperCase() + day.slice(1);
      break;
    }
  }

  const english = matchOfferedTimeEnglish(clean);
  if (english) {
    hints.time = english.label;
    return hints;
  }
  // Spoken form needs a marker so stray numbers (order ids, phone numbers) are never read as a time.
  const markedNumber =
    /(?<![\d:.-])(\d{1,2})(?::\d{2})?\s*(?:am|pm|baje|bje|बजे|ଟାରେ|ଟାୟ|ଟା|টায়|টার|টা)/.test(clean) ||
    (/\d/.test(clean) && words.some(w => MORNING_WORDS.has(w) || EVENING_WORDS.has(w)));
  if (markedNumber) {
    const spoken = matchOfferedTimeSpoken(clean);
    if (spoken && spoken !== 'not_offered') hints.time = spoken.label;
  } else if (words.some(w => MORNING_WORDS.has(w) && w !== 'am' && w !== 'a.m' && w !== 'a.m.')) {
    hints.time = CLINIC_SLOT_TIMES[0].label;
  } else if (words.some(w => EVENING_WORDS.has(w) && w !== 'pm' && w !== 'p.m' && w !== 'p.m.')) {
    hints.time = CLINIC_SLOT_TIMES[CLINIC_SLOT_TIMES.length - 1].label;
  }
  return hints;
}
