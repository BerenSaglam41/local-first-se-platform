import { VerificationResult } from './iverification_pipeline';
import { DomainEvent } from './ievent_store';

export interface TelemetryTaskNode {
  id: string;
  title: string;
  description: string;
  requiredCapability: string;
  priority: string;
  status: string;
  dependencies: string[];
}

export interface TelemetryRuntimeProviderInfo {
  id: string;
  name: string;
  version: string;
  installed: boolean;
  active: boolean;
  authentication?: 'AUTHENTICATED' | 'NOT_AUTHENTICATED' | 'UNKNOWN';
  authenticationDetail?: string;
}

export interface TelemetryWorkerInfo {
  id: string;
  name: string;
  role: string;
  skills: string[];
  cliProfilePath?: string;
  departmentId: string;
  status: 'IDLE' | 'BUSY';
  currentTaskId?: string;
  currentTaskTitle?: string;
  runtimeProvider: string;
  assignedProvider: string;
  workingDirectory: string;
  terminalPane: string;
  currentCommand: string;
  currentFile: string;
  gitBranch: string;
  durationMs: number;
}

export interface TelemetryFileEvent {
  id: string;
  type: 'CREATED' | 'MODIFIED' | 'UPDATED';
  relativePath: string;
  lines: number;
  timestamp: string;
  workerName: string;
}

export interface TelemetryAiSessionInfo {
  sessionId: string;
  workerId: string;
  workerName: string;
  providerName: string;
  prompt: string;
  streamingOutput: string[];
  finalResponse?: string;
  toolCalls?: Array<{ toolName: string; durationMs: number; status: string }>;
  durationMs: number;
  tokenUsage?: number;
  tokenUsageDetails?: import('../application/telemetry/token_usage').TokenUsageDetails;
  workspacePath: string;
  status: 'IDLE' | 'STREAMING' | 'COMPLETED' | 'FAILED' | 'INTERRUPTED';
  startedAt: string;
}

export interface TelemetryWorkerBriefing {
  workerId: string;
  workerName: string;
  role: string;
  phase: 'IDLE' | 'EXECUTING' | 'COMPLETED' | 'FAILED' | 'INTERRUPTED';
  currentIntent?: string;
  latestReport?: string;
  decision?: string;
  risks: string[];
  collaborationSummary?: string;
  needsCeoDecision: boolean;
}

export interface TelemetryTeamMessage {
  id: string;
  senderId: string;
  senderName: string;
  recipientId?: string;
  recipientName?: string;
  messageType: string;
  summary: string;
  taskId?: string;
  timestamp: string;
}

export interface TelemetryUsageSummary {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  /** 'UNAVAILABLE' when no worker has completed a task yet — never fabricated. */
  source: 'PROVIDER' | 'ESTIMATED' | 'MIXED' | 'UNAVAILABLE';
  estimatedCostUSD: number;
  activeSessionCount: number;
}

export interface TelemetrySnapshot {
  timestamp: string;
  projectId?: string;
  businessGoal?: string;
  projectStatus: 'IDLE' | 'PLANNING' | 'EXECUTING' | 'COMPLETED' | 'FAILED';
  currentStage: string;
  progressPercent: number;
  estimatedCompletionMinutes: number;

  runtimeProviders: TelemetryRuntimeProviderInfo[];
  activeRuntimeProviderId: string;

  tasks: TelemetryTaskNode[];
  workers: TelemetryWorkerInfo[];
  aiSessions: TelemetryAiSessionInfo[];
  workerBriefings: TelemetryWorkerBriefing[];
  teamDiscussion: TelemetryTeamMessage[];
  fileEvents: TelemetryFileEvent[];
  verification?: VerificationResult;
  usage: TelemetryUsageSummary;
  recentEvents: DomainEvent[];
  systemConsoleLogs: Array<{ id: string; timestamp: string; level: string; message: string }>;

  metrics: {
    kernelStatus: 'ONLINE' | 'OFFLINE';
    totalWorkersCount: number;
    runningTasksCount: number;
    queuedTasksCount: number;
    memoryUsageMB: number;
    cpuLoadPercent: number;
  };
}

export interface ITelemetryAggregator {
  getSnapshot(): TelemetrySnapshot;
  setActiveRuntimeProvider(providerId: string): void;
  recordEvent(event: DomainEvent): void;
  logMessage(level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS', message: string): void;
}
