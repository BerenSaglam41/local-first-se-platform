import { DepartmentType } from '../organization/organization_models';

/**
 * Real, OS-process-level health of the worker's supervised process — mutated only by
 * LocalProcessSupervisor, which owns the actual spawn/kill/restart lifecycle.
 *
 * 'QUARANTINED' (see ADR-0008 / WorkerLifecyclePolicy): set when a worker has crashed too many
 * times within a bounded window. It stops auto-restart from firing again — a real, honest,
 * visible state distinct from a single 'CRASHED' event, never hidden from telemetry.
 */
export type WorkerProcessState = 'STARTING' | 'IDLE' | 'BUSY' | 'PAUSED' | 'CRASHED' | 'STOPPED' | 'QUARANTINED';

export interface WorkerProcessMetrics {
  pid: number;
  restartCount: number;
  crashCount: number;
  lastHeartbeat: number;
  startTime: number;
}

export type WorkerTaskOutcome = 'COMPLETED' | 'FAILED' | 'INTERRUPTED';

export interface WorkerTaskHistoryEntry {
  taskId: string;
  goal: string;
  outcome: WorkerTaskOutcome;
  timestamp: string;
  durationMs?: number;
  filesTouched?: string[];
  /** Real, truncated tail of the provider's actual response text (never the outgoing prompt) —
   * the one place a UI can show "what did this worker actually say" instead of re-displaying
   * what it was asked to do. */
  responseSnippet?: string;
}

/** The one thing a worker can be doing right now. A worker has at most one of these — see
 * beginExecution(). */
export interface WorkerActiveExecution {
  executionId: string;
  requestId: string;
  taskId: string;
  goal: string;
  pluginId: string;
  workspacePath?: string;
  startedAt: string;
}

const MAX_HISTORY_PER_WORKER = 25;

/**
 * The single source of truth for a worker: identity, real process health, assigned AI provider,
 * and — critically — at most one in-flight execution at a time. Previously this state was spread
 * across WorkerRegistry, WorkerActivityRegistry, WorkerProviderAssignmentStore, and a
 * DepartmentMember record with a load counter nothing ever decremented (see ADR-0005). A real
 * employee cannot work on two unrelated tasks simultaneously; beginExecution() enforces that
 * invariant here rather than leaving it to callers to coordinate correctly.
 */
export class Worker {
  readonly id: string;
  name: string;
  role: string;
  department: DepartmentType;
  /** Explicit capabilities used for assignment; role text is descriptive only. Never put output-
   *  style flags (e.g. "caveman") in here — WorkerStore.findBySkill() treats every entry as a
   *  real routable capability, so a style tag here can be matched against a QUESTION_FOR
   *  capability by accident. Use `compactOutput` for that instead. */
  skills: string[];
  /** Output-style preference, independent of routable capabilities — see the warning on `skills`.
   *  Drives WorkerExecutionEngine's "CAVEMAN MODE" terse-output instruction. */
  compactOutput = false;
  /** Optional isolated local CLI profile. Undefined intentionally means shared host login. */
  cliProfilePath?: string;

  processState: WorkerProcessState = 'STARTING';
  process: WorkerProcessMetrics = {
    pid: 0,
    restartCount: 0,
    crashCount: 0,
    lastHeartbeat: Date.now(),
    startTime: Date.now(),
  };

  assignedProviderId?: string;

  activeExecution?: WorkerActiveExecution;
  tokenUsageTotal = 0;
  tokenUsageDetails?: import('../../application/telemetry/token_usage').TokenUsageDetails;
  history: WorkerTaskHistoryEntry[] = [];

  constructor(id: string, name: string, role: string, department: DepartmentType, skills: string[] = [], cliProfilePath?: string) {
    this.id = id;
    this.name = name;
    this.role = role;
    this.department = department;
    this.skills = [...new Set(skills.map((skill) => skill.trim().toLowerCase()).filter(Boolean))];
    this.cliProfilePath = cliProfilePath;
  }

  get isBusy(): boolean {
    return !!this.activeExecution;
  }

  beginExecution(execution: WorkerActiveExecution): void {
    if (this.activeExecution) {
      throw new Error(
        `Worker '${this.id}' is already executing task '${this.activeExecution.taskId}' — cannot start '${execution.taskId}' concurrently.`
      );
    }
    this.activeExecution = execution;
    this.processState = 'BUSY';
  }

  /** Narrow, defensive correction for ReasoningCoordinator's fallback-provider retry: the plugin
   *  actually running a request can change mid-flight (primary fails, a fallback plugin takes
   *  over) without a new beginExecution() call. Without this, activeExecution.pluginId stays
   *  pinned to the ORIGINAL plugin, so a real cancelForWorker() call during a fallback attempt
   *  looks up and cancels the wrong (already-finished) plugin instance while the actual live
   *  process, owned by the fallback plugin's own instance, keeps running untouched. */
  updateActiveExecutionPluginId(pluginId: string): void {
    if (this.activeExecution) this.activeExecution.pluginId = pluginId;
  }

  completeExecution(outcome: WorkerTaskOutcome, opts: { durationMs: number; filesTouched?: string[]; tokenUsage?: number; tokenUsageDetails?: import('../../application/telemetry/token_usage').TokenUsageDetails; responseSnippet?: string }): void {
    const execution = this.activeExecution;
    if (!execution) return;

    this.activeExecution = undefined;
    this.processState = this.processState === 'BUSY' ? 'IDLE' : this.processState;
    this.tokenUsageTotal += opts.tokenUsage || 0;
    if (opts.tokenUsageDetails) {
      const previous = this.tokenUsageDetails;
      this.tokenUsageDetails = {
        inputTokens: (previous?.inputTokens || 0) + opts.tokenUsageDetails.inputTokens,
        outputTokens: (previous?.outputTokens || 0) + opts.tokenUsageDetails.outputTokens,
        cachedInputTokens: (previous?.cachedInputTokens || 0) + (opts.tokenUsageDetails.cachedInputTokens || 0),
        totalTokens: (previous?.totalTokens || 0) + opts.tokenUsageDetails.totalTokens,
        source: previous?.source === 'ESTIMATED' || opts.tokenUsageDetails.source === 'ESTIMATED' ? 'ESTIMATED' : opts.tokenUsageDetails.source,
      };
    }

    this.history.unshift({
      taskId: execution.taskId,
      goal: execution.goal,
      outcome,
      timestamp: new Date().toISOString(),
      durationMs: opts.durationMs,
      filesTouched: opts.filesTouched,
      responseSnippet: opts.responseSnippet,
    });
    if (this.history.length > MAX_HISTORY_PER_WORKER) {
      this.history.length = MAX_HISTORY_PER_WORKER;
    }
  }

  /** Corrects the just-recorded outcome when a caller's own later check (e.g. the provider
   * returned no usable file blocks) determines the execution actually failed, despite the
   * plugin call itself exiting 0. Only touches the entry for the same task, and only the most
   * recent one — never rewrites unrelated history. */
  reviseLastOutcome(taskId: string, outcome: WorkerTaskOutcome): void {
    const lastEntry = this.history[0];
    if (lastEntry && lastEntry.taskId === taskId) {
      lastEntry.outcome = outcome;
    }
  }
}
