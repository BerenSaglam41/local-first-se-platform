export interface DomainEvent<T = any> {
  eventId: string;
  aggregateId: string;
  eventType: string;
  version: number;
  timestamp: string;
  actorId: string;
  payload: T;
}

export interface IEventStore {
  append(event: DomainEvent): Promise<void>;
  readStream(aggregateId: string): Promise<DomainEvent[]>;
  replayAll(handler: (event: DomainEvent) => void): Promise<void>;
  /** Real-time notification for every event actually appended. Returns an unsubscribe function. */
  subscribe?(handler: (event: DomainEvent) => void): () => void;
  /** Same as replayAll, but filtered to specific event types at the query level (not a full
   * table scan + in-memory filter) — for projections that only ever care about a handful of
   * event types out of a store that can accumulate hundreds of thousands of rows over a long-
   * lived install. Optional: a projector that needs this should fall back to replayAll() when a
   * store implementation doesn't provide it. */
  replayByEventTypes?(eventTypes: string[], handler: (event: DomainEvent) => void): Promise<void>;
}
