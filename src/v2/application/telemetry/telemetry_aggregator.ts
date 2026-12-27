import * as os from 'os';
import {
  ITelemetryAggregator,
  TelemetrySnapshot,
  TelemetryRuntimeProviderInfo,
  TelemetryWorkerInfo,
  TelemetryAiSessionInfo,
  TelemetryTaskNode,
  TelemetryFileEvent,
  TelemetryUsageSummary,
  TelemetryWorkerBriefing,
  TelemetryTeamMessage,
} from '../../contracts/itelemetry_aggregator';
import { IEventStore, DomainEvent } from '../../contracts/ievent_store';
import { ProjectLifecycleOrchestrator } from '../project/project_lifecycle_orchestrator';
import { MissionExecutionOrchestrator } from '../missions/mission_execution_orchestrator';
import { VerificationPipeline } from '../verification/verification_pipeline';
import { WorkerStore } from '../worker/worker_store';
import { ProviderRegistry } from '../providers/provider_registry';
import { WorkerTerminalLog } from '../worker/worker_terminal_log';
import { GitBranchCache } from '../../infrastructure/telemetry/git_branch_cache';
import { TaskOutcomeProjector } from './task_outcome_projector';
import { CollaborationEngine } from '../collaboration/collaboration_engine';

const HIDDEN_REASONING_LINE = /<\/?think>|chain[- ]of[- ]thought|^\s*(analysis|reasoning)\s*:/i;

function displayableTerminalLines(lines: string[]): string[] {
  let insideHiddenBlock = false;
  return lines.filter((line) => {
    if (/<think>/i.test(line)) insideHiddenBlock = true;
    const hidden = insideHiddenBlock || HIDDEN_REASONING_LINE.test(line);
    if (/<\/think>/i.test(line)) insideHiddenBlock = false;
    return !hidden;
  });
}

function sanitizeProviderText(text?: string): string | undefined {
  if (!text) return undefined;
  const lines = displayableTerminalLines(text.split(/\r?\n/));
  return lines.join('\n').trim() || undefined;
}

function extractExplicitReport(text?: string): { decision?: string; risks: string[]; needsCeoDecision: boolean } {
  if (!text) return { risks: [], needsCeoDecision: false };
  const decision = text.match(/^\s*DECISION:\s*(.+)$/im)?.[1]?.trim();
  const risks = Array.from(text.matchAll(/^\s*RISK:\s*(.+)$/gim)).map((match) => match[1].trim());
  const needsCeoDecision = /^\s*CEO_DECISION_REQUIRED:\s*true\s*$/im.test(text);
  return { decision, risks, needsCeoDecision };
}

export class TelemetryAggregator implements ITelemetryAggregator {
  private activeRuntimeProviderId = 'plugin-claude-code';
  private logs: Array<{ id: string; timestamp: string; level: string; message: string }> = [];
  private events: DomainEvent[] = [];
  private gitBranchCache: GitBranchCache;

  constructor(
    private eventStore?: IEventStore,
    private projectOrchestrator?: ProjectLifecycleOrchestrator,
    private missionOrchestrator?: MissionExecutionOrchestrator,
    private verificationPipeline?: VerificationPipeline,
    private workerStore?: WorkerStore,
    private providerRegistry?: ProviderRegistry,
    private terminalLog?: WorkerTerminalLog,
    gitBranchCache?: GitBranchCache,
    private taskOutcomeProjector?: TaskOutcomeProjector,
    private collaborationEngine?: CollaborationEngine
  ) {
    this.gitBranchCache = gitBranchCache || new GitBranchCache();
    this.logMessage('INFO', '[Kernel] SE-OS v2.0 TelemetryAggregator initialized (ONLINE)');

    if (this.eventStore && typeof (this.eventStore as any).subscribe === 'function') {
      (this.eventStore as any).subscribe((event: DomainEvent) => this.recordEvent(event));
    }
  }

  setActiveRuntimeProvider(providerId: string): void {
    this.activeRuntimeProviderId = providerId;
    this.logMessage('INFO', `Active Runtime Provider set to '${providerId}'`);
  }

  recordEvent(event: DomainEvent): void {
    this.events.unshift(event);
    if (this.events.length > 50) this.events.pop();

    this.logMessage(this.severityForEventType(event.eventType), `[${event.actorId}] ${event.eventType} (${event.aggregateId})`);
  }

