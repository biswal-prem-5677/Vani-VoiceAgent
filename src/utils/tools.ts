import type { DoctorSchedule, SupportedLanguage } from '../types/index.ts';
import { findDoctorSchedule } from './slotTime.ts';
import { DEFAULT_CLINIC_SLOTS, isValidClinicSlot } from './actionConfirmation.ts';
import { bookingFieldLabel, slotErrorMessage, t, type BookingField } from './i18n.ts';

export interface ToolExecutionResult {
  success: boolean;
  toolName: string;
  outputMessage: string;
  data: Record<string, any>;
  missingParameters?: string[];
  requiresConfirmation?: boolean;
  confirmationPrompt?: string;
}

// Sample shipments for the logistics demo. These tools never talk to a real system.
const KNOWN_SHIPMENTS: Record<string, { status: string; courier: string; eta: string; destination: string }> = {
  'ORD-98421': { status: 'Out for delivery', courier: 'Bluedart Express', eta: 'Today by 4:00 PM', destination: 'Bhubaneswar' },
  'ORD-58219': { status: 'In Transit at Cuttack Hub', courier: 'DTDC Logistics', eta: 'Tomorrow by 11:00 AM', destination: 'Cuttack' },
  'ORD-10024': { status: 'Delivered', courier: 'Delhivery', eta: 'Yesterday at 3:15 PM', destination: 'Rourkela' },
};

/**
 * Tools that return hard-coded sample data. A deployment that has not seeded demo data must not present
 * them as facts, so the server disables them (`demoToolsEnabled: false`) unless it is a demo deployment.
 */
export const DEMO_ONLY_TOOLS: ReadonlySet<string> = new Set([
  'track_shipment',
  'reschedule_delivery',
  'check_batch_schedule',
  'check_branch_cutoff',
]);

export interface ToolExecutionOptions {
  availableSlots?: string[];
  bookingRef?: string;
  /** Day the caller asked about (Today, Tomorrow, weekday, or an ISO date); omitted = next occurrence. */
  day?: string;
  /** True when the requested day is not bookable (for example a Sunday). */
  dayClosed?: boolean;
  /** Set to false to refuse sample-data tools (production without demo data). Defaults to enabled. */
  demoToolsEnabled?: boolean;
  /** The tenant's structured doctor schedules. When set, only these doctors, days and times can be booked. */
  doctors?: DoctorSchedule[];
  /** The requested day is a day this doctor does not sit (localised weekday names in `days`). */
  doctorOffDay?: { doctor: string; day: string; days: string[] };
}

