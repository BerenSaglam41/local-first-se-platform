import { EventEmitter } from 'events';
import {
  IRuntimePlugin as IActiveRuntimePlugin,
  RuntimePluginManifest,
  RuntimeCapability,
  RuntimeValidationResult,
  RuntimePluginHealth,
  RuntimeConfiguration,
  RuntimeAuthenticationStatus,
} from '../../contracts/iruntime_plugin_system';
import { IRuntimePlugin as ILegacyRuntimePlugin } from '../../contracts/iplugin_framework';
import { IEventStore } from '../../contracts/ievent_store';

export class LegacyPluginAdapter extends EventEmitter implements IActiveRuntimePlugin {
  private isInitialized = false;

  constructor(
    private legacyPlugin: ILegacyRuntimePlugin,
    private eventStore?: IEventStore
  ) {
    super();
  }

  async initialize(config?: RuntimeConfiguration): Promise<void> {
    await this.legacyPlugin.initialize();
    this.isInitialized = true;
    this.emitEvent('RuntimePluginInitialized', this.legacyPlugin.metadata().id, {});
  }

  async validate(): Promise<RuntimeValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const meta = this.legacyPlugin.metadata();

    if (!meta.id) errors.push('Plugin ID is missing');
    if (!meta.name) errors.push('Plugin name is missing');

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  async execute(taskPayload: Record<string, any>): Promise<Record<string, any>> {
    const workerId = taskPayload.workerId || 'unknown-worker';
    const prompt = taskPayload.context?.userMessage || taskPayload.prompt || taskPayload.title || 'Legacy Plugin Execution';
    
    this.emitEvent('RuntimeExecutionStarted', this.legacyPlugin.metadata().id, { workerId, prompt });

    try {
      const startTime = Date.now();
      const legacyResult = await this.legacyPlugin.execute(taskPayload);
      const durationMs = Date.now() - startTime;

      const success = legacyResult.status !== 'FAILURE' && legacyResult.status !== 'FAILED';
      
      const tokensConsumed = legacyResult.metrics?.tokensConsumed || legacyResult.tokenUsage || 0;
      const tokenUsage = {
        inputTokens: 0,
        outputTokens: tokensConsumed,
        totalTokens: tokensConsumed,
        source: 'ESTIMATED' as const,
      };

      const result = {
        success,
        pluginId: this.legacyPlugin.metadata().id,
        prompt,
        output: legacyResult.stdout || legacyResult.output || '',
        rawOutput: JSON.stringify(legacyResult),
        tokenUsage,
        error: success ? undefined : legacyResult.stderr || legacyResult.error || 'Execution failed',
        exitCode: legacyResult.exitCode ?? (success ? 0 : 1),
        durationMs: legacyResult.metrics?.durationMs || durationMs,
        timestamp: new Date().toISOString(),
      };

      this.emitEvent(success ? 'RuntimeExecutionCompleted' : 'RuntimeExecutionFailed', this.legacyPlugin.metadata().id, {
        workerId,
        prompt,
        success,
      });

      return result;
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : 'Execution failed';
      this.emitEvent('RuntimeExecutionFailed', this.legacyPlugin.metadata().id, { workerId, prompt, reason: error });
      return {
        success: false,
        pluginId: this.legacyPlugin.metadata().id,
        prompt,
        output: '',
        error,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async cancel(workerId: string): Promise<boolean> {
    return await this.legacyPlugin.stopWorker(workerId);
  }

  async heartbeat(): Promise<RuntimePluginHealth> {
    const healthStatus = await this.legacyPlugin.health();
    return {
      status: healthStatus.status === 'HEALTHY' ? 'Healthy' : healthStatus.status === 'DEGRADED' ? 'Degraded' : 'Unavailable',
      metrics: healthStatus.metrics,
      lastCheck: new Date().toISOString(),
    };
  }

  async shutdown(): Promise<void> {
    await this.legacyPlugin.shutdown();
    this.isInitialized = false;
  }

  capabilities(): RuntimeCapability[] {
    // Map legacy capability types (strings) to RuntimeCapability
    const legacyCaps = this.legacyPlugin.capabilities();
    const mapped: RuntimeCapability[] = [];
    if (legacyCaps.length > 0) {
      mapped.push('Reasoning');
    }
    // Also include other capabilities based on legacy capabilities
    return mapped;
  }

  metadata(): RuntimePluginManifest {
    const meta = this.legacyPlugin.metadata();
    return {
      id: meta.id,
      name: meta.name,
      version: meta.version,
      capabilities: this.capabilities(),
      minKernelVersion: meta.minKernelVersion || '2.0.0',
      maxKernelVersion: '2.9.9',
      healthCheckSupport: true,
      cancellationSupport: true,
    };
  }

  authenticationStatus?(): { status: RuntimeAuthenticationStatus; detail?: string } {
    return {
      status: 'AUTHENTICATED',
      detail: 'Dynamic Plugin loaded',
    };
  }

  private emitEvent(eventType: string, aggregateId: string, payload: Record<string, unknown>): void {
    const evt = {
      eventId: `evt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      aggregateId,
      eventType,
      version: 1,
      timestamp: new Date().toISOString(),
      actorId: 'LegacyPluginAdapter',
      payload: {
        pluginId: this.legacyPlugin.metadata().id,
        ...payload,
      },
    };
    this.emit(eventType, evt);
    if (this.eventStore) {
      this.eventStore.append(evt).catch(() => {});
    }
  }
}
