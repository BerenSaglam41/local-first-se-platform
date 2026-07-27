export type MissionExecutionStatus =
  | 'IDLE'
  | 'EXECUTING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface MissionExecutionPolicy {
  maxParallelWorkers: number;
  maxTaskRetries: number;
  timeoutMs: number;
  autoRetryOnFailure: boolean;
  workspacePath?: string;
  projectId?: string;
  contextPackage?: Record<string, any>;
  cliProfilePath?: string;
  /** Bound on how many times a rejected review may send a task back for an automatic repair
   * attempt (see MissionExecutionOrchestrator.retryTaskAfterReview) before giving up and marking
   * it FAILED. Optional — defaults to the orchestrator's own value (3) when omitted. */
  maxReviewRepairAttempts?: number;
}

export interface MissionExecutionState {
  missionId: string;
  planId: string;
  status: MissionExecutionStatus;
  completedTaskIds: string[];
  failedTaskIds: string[];
  runningTaskIds: string[];
  pendingTaskIds: string[];
  startTime: string;
  endTime?: string;
}

export interface MissionExecutionResult {
  success: boolean;
  state: MissionExecutionState;
  reports: Record<string, any>; // taskId -> ExecutionReport
  error?: string;
}
