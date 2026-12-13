import type { DoctorSchedule, SupportedLanguage, TenantConfig, CallTurn, LatencyBreakdown } from '../types/index.ts';
import { extractSlotHints, normalizeDoctorKey } from './slotTime.ts';
import { t } from './i18n.ts';
import { detectLanguage } from './languageDetector.ts';
import { searchKnowledgeBase, RELEVANCE_THRESHOLD } from './ragEngine.ts';
import { executeTenantTool } from './tools.ts';
import {
  checkEmergencyCondition,
  checkHumanEscalationRequest,
  buildHumanEscalationReply,
} from './safety.ts';
import { evaluateUserConfirmation } from './actionConfirmation.ts';

export interface ProcessTurnInput {
  userInput: string;
  tenant: TenantConfig;
  currentLanguage: SupportedLanguage;
  callMemory: Record<string, string>;
  turnHistory: CallTurn[];
}

export interface ProcessTurnOutput {
  spokenReply: string;
  detectedLanguage: SupportedLanguage;
  switchedLanguage: boolean;
  fillerUsed?: string;
  toolResult?: any;
  toolInvokedName?: string;
  toolParams?: Record<string, any>;
  shouldHandoff: boolean;
  handoffReason?: string;
  isEmergency?: boolean;
  updatedMemory: Record<string, string>;
  latencyBreakdown: LatencyBreakdown;
  detectedIntent: string;
}

