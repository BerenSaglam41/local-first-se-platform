declare const __SE_OS_API_URL__: string;

import { DashboardState } from '../types/dashboard';

/**
 * Dashboard transport. It never fabricates a project, worker, session, event, or verification
 * result. The dashboard is live only when a real SE-OS telemetry endpoint is configured and
 * responds with a DashboardState-compatible payload.
 */
export class SeOsApiService {
  static unavailableState(reason = 'Live SE-OS telemetry endpoint is not configured.'): DashboardState {
    return {
      dataSource: 'UNAVAILABLE',
      connectionError: reason,
      projectId: '',
      businessGoal: '',
      projectStatus: 'IDLE',
      currentStage: '',
      estimatedCompletionMinutes: 0,
      progressPercent: 0,
      tasks: [],
      workers: [],
      aiSessions: [],
      workerBriefings: [],
      teamDiscussion: [],
      eventStream: [],
      fileChanges: [],
      verification: {
        status: 'IDLE',
        qualityScore: 0,
        passedStepsCount: 0,
        totalStepsCount: 0,
        steps: [],
        errors: [],
      },
      systemConsoleLogs: [],
      systemHealth: {
        kernelStatus: 'OFFLINE',
        runtimeProvider: 'Unavailable',
        totalWorkersCount: 0,
        runningTasksCount: 0,
        queuedTasksCount: 0,
        memoryUsageMB: 0,
        cpuLoadPercent: 0,
      },
    };
  }

  static fetchDashboardState(): DashboardState {
    return this.unavailableState();
  }

  static async fetchLiveDashboardState(): Promise<DashboardState> {
    const endpoint = (globalThis as any).__SE_OS_API_URL
      || (typeof __SE_OS_API_URL__ !== 'undefined' ? __SE_OS_API_URL__ : undefined)
      || 'http://127.0.0.1:4317/api/telemetry';
    try {
      const response = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (!response.ok) {
        throw new Error(`Telemetry endpoint returned HTTP ${response.status}`);
      }
      const payload = await response.json() as DashboardState;
      return { ...payload, dataSource: 'LIVE', connectionError: undefined };
    } catch (error: any) {
      return this.unavailableState(error?.message || 'Unable to connect to live SE-OS telemetry.');
    }
  }
}