export function executeTenantTool(
  toolName: string,
  parameters: Record<string, any>,
  tenantName: string,
  lang: SupportedLanguage = 'en',
  options?: ToolExecutionOptions
): ToolExecutionResult {
  if (DEMO_ONLY_TOOLS.has(toolName) && options?.demoToolsEnabled === false) {
    return {
      success: false,
      toolName,
      outputMessage: t('tool.not_connected', lang),
      data: { notConnected: true },
    };
  }
  const demoTag = DEMO_ONLY_TOOLS.has(toolName) ? t('demo.tag', lang) : '';

  switch (toolName) {
    case 'book_appointment': {
      const missing: BookingField[] = [];
      if (!parameters.doctor || typeof parameters.doctor !== 'string' || !parameters.doctor.trim()) missing.push('doctor');
      if (!parameters.slot || typeof parameters.slot !== 'string' || !parameters.slot.trim()) missing.push('slot');
      if (!parameters.patientName || typeof parameters.patientName !== 'string' || !parameters.patientName.trim()) {
        missing.push('patientName');
      }

      if (missing.length > 0) {
        return {
          success: false,
          toolName,
          outputMessage: t('book.missing', lang, { fields: missing.map(m => bookingFieldLabel(m, lang)) }),
          missingParameters: missing,
          data: { parametersReceived: parameters },
        };
      }

      // With structured schedules, the doctor must exist and the slot must fit that doctor's days and times.
      const hasRoster = Boolean(options?.doctors && options.doctors.length > 0);
      const schedule = hasRoster ? findDoctorSchedule(options!.doctors, parameters.doctor) : undefined;
      if (hasRoster && !schedule) {
        const names = options!.doctors!.map(d => d.name);
        return {
          success: false,
          toolName,
          outputMessage: t('doctor.unknown', lang, { doctors: names }),
          data: { unknownDoctor: true, doctors: names },
        };
      }
      const doctorName: string = schedule?.name ?? parameters.doctor;

      const slotValidation = isValidClinicSlot(parameters.slot, Date.now(), schedule);
      if (!slotValidation.valid) {
        return {
          success: false,
          toolName,
          outputMessage: slotValidation.resolved
            ? slotErrorMessage(slotValidation.resolved, lang, { doctor: doctorName })
            : String(slotValidation.reason),
          data: {
            invalidSlot: true,
            availableSlots: [...DEFAULT_CLINIC_SLOTS],
          },
        };
      }

      const details = { doctor: doctorName, slot: parameters.slot, patient: parameters.patientName };

      if (!parameters.confirmed) {
        const confirmMsg = t('book.confirm_prompt', lang, details);
        return {
          success: false,
          toolName,
          outputMessage: confirmMsg,
          requiresConfirmation: true,
          confirmationPrompt: confirmMsg,
          data: { pendingBooking: { doctor: doctorName, slot: parameters.slot, patientName: parameters.patientName } },
        };
      }

      const bookingRef = options?.bookingRef || `KAL-APT-${Math.floor(1000 + Math.random() * 9000)}`;
      return {
        success: true,
        toolName,
        outputMessage: t('book.success', lang, { ...details, ref: bookingRef }),
        data: {
          bookingRef,
          doctor: doctorName,
          slot: parameters.slot,
          patientName: parameters.patientName,
          status: 'Confirmed',
        },
      };
    }

    case 'check_slot_availability': {
      const doctor = parameters.doctor?.trim();
      const roster = options?.doctors;
      if (roster && roster.length > 0) {
        const names = roster.map(d => d.name);
        if (!doctor) {
          return { success: true, toolName, outputMessage: t('doctor.choose', lang, { doctors: names }), data: { doctors: names, availableSlots: [] } };
        }
        if (!findDoctorSchedule(roster, doctor)) {
          return { success: false, toolName, outputMessage: t('doctor.unknown', lang, { doctors: names }), data: { unknownDoctor: true, doctors: names } };
        }
      }
      const slots = options?.availableSlots ?? [...DEFAULT_CLINIC_SLOTS];
      const targetDoc = (roster && roster.length > 0 ? findDoctorSchedule(roster, doctor)?.name : undefined) || doctor || 'General OPD';
      if (options?.doctorOffDay) {
        return {
          success: true,
          toolName,
          outputMessage: t('doctor.off_day', lang, options.doctorOffDay),
          data: { doctor: targetDoc, availableSlots: [], doctorOffDay: true },
        };
      }
      const dayWord = options?.day && !/^\d{4}-\d{2}-\d{2}$/.test(options.day) ? options.day.trim() : '';

      if (options?.dayClosed) {
        return {
          success: true,
          toolName,
          outputMessage: t('slot.err.sunday', lang),
          data: { doctor: targetDoc, availableSlots: [], dayClosed: true },
        };
      }
      if (slots.length === 0) {
        return {
          success: true,
          toolName,
          outputMessage: t('slots.none', lang, { doctor: targetDoc, day: dayWord }),
          data: { doctor: targetDoc, availableSlots: [] },
        };
      }
      return {
        success: true,
        toolName,
        outputMessage: t('slots.list', lang, { doctor: targetDoc, day: dayWord, slots }),
        data: { doctor: targetDoc, availableSlots: slots },
      };
    }

    case 'track_shipment': {
      const orderId = parameters.orderId?.toString().trim().toUpperCase();
      if (!orderId) {
        return { success: false, toolName, outputMessage: t('track.ask_id', lang), missingParameters: ['orderId'], data: {} };
      }
      const match = KNOWN_SHIPMENTS[orderId];
      if (match) {
        return {
          success: true,
          toolName,
          outputMessage: t('track.status', lang, { orderId, ...match }) + demoTag,
          data: { orderId, ...match },
        };
      }
      return {
        success: false,
        toolName,
        outputMessage: t('track.not_found', lang, { orderId }),
        data: { orderId, status: 'Not Found' },
      };
    }

    case 'reschedule_delivery': {
      const orderId = parameters.orderId?.toString().trim().toUpperCase();
      const newDate = parameters.newDate?.toString().trim();

      if (!orderId || !newDate) {
        const missing = [!orderId ? 'orderId' : '', !newDate ? 'newDate' : ''].filter(Boolean);
        return {
          success: false,
          toolName,
          outputMessage: t('reschedule.missing', lang, { fields: missing }),
          missingParameters: missing,
          data: {},
        };
      }
      if (!parameters.confirmed) {
        const prompt = t('reschedule.confirm_prompt', lang, { orderId, newDate });
        return {
          success: false,
          toolName,
          outputMessage: prompt,
          requiresConfirmation: true,
          confirmationPrompt: prompt,
          data: { orderId, newDate },
        };
      }
      return {
        success: true,
        toolName,
        outputMessage: t('reschedule.done', lang, { orderId, newDate }) + demoTag,
        data: { orderId, newDate, status: 'Rescheduled' },
      };
    }

    case 'check_batch_schedule': {
      const exam = parameters.exam?.trim() || 'JEE Main';
      return {
        success: true,
        toolName,
        outputMessage: t('batch.info', lang, { exam }) + demoTag,
        data: { exam, batchStart: 'This Monday' },
      };
    }

    case 'check_branch_cutoff': {
      const rank = Number(parameters.rank);
      if (isNaN(rank) || rank <= 0) {
        return { success: false, toolName, outputMessage: t('cutoff.ask_rank', lang), missingParameters: ['rank'], data: {} };
      }
      const branch = String(parameters.branch || 'Computer Science').trim();
      const lowerBranch = branch.toLowerCase();
      const cutoff = lowerBranch.includes('electron') || lowerBranch.includes('ece')
        ? 34000
        : lowerBranch.includes('mech')
        ? 42000
        : lowerBranch.includes('civil')
        ? 48000
        : 18500;
      const eligible = rank <= cutoff;
      return {
        success: true,
        toolName,
        outputMessage: t('cutoff.result', lang, { rank, branch, cutoff, eligible }) + demoTag,
        data: { rank, branch, eligible, cutoff },
      };
    }

    default:
      return {
        success: false,
        toolName,
        outputMessage: `Unsupported or unauthorized tool "${toolName}" for ${tenantName}.`,
        data: { error: 'UNKNOWN_TOOL' },
      };
  }
}
