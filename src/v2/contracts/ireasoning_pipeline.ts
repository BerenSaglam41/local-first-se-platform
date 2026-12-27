export interface ReasoningContext {
  /** Working directory passed to a CLI-backed provider. */
  workspacePath?: string;
  filePaths?: string[];
  symbolDefinitions?: string[];
  previousADRs?: string[];
  constraints?: string[];
  /** Plugins that support real multi-turn memory (verified: the actual claude CLI's
   * --session-id/--resume, even in non-interactive --print mode) use this for genuine model-
   * level continuity across a project's conversation turns, not just prompt-stuffed history. */
  conversationSessionId?: string;
  resumeConversation?: boolean;
  /** Environment inherited by the provider CLI for this worker's local account/profile. */
  environment?: Record<string, string>;
  /** Optional custom system instructions passed to the provider. */
  systemPrompt?: string;
  /**
   * Real, existing directories outside `workspacePath` the provider CLI is explicitly allowed to
   * read (maps to the real `claude --add-dir <dir>` flag). A CLI-backed provider's own sandbox
   * scopes file tool access to its `cwd` by default — this is a deliberate safety boundary, not a
   * bug (see ADR-0020) — so a worker asked to inspect something outside its isolated workspace
   * (e.g. "look at my project on the Desktop") has no access to it unless the caller grants it
   * here, explicitly, per request. Never widen this beyond what the current request actually needs.
   */
  additionalAccessPaths?: string[];
  /**
   * The real content the provider must actually answer, when it's distinct from `goal` (which
   * some callers keep short for spinner/telemetry display — see ReasoningRequest.goal). If unset,
   * the plugin falls back to `goal`. Required whenever `systemPrompt` is also set, otherwise the
   * provider only ever sees the system instructions and never the real user input.
   */
  userMessage?: string;
}

export interface ReasoningRequest {
  requestId: string;
  /** Real task id, when this request is on behalf of a specific mission task (as opposed to
   * ad-hoc planning reasoning, which has none). */
  taskId?: string;
  missionId: string;
  workerId: string;
  goal: string;
  context?: ReasoningContext;
  priority?: 'P0' | 'P1' | 'P2';
  budgetTokens?: number;
  timeoutMs?: number;
}

export interface ReasoningExecutionMetadata {
  pluginId: string;
  workerId: string;
  durationMs: number;
  tokenUsage?: number;
  tokenUsageDetails?: import('../application/telemetry/token_usage').TokenUsageDetails;
}

export interface ReasoningResponse {
  requestId: string;
  responseText: string;
  structuredOutput?: Record<string, any>;
  executionMetadata: ReasoningExecutionMetadata;
  warnings: string[];
  errors: string[];
}

export interface ReasoningResult {
  success: boolean;
  response?: ReasoningResponse;
  error?: string;
}

export type ReasoningStrategy = 'SINGLE_PLUGIN' | 'FALLBACK_CHAIN' | 'PARALLEL_ENSEMBLE';

export interface ReasoningPolicy {
  maxTimeoutMs: number;
  maxConcurrentRequests: number;
  retryCount: number;
  backoffMs: number;
}
