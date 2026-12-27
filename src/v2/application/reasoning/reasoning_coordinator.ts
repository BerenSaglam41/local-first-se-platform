import { EventEmitter } from 'events';
import {
  ReasoningRequest,
  ReasoningResponse,
  ReasoningResult,
  ReasoningPolicy,
} from '../../contracts/ireasoning_pipeline';
import { IRuntimeSelectionStrategy } from '../../contracts/iruntime_selection_strategy';
import { WorkerAwareRuntimeSelectionStrategy } from './worker_aware_runtime_selection_strategy';
import { RuntimePluginSystemManager } from '../plugins/runtime_plugin_system_manager';
import { WorkerStore } from '../worker/worker_store';
import { IEventStore } from '../../contracts/ievent_store';
import { WorkerTerminalLog } from '../worker/worker_terminal_log';
import { estimateTokenUsage, TokenUsageDetails } from '../telemetry/token_usage';

/**
 * Executes real reasoning requests through whichever plugin is assigned to the request's worker.
 * At most one request per real, registered worker runs at a time — enforced by Worker.
 * beginExecution() itself (see ADR-0005), not just by callers being careful. Ad-hoc planning
 * reasoning (workerId not present in WorkerStore, e.g. AutonomousPlanner's 'emp-planner') passes
 * through ungated: it isn't "an employee executing a task," so the single-flight guarantee
 * doesn't apply to it.
 */
export class ReasoningCoordinator extends EventEmitter {
  private selectionStrategy: IRuntimeSelectionStrategy;
  private activeRequests = new Map<string, ReasoningRequest>();
  private defaultPolicy: ReasoningPolicy = {
    // 60s was measured, via the real installed Claude Code CLI, to be far too short for a
    // genuine complex prompt (a real architecture-generation call took ~125s to legitimately
    // finish with code 0 and real output) — every such call was being killed mid-flight and
    // misreported as a failure, with an unrelated harmless CLI startup warning ("no stdin data
    // received in 3s") coincidentally being the only captured stderr, making it look like a
    // stdin bug rather than what it actually was: an unrealistic default timeout (M29.1 Fix #3).
    maxTimeoutMs: 240000,
    maxConcurrentRequests: 5,
    retryCount: 2,
    backoffMs: 500,
  };
  // Bounds worst-case spend on a single failed request: without this, one failure retries the
  // *entire* prompt against every other registered Reasoning-capable provider in sequence, with
  // no ceiling — a real gap identified by comparison against OpenHands' per-run budget ceiling.
  private static readonly MAX_FALLBACK_ATTEMPTS = 2;

  constructor(
    private pluginSystemManager: RuntimePluginSystemManager,
    private workerStore: WorkerStore,
    private eventStore?: IEventStore,
    selectionStrategy?: IRuntimeSelectionStrategy,
    private terminalLog?: WorkerTerminalLog
  ) {
    super();
    this.selectionStrategy = selectionStrategy || new WorkerAwareRuntimeSelectionStrategy(pluginSystemManager, workerStore);
  }

  /** Real cancellation: kills the worker's actual in-flight process via the owning plugin. */
  async cancelForWorker(workerId: string): Promise<boolean> {
    const worker = this.workerStore.get(workerId);
    const execution = worker?.activeExecution;
    if (!worker || !execution) return false;

    const plugin = this.pluginSystemManager.getPlugin(execution.pluginId);
    await plugin?.cancel(workerId);

    this.activeRequests.delete(execution.requestId);
    worker.completeExecution('INTERRUPTED', {
      durationMs: Date.now() - new Date(execution.startedAt).getTime(),
    });
    this.terminalLog?.writeLine(workerId, `\n[${new Date().toISOString()}] ^C interrupted by user`);
    this.emitEvent('ReasoningCancelled', execution.requestId, { workerId });
    return true;
  }

  getActiveExecutionForWorker(workerId: string) {
    return this.workerStore.get(workerId)?.activeExecution;
  }