  // Without this, an event like CollaborationEngine's CollaborationStalled (see
  // collaboration_engine.ts askQuestion()) reached this same log stream but was indistinguishable
  // from routine INFO noise and could scroll out of the 100-line cap before anyone noticed a real
  // worker-to-worker stall.
  private severityForEventType(eventType: string): 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS' {
    if (/passed|completed|approved|repaired/i.test(eventType)) return 'SUCCESS';
    if (/failed|blocked|rejected|stalled|conflict/i.test(eventType)) return 'WARN';
    return 'INFO';
  }

  logMessage(level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS', message: string): void {
    const time = new Date().toLocaleTimeString();
    this.logs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: time,
      level,
      message,
    });
    if (this.logs.length > 100) this.logs.pop();
  }

  getSnapshot(): TelemetrySnapshot {
    const memoryMB = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);

    const runtimeProviders: TelemetryRuntimeProviderInfo[] = this.providerRegistry
      ? this.providerRegistry.listProviders().map((p) => ({
          id: p.id,
          name: p.name,
          version: p.version || 'unknown',
          installed: p.installed,
          active: p.id === this.activeRuntimeProviderId,
          authentication: p.authentication,
          authenticationDetail: p.authenticationDetail,
        }))
      : [];

    const allWorkers = this.workerStore?.list() || [];
    const workers: TelemetryWorkerInfo[] = allWorkers.map((w) => {
      const execution = w.activeExecution;
      const providerName = runtimeProviders.find((p) => p.id === w.assignedProviderId)?.name || w.assignedProviderId || 'unassigned';
      const workingDirectory = execution?.workspacePath || '';
      const gitBranch = this.gitBranchCache.getSync(execution?.workspacePath);
      const lastHistoryEntry = w.history[0];

      return {
        id: w.id,
        name: w.name,
        role: w.role,
        skills: w.skills,
        cliProfilePath: w.cliProfilePath,
        departmentId: `dept-${w.department.toLowerCase()}`,
        status: execution ? 'BUSY' : 'IDLE',
        currentTaskId: execution?.taskId,
        currentTaskTitle: execution?.goal,
        runtimeProvider: providerName,
        assignedProvider: providerName,
        workingDirectory,
        terminalPane: `PID ${w.process.pid}`,
        // Not the real invoked command line: each provider builds its own CLI args (Claude/Gemini
        // use `-p`, Codex uses `exec`, etc. — see CliRuntimePluginConfig.buildArgs), and that
        // real command isn't threaded back out of the plugin today. Stating a goal-directed
        // description instead of a fabricated flag syntax avoids implying a specific CLI
        // invocation this worker's actual provider may not use.
        currentCommand: execution ? `${providerName}: ${execution.goal.slice(0, 80)}` : 'idle',
        currentFile: lastHistoryEntry?.filesTouched?.slice(-1)[0] || '',
        gitBranch,
        durationMs: execution ? Date.now() - new Date(execution.startedAt).getTime() : 0,
      };
    });

    // A worker has a session worth showing if it's currently active OR has ever completed/failed/
    // been interrupted on a task — matches the field's own status union, so a finished session
    // stays visible after the fact instead of vanishing the instant work completes.
    const aiSessions: TelemetryAiSessionInfo[] = allWorkers
      .filter((w) => w.activeExecution || w.history.length > 0)
      .map((w) => {
        const execution = w.activeExecution;
        const lastEntry = w.history[0];
        // The projector's outcome reflects MissionExecutionOrchestrator's own final verdict
        // (review/repair/verification all accounted for), which can overturn a history entry
        // ReasoningCoordinator recorded before any of that ran (see task_outcome_projector.ts).
        // Only consult it for a finished task (lastEntry), never in place of the live 'STREAMING'
        // check, since a currently-running task naturally has no projected outcome yet.
        const projectedOutcome = lastEntry ? this.taskOutcomeProjector?.getOutcome(lastEntry.taskId)?.outcome : undefined;
        const status: TelemetryAiSessionInfo['status'] = execution
          ? 'STREAMING'
          : projectedOutcome === 'FAILED' || projectedOutcome === 'BLOCKED'
            ? 'FAILED'
            : projectedOutcome === 'COMPLETED'
              ? 'COMPLETED'
              : lastEntry?.outcome === 'FAILED'
                ? 'FAILED'
                : lastEntry?.outcome === 'INTERRUPTED'
                  ? 'INTERRUPTED'
                  : 'COMPLETED';

        return {
          sessionId: `session-${w.id}-${execution?.taskId || lastEntry?.taskId || 'session'}`,
          workerId: w.id,
          workerName: w.name,
          providerName: runtimeProviders.find((p) => p.id === w.assignedProviderId)?.name || w.assignedProviderId || 'unassigned',
          prompt: execution?.goal || lastEntry?.goal || '',
          finalResponse: sanitizeProviderText(lastEntry?.responseSnippet),
          streamingOutput: displayableTerminalLines(this.terminalLog?.readTail(w.id, 8) || []),
          durationMs: lastEntry?.durationMs ?? (execution ? Date.now() - new Date(execution.startedAt).getTime() : 0),
          tokenUsage: w.tokenUsageTotal,
          tokenUsageDetails: w.tokenUsageDetails,
          workspacePath: execution?.workspacePath || '',
          status,
          startedAt: execution?.startedAt || new Date().toISOString(),
        };
      });

    const collaborationMessages = this.collaborationEngine?.listRecentMessages(50) || [];
    const workerNames = new Map(allWorkers.map((worker) => [worker.id, worker.name]));
    const teamDiscussion: TelemetryTeamMessage[] = collaborationMessages.map((message) => ({
      id: message.id,
      senderId: message.senderId,
      senderName: workerNames.get(message.senderId) || message.senderId,
      recipientId: message.recipientId,
      recipientName: message.recipientId ? workerNames.get(message.recipientId) || message.recipientId : undefined,
      messageType: message.messageType,
      summary: message.summary,
      taskId: message.taskId,
      timestamp: message.timestamp,
    }));

    const workerBriefings: TelemetryWorkerBriefing[] = allWorkers.map((worker) => {
      const execution = worker.activeExecution;
      const lastEntry = worker.history[0];
      const workerMessages = collaborationMessages.filter(
        (message) => message.senderId === worker.id || message.recipientId === worker.id
      );
      const riskMessage = workerMessages.find((message) =>
        message.messageType === 'BLOCKER' || message.messageType === 'WARNING' || message.messageType === 'FAILURE'
      );
      const latestMessage = workerMessages[0];
      const latestReport = sanitizeProviderText(lastEntry?.responseSnippet);
      const explicitReport = extractExplicitReport(latestReport);
      const phase: TelemetryWorkerBriefing['phase'] = execution
        ? 'EXECUTING'
        : lastEntry?.outcome || 'IDLE';

      return {
        workerId: worker.id,
        workerName: worker.name,
        role: worker.role,
        phase,
        currentIntent: execution?.goal,
        latestReport,
        decision: explicitReport.decision,
        risks: [...explicitReport.risks, ...(riskMessage ? [riskMessage.summary] : [])],
        collaborationSummary: latestMessage?.summary,
        needsCeoDecision: explicitReport.needsCeoDecision || workerMessages.some((message) => message.payload?.needsCeoDecision === true),
      };
    });

    const fileEvents: TelemetryFileEvent[] = allWorkers
      .flatMap((w) =>
        w.history.flatMap((h) =>
          (h.filesTouched || []).map((path) => ({
            id: `fe-${w.id}-${h.taskId}-${path}`,
            type: 'CREATED' as const,
            relativePath: path,
            lines: 0,
            timestamp: h.timestamp,
            workerName: w.name,
          }))
        )
      )
      .slice(-20);

    // activeProjects stores ProjectExecutionState directly; projectHistory stores
    // ProjectExecutionResult ({ state, reports, ... }). Normalize both shapes before reading
    // telemetry. The old code treated an active state as a result, causing the dashboard to say
    // "No active project" while a real CLI subprocess was busy.
    const activeState = (this.projectOrchestrator as any)
      ? (Array.from((this.projectOrchestrator as any).activeProjects?.values?.() || []).slice(-1)[0] as any)
      : undefined;
    const activeProjectState = activeState
      ? { state: activeState }
      : ((Array.from((this.projectOrchestrator as any)?.projectHistory?.values?.() || []).slice(-1)[0] as any) || undefined);

    const projectStatus = activeProjectState?.state?.status;
    const firstPlan = activeProjectState?.state?.executionPlans
      ? (Object.values(activeProjectState.state.executionPlans)[0] as any)
      : undefined;
    const tasks: TelemetryTaskNode[] = firstPlan?.tasks
      ? firstPlan.tasks.map((t: any) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          requiredCapability: t.requiredCapability,
          priority: t.priority,
          status: t.status,
          dependencies: t.dependencies,
        }))
      : [];

    const firstExecutionResult = activeProjectState?.state?.executionResults
      ? (Object.values(activeProjectState.state.executionResults)[0] as any)
      : undefined;

    const lastVerification = this.verificationPipeline?.getLastResult();

    // Aggregated straight from each worker's own accumulated tokenUsageTotal/tokenUsageDetails
    // (real provider-reported or explicitly-marked-estimated counts from token_usage.ts) — never
    // a number invented for display. Source stays 'UNAVAILABLE' until a worker actually finishes
    // a task, so the status line can say "no usage yet" instead of showing a fake zero as real.
    const workersWithUsage = allWorkers.filter((w) => w.tokenUsageTotal > 0 || w.tokenUsageDetails);
    const usageSources = new Set(workersWithUsage.map((w) => w.tokenUsageDetails?.source).filter(Boolean));
    const usage: TelemetryUsageSummary = {
      inputTokens: workersWithUsage.reduce((sum, w) => sum + (w.tokenUsageDetails?.inputTokens || 0), 0),
      outputTokens: workersWithUsage.reduce((sum, w) => sum + (w.tokenUsageDetails?.outputTokens || 0), 0),
      cachedInputTokens: workersWithUsage.reduce((sum, w) => sum + (w.tokenUsageDetails?.cachedInputTokens || 0), 0),
      totalTokens: allWorkers.reduce((sum, w) => sum + (w.tokenUsageTotal || 0), 0),
      source: workersWithUsage.length === 0
        ? 'UNAVAILABLE'
        : usageSources.size > 1
          ? 'MIXED'
          : ((usageSources.values().next().value as TelemetryUsageSummary['source'] | undefined) ?? 'ESTIMATED'),
      // Same $0.005 / 1K token convention already used for planning-time estimates in
      // execution_policy_engine.ts and cost_estimator.ts, applied here to real accumulated usage.
      estimatedCostUSD: Number(((allWorkers.reduce((sum, w) => sum + (w.tokenUsageTotal || 0), 0) / 1000) * 0.005).toFixed(4)),
      activeSessionCount: allWorkers.filter((w) => !!w.activeExecution).length,
    };

    const completedTasksCount = tasks.filter((t) => t.status === 'COMPLETED').length;
    const runningTasksCount = tasks.filter((t) => t.status === 'RUNNING' || t.status === 'IN_PROGRESS' || t.status === 'EXECUTING').length;
    const queuedTasksCount = tasks.filter((t) => t.status === 'PENDING' || t.status === 'BACKLOG' || t.status === 'QUEUED').length;

    const computedProgress = projectStatus === 'COMPLETED'
      ? 100
      : tasks.length > 0
        ? Math.round((completedTasksCount / tasks.length) * 100)
        : projectStatus ? 15 : 0;

    const computedStage = projectStatus === 'COMPLETED'
      ? 'Project Completed'
      : tasks.length > 0
        ? `Executing Tasks (${completedTasksCount}/${tasks.length})`
        : projectStatus ? 'Initializing Mission' : 'No active project';

    return {
      timestamp: new Date().toISOString(),
      projectId: activeProjectState?.state?.projectId,
      businessGoal: activeProjectState?.state?.goal,
      projectStatus: projectStatus === 'COMPLETED' ? 'COMPLETED' : projectStatus === 'FAILED' ? 'FAILED' : projectStatus ? 'EXECUTING' : 'IDLE',
      currentStage: computedStage,
      progressPercent: computedProgress,
      estimatedCompletionMinutes: projectStatus === 'COMPLETED' ? 0 : projectStatus ? Math.max(1, tasks.length - completedTasksCount) : 0,
      runtimeProviders,
      activeRuntimeProviderId: this.activeRuntimeProviderId,
      tasks,
      workers,
      aiSessions,
      workerBriefings,
      teamDiscussion,
      fileEvents,
      verification: lastVerification,
      usage,
      recentEvents: this.events.slice(0, 15),
      systemConsoleLogs: this.logs.slice(0, 20),
      metrics: {
        kernelStatus: 'ONLINE',
        totalWorkersCount: workers.length,
        runningTasksCount,
        queuedTasksCount,
        memoryUsageMB: memoryMB,
        cpuLoadPercent: parseFloat((os.loadavg()[0] || 0).toFixed(2)),
      },
    };
  }
}
