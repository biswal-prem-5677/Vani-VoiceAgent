import type { SupportedLanguage } from '../types/index.ts';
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

      const slotValidation = isValidClinicSlot(parameters.slot);
      if (!slotValidation.valid) {
        return {
          success: false,
          toolName,
          outputMessage: slotValidation.resolved ? slotErrorMessage(slotValidation.resolved, lang) : String(slotValidation.reason),
          data: {
            invalidSlot: true,
            availableSlots: [...DEFAULT_CLINIC_SLOTS],
          },
        };
      }

      const details = { doctor: parameters.doctor, slot: parameters.slot, patient: parameters.patientName };

      if (!parameters.confirmed) {
        const confirmMsg = t('book.confirm_prompt', lang, details);
        return {
          success: false,
          toolName,
          outputMessage: confirmMsg,
          requiresConfirmation: true,
          confirmationPrompt: confirmMsg,
          data: { pendingBooking: { doctor: parameters.doctor, slot: parameters.slot, patientName: parameters.patientName } },
        };
      }

      const bookingRef = options?.bookingRef || `KAL-APT-${Math.floor(1000 + Math.random() * 9000)}`;
      return {
        success: true,
        toolName,
        outputMessage: t('book.success', lang, { ...details, ref: bookingRef }),
        data: {
          bookingRef,
          doctor: parameters.doctor,
          slot: parameters.slot,
          patientName: parameters.patientName,
          status: 'Confirmed',
        },
      };
    }

    case 'check_slot_availability': {
      const doctor = parameters.doctor?.trim();
      const slots = options?.availableSlots ?? [...DEFAULT_CLINIC_SLOTS];
      const targetDoc = doctor || 'General OPD';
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