  async requestReasoning(request: ReasoningRequest): Promise<ReasoningResult> {
    if (this.activeRequests.size >= this.defaultPolicy.maxConcurrentRequests) {
      const err = `Reasoning concurrency limit reached (${this.defaultPolicy.maxConcurrentRequests})`;
      this.emitEvent('ReasoningFailed', request.requestId, { reason: err });
      return { success: false, error: err };
    }

    const worker = this.workerStore.get(request.workerId);
    if (worker?.isBusy) {
      const err = `Worker '${request.workerId}' is already executing task '${worker.activeExecution!.taskId}' — cannot start a concurrent request.`;
      this.emitEvent('ReasoningFailed', request.requestId, { reason: err });
      return { success: false, error: err };
    }

    this.activeRequests.set(request.requestId, request);
    this.emitEvent('ReasoningRequested', request.requestId, {
      missionId: request.missionId,
      workerId: request.workerId,
      goal: request.goal,
    });

    const plugin = await this.selectionStrategy.selectPlugin('Reasoning', request);
    if (!plugin) {
      this.activeRequests.delete(request.requestId);
      const err = 'No active Runtime Plugin found with capability Reasoning';
      this.emitEvent('ReasoningFailed', request.requestId, { reason: err });
      return { success: false, error: err };
    }

    const startedAt = new Date().toISOString();
    if (worker) {
      worker.beginExecution({
        executionId: `exec-${request.requestId}`,
        requestId: request.requestId,
        taskId: request.taskId || request.requestId,
        goal: request.goal,
        pluginId: plugin.metadata().id,
        startedAt,
      });
    }

    this.emitEvent('ReasoningStarted', request.requestId, {
      pluginId: plugin.metadata().id,
      workerId: request.workerId,
    });
    // Not the real invoked command line — each provider builds its own CLI args (see
    // CliRuntimePluginConfig.buildArgs), which isn't threaded back out of the plugin today.
    this.terminalLog?.writeLine(
      request.workerId,
      `[${startedAt}] ${plugin.metadata().name} <- "${request.goal.slice(0, 160).replace(/\n/g, ' ')}"`
    );

    const startTime = Date.now();
    const timeoutMs = request.timeoutMs || this.defaultPolicy.maxTimeoutMs;

    try {
      const execRes = await plugin.execute({
        title: request.goal,
        prompt: request.goal,
        context: request.context,
        workspacePath: request.context?.workspacePath,
        workerId: request.workerId,
        timeoutMs,
        conversationSessionId: request.context?.conversationSessionId,
        resumeConversation: request.context?.resumeConversation,
        environment: request.context?.environment,
        onOutputChunk: (_stream: 'stdout' | 'stderr', chunk: string) =>
          this.terminalLog?.append(request.workerId, chunk),
      });
      let finalExecRes = execRes;
      let finalPluginId = plugin.metadata().id;

      if (!finalExecRes.success) {
        const fallbacks = this.pluginSystemManager
          .getPluginsByCapability('Reasoning')
          .filter((p) => p.metadata().id !== plugin.metadata().id)
          .slice(0, ReasoningCoordinator.MAX_FALLBACK_ATTEMPTS);
        for (const fbPlugin of fallbacks) {
          this.terminalLog?.writeLine(
            request.workerId,
            `\n[Fallback] Primary provider '${finalPluginId}' failed. Retrying with fallback '${fbPlugin.metadata().id}'...`
          );
          this.emitEvent('ReasoningFallbackAttempted', request.requestId, {
            primaryPluginId: finalPluginId,
            fallbackPluginId: fbPlugin.metadata().id,
          });
          // Without this, cancelForWorker() would still look up the ORIGINAL (already-finished)
          // plugin during this fallback attempt and silently fail to cancel the real, currently
          // running process — see Worker.updateActiveExecutionPluginId's own docstring.
          worker?.updateActiveExecutionPluginId(fbPlugin.metadata().id);
          try {
            const fbRes = await fbPlugin.execute({
              title: request.goal,
              prompt: request.goal,
              context: request.context,
              workspacePath: request.context?.workspacePath,
              workerId: request.workerId,
              timeoutMs,
              conversationSessionId: request.context?.conversationSessionId,
              resumeConversation: request.context?.resumeConversation,
              environment: request.context?.environment,
              onOutputChunk: (_stream: 'stdout' | 'stderr', chunk: string) =>
                this.terminalLog?.append(request.workerId, chunk),
            });
            if (fbRes.success) {
              finalExecRes = fbRes;
              finalPluginId = fbPlugin.metadata().id;
              break;
            }
          } catch (_fbErr) {
            // Ignore single fallback error and try next candidate
          }
        }
      }

      const durationMs = Date.now() - startTime;
      this.activeRequests.delete(request.requestId);
      this.terminalLog?.writeLine(
        request.workerId,
        `\n[exit ${finalExecRes.exitCode ?? (finalExecRes.success ? 0 : 1)}] duration=${durationMs}ms`
      );

      const tokenUsageDetails: TokenUsageDetails = finalExecRes.tokenUsage?.source
        ? finalExecRes.tokenUsage
        : estimateTokenUsage(finalExecRes.output || '');
      const tokenUsage = tokenUsageDetails.totalTokens;
      const response: ReasoningResponse = {
        requestId: request.requestId,
        responseText: finalExecRes.output || 'Reasoning completed',
        structuredOutput: finalExecRes,
        executionMetadata: {
          pluginId: finalPluginId,
          workerId: request.workerId,
          durationMs,
          tokenUsage,
          tokenUsageDetails,
        },
        warnings: [],
        errors: finalExecRes.success ? [] : [finalExecRes.error || 'Execution error'],
      };

      worker?.completeExecution(finalExecRes.success ? 'COMPLETED' : 'FAILED', {
        durationMs,
        tokenUsage,
        tokenUsageDetails,
        responseSnippet: (finalExecRes.output || '').trim().replace(/\s+/g, ' ').slice(0, 300) || undefined,
      });

      this.emitEvent(finalExecRes.success ? 'ReasoningCompleted' : 'ReasoningFailed', request.requestId, {
        durationMs,
        pluginId: finalPluginId,
        reason: finalExecRes.success ? undefined : response.errors[0],
      });

      return { success: finalExecRes.success, response, error: finalExecRes.success ? undefined : response.errors[0] };
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      this.activeRequests.delete(request.requestId);
      worker?.completeExecution('FAILED', { durationMs });

      if (err.message && err.message.includes('timeout')) {
        this.emitEvent('ReasoningTimedOut', request.requestId, { timeoutMs, durationMs });
      } else {
        this.emitEvent('ReasoningFailed', request.requestId, { reason: err.message });
      }

      return {
        success: false,
        error: err.message || 'Unknown reasoning failure',
      };
    }
  }

  cancelReasoning(requestId: string): boolean {
    const req = this.activeRequests.get(requestId);
    if (req) {
      this.activeRequests.delete(requestId);
      this.emitEvent('ReasoningCancelled', requestId, {});
      return true;
    }
    return false;
  }

  setSelectionStrategy(strategy: IRuntimeSelectionStrategy): void {
    this.selectionStrategy = strategy;
  }

  getSelectionStrategy(): IRuntimeSelectionStrategy {
    return this.selectionStrategy;
  }

  getActiveRequestsCount(): number {
    return this.activeRequests.size;
  }

  private emitEvent(eventType: string, aggregateId: string, payload: any): void {
    const evt = {
      eventId: `evt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      aggregateId,
      eventType,
      version: 1,
      timestamp: new Date().toISOString(),
      actorId: 'ReasoningCoordinator',
      payload,
    };
    this.emit(eventType, evt);
    if (this.eventStore) {
      this.eventStore.append(evt).catch(() => {});
    }
  }
}
