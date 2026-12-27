import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { TelemetryAggregator } from '../../application/telemetry/telemetry_aggregator';
import { TelemetrySnapshot } from '../../contracts/itelemetry_aggregator';

/** Small local-only read server for the browser dashboard. It exposes the same live snapshot the TUI reads. */
export class TelemetryHttpServer {
  private server?: Server;
  private port?: number;

  constructor(private telemetry: TelemetryAggregator, private allowedOrigins = new Set(['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5173', 'http://127.0.0.1:5173'])) {}

  async start(port: number = 4317, host = '127.0.0.1'): Promise<boolean> {
    if (this.server) return true;
    this.server = createServer((request, response) => this.handle(request, response));
    try {
      await new Promise<void>((resolve, reject) => {
        this.server!.once('error', reject);
        this.server!.listen(port, host, () => resolve());
      });
      const address = this.server.address();
      this.port = typeof address === 'object' && address ? address.port : port;
      return true;
    } catch {
      if (this.server.listening) this.server.close();
      this.server = undefined;
      return false;
    }
  }

  async stop(): Promise<void> {
    if (!this.server || !this.server.listening) {
      this.server = undefined;
      this.port = undefined;
      return;
    }
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = undefined;
    this.port = undefined;
  }

  getUrl(): string | undefined {
    return this.port ? `http://127.0.0.1:${this.port}/api/telemetry` : undefined;
  }

  private handle(request: IncomingMessage, response: ServerResponse): void {
    const origin = request.headers.origin;
    if (origin && this.allowedOrigins.has(origin)) response.setHeader('Access-Control-Allow-Origin', origin);
    if (origin && !this.allowedOrigins.has(origin)) {
      response.statusCode = 403;
      response.end('Forbidden');
      return;
    }
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET' || request.url !== '/api/telemetry') {
      response.statusCode = 404;
      response.end('Not Found');
      return;
    }
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.statusCode = 200;
    response.end(JSON.stringify(this.toDashboardState(this.telemetry.getSnapshot())));
  }

  private toDashboardState(snapshot: TelemetrySnapshot): Record<string, unknown> {
    return {
      dataSource: 'LIVE',
      projectId: snapshot.projectId || '',
      businessGoal: snapshot.businessGoal || '',
      projectStatus: snapshot.projectStatus,
      currentStage: snapshot.currentStage,
      estimatedCompletionMinutes: snapshot.estimatedCompletionMinutes,
      progressPercent: snapshot.progressPercent,
      tasks: snapshot.tasks,
      workers: snapshot.workers.map((worker) => ({
        id: worker.id,
        name: worker.name,
        role: worker.role,
        departmentId: worker.departmentId,
        departmentName: worker.departmentId.replace(/^dept-/, ''),
        status: worker.status === 'BUSY' ? 'EXECUTING' : 'IDLE',
        currentTaskId: worker.currentTaskId,
        currentTaskTitle: worker.currentTaskTitle,
        runtimeProvider: worker.runtimeProvider,
        currentWorkspace: worker.workingDirectory,
        durationMs: worker.durationMs,
      })),
      aiSessions: snapshot.aiSessions,
      workerBriefings: snapshot.workerBriefings,
      teamDiscussion: snapshot.teamDiscussion,
      eventStream: snapshot.recentEvents,
      fileChanges: [],
      verification: snapshot.verification ? {
        status: snapshot.verification.status,
        qualityScore: snapshot.verification.qualityScore,
        passedStepsCount: snapshot.verification.stepResults.filter((step) => step.passed).length,
        totalStepsCount: snapshot.verification.stepResults.length,
        steps: snapshot.verification.stepResults.map((step) => ({ name: step.name, category: step.category, passed: step.passed, message: step.message, durationMs: step.durationMs })),
        errors: snapshot.verification.errors,
      } : { status: 'IDLE', qualityScore: 0, passedStepsCount: 0, totalStepsCount: 0, steps: [], errors: [] },
      systemConsoleLogs: snapshot.systemConsoleLogs,
      systemHealth: {
        kernelStatus: snapshot.metrics.kernelStatus,
        runtimeProvider: snapshot.runtimeProviders.find((provider) => provider.id === snapshot.activeRuntimeProviderId)?.name || 'Unavailable',
        totalWorkersCount: snapshot.metrics.totalWorkersCount,
        runningTasksCount: snapshot.metrics.runningTasksCount,
        queuedTasksCount: snapshot.metrics.queuedTasksCount,
        memoryUsageMB: snapshot.metrics.memoryUsageMB,
        cpuLoadPercent: snapshot.metrics.cpuLoadPercent,
      },
    };
  }
}
