import { calculatePercentiles } from './latencyTracker.ts';
import type {
  AppointmentRecord,
  CallLog,
  HandoffTicket,
  IntegrationDelivery,
  OperationalMetricsSummary,
} from '../types/index.ts';

/** One server-recorded `/api/turn` outcome (no transcript text). */
export interface TurnEventRecord {
  tenantId: string;
  sessionId: string;
  latencyMs: number;
  statusCode: number;
  isDemo: boolean;
  isEmergency: boolean;
  toolName: string | null;
  /** 1 = tool succeeded, 0 = tool failed, null = no tool or still awaiting confirmation. */
  toolSuccess: number | null;
  /** Model tokens consumed by this turn, when the model was called. */
  promptTokens?: number | null;
  outputTokens?: number | null;
}

/**
 * Operational KPIs derived ONLY from facts the server observed itself (turn events, handoff tickets,
 * appointments, webhook deliveries). Browser-reported log fields (`taskCompleted`, `averageLatencyMs`,
 * satisfaction) are never used for KPIs because any caller can post arbitrary values.
 */
export function computeServerOperationalMetrics(input: {
  turnEvents: TurnEventRecord[];
  handoffs: HandoffTicket[];
  appointments: AppointmentRecord[];
  integrations: IntegrationDelivery[];
}): OperationalMetricsSummary {
  const { handoffs, appointments, integrations } = input;
  const liveTurns = input.turnEvents.filter(t => !t.isDemo);
  const sessions = new Set(liveTurns.map(t => t.sessionId));
  const totalSessions = sessions.size;

  const handedOffSessionIds = new Set(handoffs.map(h => h.sessionId).filter((id): id is string => Boolean(id)));
  const handedOffSessions = [...sessions].filter(id => handedOffSessionIds.has(id)).length;
  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0);

  // Booking completion = sessions that reached a confirmed appointment / sessions that attempted to book.
  const bookingAttemptSessions = new Set(liveTurns.filter(t => t.toolName === 'book_appointment').map(t => t.sessionId));
  const confirmedSessionIds = new Set(
    appointments.filter(a => a.status === 'confirmed' && a.sessionId).map(a => a.sessionId as string)
  );
  const completedBookingSessions = [...bookingAttemptSessions].filter(id => confirmedSessionIds.has(id)).length;

  const latencies = liveTurns.filter(t => t.statusCode < 500 && t.latencyMs > 0).map(t => t.latencyMs);
  const latencyStats = calculatePercentiles(latencies);

  const activeDeliveries = integrations.filter(d => d.status !== 'not_configured');
  const deliveredCount = activeDeliveries.filter(d => d.status === 'delivered').length;
  const failedDeliveriesCount = activeDeliveries.filter(d => d.status === 'failed').length;

  return {
    totalSessions,
    containmentRatePct: pct(totalSessions - handedOffSessions, totalSessions),
    handoffRatePct: pct(handedOffSessions, totalSessions),
    bookingCompletionRatePct: pct(completedBookingSessions, bookingAttemptSessions.size),
    confirmedAppointments: appointments.filter(a => a.status === 'confirmed').length,
    p50LatencyMs: latencyStats.p50,
    p95LatencyMs: latencyStats.p95,
    failedToolCallsCount: liveTurns.filter(t => t.toolSuccess === 0).length,
    safetyEscalationsCount: handoffs.filter(h => h.priority === 'critical').length,
    webhookSuccessRatePct: pct(deliveredCount, activeDeliveries.length),
    deliveredCount,
    failedDeliveriesCount,
    promptTokens: liveTurns.reduce((sum, t) => sum + (t.promptTokens || 0), 0),
    outputTokens: liveTurns.reduce((sum, t) => sum + (t.outputTokens || 0), 0),
  };
}

/**
 * @deprecated Derives KPIs from browser-posted call logs, which callers can forge.
 * Kept only for offline previews and tests; the server and dashboard use `computeServerOperationalMetrics`.
 */
export function computeOperationalMetrics(input: {
  logs: CallLog[];
  handoffs: HandoffTicket[];
  appointments: AppointmentRecord[];
  integrations: IntegrationDelivery[];
}): OperationalMetricsSummary {
  const { logs, handoffs, appointments, integrations } = input;
  const realLogs = logs.filter(l => !l.isSampleData);

  const totalSessions = realLogs.length;
  const handedOffSessions = realLogs.filter(l => l.metrics?.handedOffToHuman).length;
  const containedSessions = realLogs.filter(
    l => l.metrics?.taskCompleted && !l.metrics?.handedOffToHuman
  ).length;

  const containmentRatePct =
    totalSessions > 0 ? Math.round((containedSessions / totalSessions) * 100) : 0;
  const handoffRatePct =
    totalSessions > 0 ? Math.round((handedOffSessions / totalSessions) * 100) : 0;

  const confirmedAppointments = appointments.filter(a => a.status === 'confirmed').length;
  const totalAppointments = appointments.length;
  const bookingCompletionRatePct =
    totalAppointments > 0 ? Math.round((confirmedAppointments / totalAppointments) * 100) : 0;

  const perTurnLatencies = realLogs.flatMap(log =>
    (log.turns || [])
      .map(t => t.latencyMs)
      .filter((ms): ms is number => typeof ms === 'number' && ms > 0)
  );
  const latencies =
    perTurnLatencies.length > 0
      ? perTurnLatencies
      : realLogs
          .map(l => l.metrics?.averageLatencyMs)
          .filter((ms): ms is number => typeof ms === 'number' && ms > 0);
  const latencyStats = calculatePercentiles(latencies);

  let failedToolCallsCount = 0;
  for (const log of realLogs) {
    for (const turn of log.turns || []) {
      if (turn.toolInvoked && turn.toolInvoked.result?.success === false && !turn.toolInvoked.result?.requiresConfirmation) {
        failedToolCallsCount += 1;
      }
    }
  }

  const safetyEscalationsCount = handoffs.filter(h => h.priority === 'critical').length;

  const activeDeliveries = integrations.filter(d => d.status !== 'not_configured');
  const deliveredCount = activeDeliveries.filter(d => d.status === 'delivered').length;
  const failedDeliveriesCount = activeDeliveries.filter(d => d.status === 'failed').length;
  const webhookSuccessRatePct =
    activeDeliveries.length > 0
      ? Math.round((deliveredCount / activeDeliveries.length) * 100)
      : 0;

  return {
    totalSessions,
    containmentRatePct,
    handoffRatePct,
    bookingCompletionRatePct,
    confirmedAppointments,
    p50LatencyMs: latencyStats.p50,
    p95LatencyMs: latencyStats.p95,
    failedToolCallsCount,
    safetyEscalationsCount,
    webhookSuccessRatePct,
    deliveredCount,
    failedDeliveriesCount,
  };
}