export function getNaturalFiller(tenant: TenantConfig, lang: SupportedLanguage): string {
  const list = tenant.fillers[lang] || tenant.fillers.en || ['One moment please, verifying details...'];
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Extracts entities using whole-word regexes and strict script checks.
 * Fixes substring bugs:
 * - 'kal' does NOT match 'Kalinga'
 * - 'order' does NOT match 'border'
 * - 'human' does NOT match 'humanities'
 */
export function extractEntitiesFromInput(
  text: string,
  currentMemory: Record<string, string>,
  doctors?: readonly DoctorSchedule[]
): Record<string, string> {
  const updated = { ...currentMemory };
  const lower = text.toLowerCase();

  // Doctor: matched against the tenant's own roster (name plus aliases in any script), never a hard-coded list.
  const matchedDoctor = (doctors || []).find(doctor =>
    [doctor.name, ...(doctor.aliases || [])].some(alias => {
      const key = normalizeDoctorKey(alias);
      if (!key) return false;
      // Latin names match whole words ("jena" is not inside "jenakshi"); other scripts match as a substring so that
      // suffixes such as Odia "ଜେନାଙ୍କ" (Dr. Jena's) still match.
      return /^[\x20-\x7e]+$/.test(key)
        ? new RegExp(`(?:^|[^\\p{L}])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^\\p{L}])`, 'iu').test(lower)
        : text.includes(alias);
    })
  );
  if (matchedDoctor) updated.doctor = matchedDoctor.name;

  // Day and time come from the shared multilingual slot parser (English, Hinglish, Hindi, Odia, Bengali; Indic digits).
  const slotHints = extractSlotHints(text);
  if (slotHints.day) updated.day = slotHints.day;
  if (slotHints.time) updated.timeSlot = slotHints.time;

  // Patient / Caller Name
  const nameMatch =
    text.match(/(?:(?:my\s+)?name\s+is|naam\s+hai|naa\s+moro|moro\s+naa|ମୋ\s+ନାଁ|ମୋ\s+ନାମ|नाम\s+है|নাম\s+হলো|নাম)\s+([\p{L}\p{M}]+)/iu) ||
    // "mera naam Asha hai" / "मेरा नाम आशा है": the name comes before the verb
    text.match(/(?:mera\s+)?naam\s+([\p{L}]+)\s+hai/iu) ||
    text.match(/(?:मेरा\s+)?नाम\s+([\p{L}\p{M}]+)\s+है/u);
  if (nameMatch && nameMatch[1]) {
    updated.patientName = nameMatch[1].trim();
  }

  // Order ID - whole token ORD-XXXXX (does not match 'border')
  const orderMatch = text.match(/\bORD-?\d+\b/i);
  if (orderMatch) {
    updated.orderId = orderMatch[0].toUpperCase();
  }

  // Rank with boundary
  const rankMatch = text.match(/\b(?:rank|cr)\s*[:=]?\s*(\d{3,6})\b/i);
  if (rankMatch && rankMatch[1]) {
    updated.rank = rankMatch[1];
  }

  return updated;
}

export function processTurn(input: ProcessTurnInput): ProcessTurnOutput {
  const { userInput, tenant, currentLanguage, callMemory } = input;
  const startTurnTimestamp = performance.now();

  // 1. Language Detection & Mid-call Switch
  const langAnalysis = detectLanguage(userInput, currentLanguage);
  const activeLang = langAnalysis.detected;
  const switched = langAnalysis.switched;

  // 2. Safety: Emergency Condition Check (Tenant-aware routing)
  const emergency = checkEmergencyCondition(userInput, activeLang, tenant);
  if (emergency) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - startTurnTimestamp));
    return {
      spokenReply: emergency.emergencyMessage,
      detectedLanguage: activeLang,
      switchedLanguage: switched,
      shouldHandoff: true,
      handoffReason: emergency.actionRequired,
      isEmergency: true,
      updatedMemory: {
        ...callMemory,
        emergencyReported: emergency.symptomDetected || 'Critical symptom detected',
        escalationStatus: 'Emergency callback queued',
      },
      latencyBreakdown: {
        ragMs: 0,
        modelResponseMs: elapsedMs,
        totalTurnaroundMs: elapsedMs,
        mode: 'safety_fastpath',
        streaming: false,
      },
      detectedIntent: 'emergency_medical',
    };
  }

  // 3. Safety: Human Escalation / Frustration Check (Whole-word)
  const wantsHuman = checkHumanEscalationRequest(userInput);
  if (wantsHuman) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - startTurnTimestamp));
    return {
      spokenReply: buildHumanEscalationReply(activeLang, tenant),
      detectedLanguage: activeLang,
      switchedLanguage: switched,
      shouldHandoff: true,
      handoffReason: `Callback requested for ${tenant.humanHandoffContact.department}`,
      updatedMemory: {
        ...callMemory,
        escalationReason: 'Requested human specialist',
        escalationStatus: 'Callback queued',
      },
      latencyBreakdown: {
        ragMs: 0,
        modelResponseMs: elapsedMs,
        totalTurnaroundMs: elapsedMs,
        mode: 'safety_fastpath',
        streaming: false,
      },
      detectedIntent: 'human_escalation',
    };
  }

  // 4. Memory & Entity Extraction
  const updatedMemory = extractEntitiesFromInput(userInput, callMemory, tenant.doctors);

  // Check if caller is confirming a pending action (rejects negations and hedging)
  const isConfirmation = evaluateUserConfirmation(userInput);

  // 5. Intent and Tool Execution Check
  const lowerInput = userInput.toLowerCase();
  let toolToInvoke: string | null = null;
  let toolParams: Record<string, any> = {};
  let detectedIntent = 'general_inquiry';
  let fillerUsed: string | undefined = undefined;

  // Clinic Intents
  if (tenant.category === 'clinic') {
    const isFeeOrPolicyQuery =
      /\b(?:fee|fees|cost|charge|charges|price|pricing|bsky|upi|payment)\b/i.test(lowerInput) ||
      /ଫି|ଟଙ୍କା|ଖର୍ଚ୍ଚ|ଦାମ୍|ଫିସ୍|ଫିସ|फीस|शुल्क|खर्च|টাকা|ফি/.test(userInput);

    const isBookingIntent =
      !isFeeOrPolicyQuery && (
        /\b(?:book|booking|appointment|consult|slot)\b/i.test(lowerInput) ||
        /ଆପଏଣ୍ଟମେଣ୍ଟ|ଦେଖା\b|ବୁକ୍|ବୁକିଂ|ସ୍ଲଟ/.test(userInput) ||
        /अपॉइंटमेंट|अपॉइन्टमेंट|बुक|दिखाना|मुलाकात/.test(userInput) ||
        /অ্যাপয়েন্টমেন্ট|অ্যাপয়ন্টমেন্ট|বুক|সিরিয়াল/.test(userInput)
      );

    // "When does the clinic open?" is a knowledge question about clinic hours, not a doctor slot lookup.
    const isOpenCloseQuery =
      /\b(?:open|opens|opening|close|closes|closing|closed|khulta|khulti|khulte|khula|band)\b/i.test(lowerInput) ||
      /खुलता|खुलती|खुलते|खुला|बंद|ଖୋଲେ|ଖୋଲା|ବନ୍ଦ|খোলে|খোলা|বন্ধ/.test(userInput);

    if (isBookingIntent || (callMemory.pendingBooking && isConfirmation)) {
      detectedIntent = 'book_appointment';
      toolToInvoke = 'book_appointment';
      const resolvedSlot = updatedMemory.timeSlot
        ? updatedMemory.day
          ? `${updatedMemory.day} ${updatedMemory.timeSlot}`
          : updatedMemory.timeSlot
        : updatedMemory.day;
      toolParams = {
        doctor: updatedMemory.doctor,
        slot: resolvedSlot,
        patientName: updatedMemory.patientName,
        confirmed: isConfirmation && Boolean(callMemory.pendingAction === 'book_appointment'),
      };
      fillerUsed = getNaturalFiller(tenant, activeLang);
    } else if (
      !isOpenCloseQuery &&
      (/\b(?:timing|timings|hours|schedule|opd)\b/i.test(lowerInput) ||
        /ସମୟ|ସ୍ଲଟ/.test(userInput) ||
        /समय|घंटे/.test(userInput) ||
        /সময়|বসেন|সময়সূচি/.test(userInput))
    ) {
      detectedIntent = 'check_slots';
      toolToInvoke = 'check_slot_availability';
      toolParams = updatedMemory.day
        ? { doctor: updatedMemory.doctor, day: updatedMemory.day }
        : { doctor: updatedMemory.doctor };
      fillerUsed = getNaturalFiller(tenant, activeLang);
    }
  }

  // Logistics Intents (Check reschedule before generic track keywords; use whole-word regexes to avoid "border" matching "order")
  if (tenant.category === 'logistics') {
    const isRescheduleIntent =
      /\b(?:reschedule|change\s+date|change\s+time|postpone)\b/i.test(lowerInput) ||
      /ତାରିଖ|ସମୟ|ପରିବର୍ତ୍ତନ/.test(userInput) ||
      (callMemory.pendingAction === 'reschedule_delivery' && isConfirmation);

    const isTrackIntent =
      /\b(?:track|tracking|shipment|parcel|package|delivery|courier|status)\b/i.test(lowerInput) ||
      (/\border\b/i.test(lowerInput) && !/\bborder\b/i.test(lowerInput)) ||
      /ଅର୍ଡର|ଟ୍ରାକ୍|ଡେଲିଭରି|କୋରିଅର/.test(userInput) ||
      /पार्सल|ट्रैक|डिलीवरी|ऑर्डर/.test(userInput);

    if (isRescheduleIntent) {
      detectedIntent = 'reschedule_delivery';
      toolToInvoke = 'reschedule_delivery';
      toolParams = {
        orderId: updatedMemory.orderId,
        newDate: updatedMemory.day || 'Tomorrow',
        confirmed: isConfirmation && callMemory.pendingAction === 'reschedule_delivery',
      };
      fillerUsed = getNaturalFiller(tenant, activeLang);
    } else if (isTrackIntent) {
      detectedIntent = 'track_shipment';
      toolToInvoke = 'track_shipment';
      toolParams = { orderId: updatedMemory.orderId };
      fillerUsed = getNaturalFiller(tenant, activeLang);
    }
  }

  // Coaching & Admissions Intents
  if (tenant.category === 'coaching' || tenant.category === 'university') {
    if (
      /\b(?:batch|classes|commence|schedule|course)\b/i.test(lowerInput) ||
      /ବ୍ୟାଚ୍|କ୍ଲାସ|କୋର୍ସ/.test(userInput) ||
      /बैच|कक्षा|शुरू/.test(userInput)
    ) {
      detectedIntent = 'batch_inquiry';
      toolToInvoke = 'check_batch_schedule';
      toolParams = { exam: /\bneet\b/i.test(lowerInput) ? 'NEET Medical' : 'JEE Main + Advanced' };
      fillerUsed = getNaturalFiller(tenant, activeLang);
    } else if (
      /\b(?:rank|cutoff|percentile|admission|counseling)\b/i.test(lowerInput) ||
      /ରାଙ୍କ|କଟଅଫ୍|ନାମଲେଖା/.test(userInput) ||
      /रैंक|कटऑफ|दाखिला/.test(userInput)
    ) {
      detectedIntent = 'cutoff_inquiry';
      toolToInvoke = 'check_branch_cutoff';
      const detectedBranch = /\b(?:ece|electronics)\b/i.test(lowerInput)
        ? 'Electronics'
        : /\b(?:mech|mechanical)\b/i.test(lowerInput)
        ? 'Mechanical'
        : /\bcivil\b/i.test(lowerInput)
        ? 'Civil'
        : 'Computer Science';
      toolParams = { rank: updatedMemory.rank, branch: detectedBranch };
      fillerUsed = getNaturalFiller(tenant, activeLang);
    }
  }

  let toolResult: any = undefined;
  if (toolToInvoke) {
    toolResult = executeTenantTool(toolToInvoke, toolParams, tenant.name, activeLang);
    if (toolResult.requiresConfirmation) {
      updatedMemory.pendingAction = toolToInvoke;
      updatedMemory.pendingBooking = 'true';
    } else if (toolResult.success && (toolResult.data?.bookingRef || toolToInvoke === 'reschedule_delivery')) {
      if (toolResult.data?.bookingRef) {
        updatedMemory.bookingRef = toolResult.data.bookingRef;
      }
      delete updatedMemory.pendingAction;
      delete updatedMemory.pendingBooking;
    }
  }

  // 6. RAG Retrieval with strict relevance threshold
  const tRag0 = performance.now();
  const ragMatches = searchKnowledgeBase(userInput, tenant.knowledgeBase, 2, RELEVANCE_THRESHOLD);
  const ragMs = Math.max(5, Math.round(performance.now() - tRag0));
  const matchedChunk = ragMatches[0];

  // 7. Compose Spoken Reply
  let spokenReply: string;

  if (toolResult) {
    spokenReply = toolResult.outputMessage;
  } else if (matchedChunk && matchedChunk.score >= RELEVANCE_THRESHOLD) {
    // Return complete sentence excerpt from relevant knowledge document
    const excerpt = (matchedChunk.excerpt || matchedChunk.chunk.content).trim().replace(/[.।!?\s]+$/u, '');
    spokenReply = t('kb.answer', activeLang, { excerpt });
  } else {
    // Honest fallback: tenant-specific, never a confident guess.
    const fallbackId = (['clinic', 'logistics', 'coaching', 'university'] as const).includes(tenant.category as any)
      ? (`fallback.${tenant.category}` as const)
      : ('fallback.custom' as const);
    spokenReply = t(fallbackId, activeLang);
  }

  // Calculate actual execution times
  const totalTurnaroundMs = Math.max(1, Math.round(performance.now() - startTurnTimestamp));

  return {
    spokenReply,
    detectedLanguage: activeLang,
    switchedLanguage: switched,
    fillerUsed,
    toolResult,
    toolInvokedName: toolToInvoke || undefined,
    toolParams: toolToInvoke ? toolParams : undefined,
    shouldHandoff: false,
    updatedMemory,
    latencyBreakdown: {
      ragMs,
      modelResponseMs: Math.max(1, totalTurnaroundMs - ragMs),
      totalTurnaroundMs,
      mode: 'offline_demo',
      streaming: false,
    },
    detectedIntent,
  };
}
