import {
  MeteringEvent,
  type MeteringEvent as Event,
  type MeteringMetric,
  type MeteringPlan,
  type UsageAggregate,
} from "@designproof/schema";

/**
 * Usage metering schema + deterministic idempotent ledger. Duplicate
 * deliveries keyed by `idempotencyKey` never double-count; conflicting payloads
 * under the same key are rejected (first write wins). Quantities are plain
 * numbers; no billing provider is called from this repo.
 */

export const PLAN_LIMITS: Record<MeteringPlan, Partial<Record<MeteringMetric, number>>> = {
  free: { verify_run: 100, probe_minute: 120, team_memory_write: 0, audit_archive_byte: 1_000_000, seat: 1 },
  team: { verify_run: 5_000, probe_minute: 10_000, team_memory_write: 50_000, audit_archive_byte: 500_000_000, seat: 25 },
  enterprise: {},
};

const SECRET_KEY = /(token|password|secret|api[-_]?key|authorization|cookie|private[-_]?key)/i;

export interface MeteringConflict {
  idempotencyKey: string;
  reason: "payload-conflict" | "idempotency-key-reused";
}

export interface MeteringIngestResult {
  accepted: Event[];
  duplicates: number;
  conflicts: MeteringConflict[];
  events: Event[];
}

export function ingestMeteringEvents(existing: Event[], incomingInput: unknown): MeteringIngestResult {
  const incoming = MeteringEvent.array().parse(incomingInput);
  const events = existing.map((event) => ({ ...event }));
  const seenByKey = new Map<string, Event>();
  const seenByEventId = new Map<string, Event>();
  for (const event of events) {
    if (!seenByKey.has(event.idempotencyKey)) seenByKey.set(event.idempotencyKey, event);
    if (!seenByEventId.has(event.eventId)) seenByEventId.set(event.eventId, event);
  }
  const accepted: Event[] = [];
  const conflicts: MeteringConflict[] = [];
  let duplicates = 0;
  for (const event of incoming) {
    for (const key of Object.keys(event.metadata)) {
      if (SECRET_KEY.test(key)) throw new Error(`secret-like metering metadata key rejected: ${key}`);
    }
    const byKey = seenByKey.get(event.idempotencyKey) ?? seenByEventId.get(event.eventId);
    if (byKey) {
      if (byKey.eventId === event.eventId && byKey.idempotencyKey === event.idempotencyKey) {
        const samePayload =
          byKey.workspaceId === event.workspaceId &&
          byKey.plan === event.plan &&
          byKey.metric === event.metric &&
          byKey.quantity === event.quantity &&
          byKey.occurredAt === event.occurredAt;
        if (samePayload) {
          duplicates += 1;
        } else {
          conflicts.push({ idempotencyKey: event.idempotencyKey, reason: "payload-conflict" });
        }
        continue;
      }
      conflicts.push({ idempotencyKey: event.idempotencyKey, reason: "idempotency-key-reused" });
      continue;
    }
    seenByKey.set(event.idempotencyKey, event);
    seenByEventId.set(event.eventId, event);
    events.push(event);
    accepted.push(event);
  }
  return { accepted, duplicates, conflicts, events };
}

export function aggregateUsage(eventsInput: Event[]): UsageAggregate[] {
  const events = MeteringEvent.array().parse(eventsInput);
  const map = new Map<string, UsageAggregate>();
  for (const event of events) {
    const key = `${event.workspaceId}\0${event.plan}\0${event.metric}`;
    const existing = map.get(key);
    if (existing) {
      existing.quantity += event.quantity;
      existing.eventCount += 1;
    } else {
      map.set(key, {
        workspaceId: event.workspaceId,
        plan: event.plan,
        metric: event.metric,
        quantity: event.quantity,
        eventCount: 1,
      });
    }
  }
  return [...map.values()].sort((a, b) => {
    if (a.workspaceId !== b.workspaceId) return a.workspaceId < b.workspaceId ? -1 : 1;
    if (a.metric !== b.metric) return a.metric < b.metric ? -1 : 1;
    return a.plan < b.plan ? -1 : a.plan > b.plan ? 1 : 0;
  });
}

export interface QuotaExceeded {
  workspaceId: string;
  plan: MeteringPlan;
  metric: MeteringMetric;
  used: number;
  limit: number;
}

export function checkQuotas(aggregates: UsageAggregate[]): QuotaExceeded[] {
  const exceeded: QuotaExceeded[] = [];
  for (const aggregate of aggregates) {
    const limits = PLAN_LIMITS[aggregate.plan];
    const limit = limits[aggregate.metric];
    if (limit === undefined) continue;
    if (aggregate.quantity > limit) {
      exceeded.push({
        workspaceId: aggregate.workspaceId,
        plan: aggregate.plan,
        metric: aggregate.metric,
        used: aggregate.quantity,
        limit,
      });
    }
  }
  return exceeded;
}
