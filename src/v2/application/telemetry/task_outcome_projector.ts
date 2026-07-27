import { DomainEvent, IEventStore } from '../../contracts/ievent_store';

export type TaskOutcomeStatus = 'COMPLETED' | 'FAILED' | 'BLOCKED';

export interface TaskOutcomeRecord {
  taskId: string;
  outcome: TaskOutcomeStatus;
  workerId?: string;
  missionId?: string;
  timestamp: string;
  sourceEventType: string;
}

/** Every terminal, `aggregateId = taskId` event MissionExecutionOrchestrator emits, mapped to the
 * outcome it actually represents. `TaskAutoRepairReviewRejected` is intentionally excluded — it's
 * an intermediate signal during the bounded repair recursion, always followed (once the recursion
 * unwinds) by a later, truly final event for the same task, so treating it as terminal would let
 * a mid-repair state briefly look finished. `TaskExecutionStarted` is excluded for the same
 * reason (not terminal). */
const TERMINAL_EVENT_OUTCOMES: Record<string, TaskOutcomeStatus> = {
  TaskExecutionCompleted: 'COMPLETED',
  TaskExecutionFailed: 'FAILED',
  TaskReviewGateFailed: 'FAILED',
  TaskBlocked: 'BLOCKED',
  TaskAutoRepaired: 'COMPLETED',
  TaskAutoRepairBlocked: 'FAILED',
  TaskAutoRepairFailed: 'FAILED',
};

/**
 * The one authoritative, event-sourced answer to "did this task actually, finally succeed" —
 * derived purely from MissionExecutionOrchestrator's own real domain events (the outermost layer,
 * which already accounts for review, repair, and verification), not from any single object's
 * mutable field. Worker.history's outcome (see ADR-0013) reflects only the CLI-call-level view at
 * the moment ReasoningCoordinator wrote it; a later review-gate rejection (three layers removed
 * from Worker) never corrected it. This projector closes that gap by construction: it is rebuilt
 * from the append-only event log via replayAll() (durable across restarts) and kept current via
 * subscribe() (live), so there is nothing to "remember to call" when a higher layer's decision
 * changes — the log already has the true final event, this class just reads it.
 */
export class TaskOutcomeProjector {
  private outcomes = new Map<string, TaskOutcomeRecord>();
  private unsubscribe?: () => void;
  private ready: Promise<void>;

  constructor(private eventStore?: IEventStore) {
    this.ready = this.initialize();
  }

  private async initialize(): Promise<void> {
    if (!this.eventStore) return;
    // A long-lived install's event store can accumulate far more history than this projector
    // cares about (it only ever reads ~7 terminal event types). Prefer the store's query-level
    // filter so replay cost scales with actually-relevant rows, not the store's total size; fall
    // back to a full replayAll() + in-memory filter (already done in apply()) for any IEventStore
    // implementation that doesn't provide the filtered variant.
    const eventTypes = Object.keys(TERMINAL_EVENT_OUTCOMES);
    if (this.eventStore.replayByEventTypes) {
      await this.eventStore.replayByEventTypes(eventTypes, (event) => this.apply(event));
    } else {
      await this.eventStore.replayAll((event) => this.apply(event));
    }
    this.unsubscribe = this.eventStore.subscribe?.((event) => this.apply(event));
  }

  /** Resolves once the historical replay has finished — real callers (Telemetry, tests) that need
   * a fully-caught-up projector right after construction can await this. */
  whenReady(): Promise<void> {
    return this.ready;
  }

  private apply(event: DomainEvent): void {
    const outcome = TERMINAL_EVENT_OUTCOMES[event.eventType];
    if (!outcome) return;
    const taskId = event.aggregateId;
    this.outcomes.set(taskId, {
      taskId,
      outcome,
      workerId: event.payload?.workerId,
      missionId: event.payload?.missionId,
      timestamp: event.timestamp,
      sourceEventType: event.eventType,
    });
  }

  getOutcome(taskId: string): TaskOutcomeRecord | undefined {
    return this.outcomes.get(taskId);
  }

  dispose(): void {
    this.unsubscribe?.();
  }
}
