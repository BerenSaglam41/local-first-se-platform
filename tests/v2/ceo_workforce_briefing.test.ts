import { TelemetryAggregator } from '../../src/v2/application/telemetry/telemetry_aggregator';
import { WorkerStore } from '../../src/v2/application/worker/worker_store';
import { CollaborationEngine } from '../../src/v2/application/collaboration/collaboration_engine';
import { WorkerTerminalLog } from '../../src/v2/application/worker/worker_terminal_log';
import * as fs from 'fs';

describe('CEO workforce briefing read model', () => {
  it('projects real active work and provider response without inventing hidden reasoning', async () => {
    const workers = new WorkerStore();
    const bob = workers.register('emp-bob', 'Bob', 'Software Engineer', 'Backend');
    bob.beginExecution({
      executionId: 'exec-1',
      requestId: 'req-1',
      taskId: 'task-1',
      goal: 'Inspect the authentication middleware and coordinate a secure implementation',
      pluginId: 'plugin-test',
      startedAt: new Date().toISOString(),
    });

    const alice = workers.register('emp-alice', 'Alice', 'Planner / Architect', 'Architecture');
    alice.beginExecution({
      executionId: 'exec-2',
      requestId: 'req-2',
      taskId: 'task-2',
      goal: 'Define the architecture decision for the authentication boundary',
      pluginId: 'plugin-test',
      startedAt: new Date().toISOString(),
    });
    alice.completeExecution('COMPLETED', {
      durationMs: 10,
      responseSnippet: 'The authentication boundary belongs in the shared middleware layer.',
    });

    const collaboration = new CollaborationEngine();
    await collaboration.askQuestion('q-1', 'emp-bob', 'emp-alice', 'mission-1', 'Should auth validation stay centralized?', 'task-1');

    const snapshot = new TelemetryAggregator(undefined, undefined, undefined, undefined, workers, undefined, undefined, undefined, undefined, collaboration).getSnapshot();

    const bobBriefing = snapshot.workerBriefings.find((briefing) => briefing.workerId === 'emp-bob');
    expect(bobBriefing).toEqual(expect.objectContaining({
      workerId: 'emp-bob',
      phase: 'EXECUTING',
      currentIntent: 'Inspect the authentication middleware and coordinate a secure implementation',
      needsCeoDecision: false,
    }));
    expect(bobBriefing?.decision).toBeUndefined();
    expect(bobBriefing?.risks).toEqual([]);

    const aliceBriefing = snapshot.workerBriefings.find((briefing) => briefing.workerId === 'emp-alice');
    expect(aliceBriefing?.latestReport).toBe('The authentication boundary belongs in the shared middleware layer.');
    expect(aliceBriefing?.latestReport).not.toContain('Define the architecture decision');

    expect(snapshot.teamDiscussion).toEqual(expect.arrayContaining([
      expect.objectContaining({
        senderId: 'emp-bob',
        recipientId: 'emp-alice',
        messageType: 'QUESTION',
        summary: 'Should auth validation stay centralized?',
      }),
    ]));
  });

  it('does not expose an empty workforce as a fabricated CEO report', () => {
    const snapshot = new TelemetryAggregator(undefined, undefined, undefined, undefined, new WorkerStore()).getSnapshot();

    expect(snapshot.workerBriefings).toEqual([]);
    expect(snapshot.teamDiscussion).toEqual([]);
  });

  it('keeps explicit provider decisions and risks, while filtering hidden reasoning markers from terminal display', () => {
    const workers = new WorkerStore();
    const alice = workers.register('emp-alice', 'Alice', 'Planner / Architect', 'Architecture');
    alice.beginExecution({ executionId: 'exec-3', requestId: 'req-3', taskId: 'task-3', goal: 'Plan the release boundary', pluginId: 'plugin-test', startedAt: new Date().toISOString() });
    alice.completeExecution('COMPLETED', {
      durationMs: 1,
      responseSnippet: 'DECISION: Keep release verification behind the quality gate.\nRISK: Provider credentials must remain local.\nCEO_DECISION_REQUIRED: true',
    });

    const logDir = './.se_workspaces/briefing-test-logs';
    fs.rmSync(logDir, { recursive: true, force: true });
    const terminalLog = new WorkerTerminalLog(logDir);
    terminalLog.writeLine('emp-alice', '<think>private reasoning</think>');
    terminalLog.writeLine('emp-alice', '[tool] reading release config');

    const snapshot = new TelemetryAggregator(undefined, undefined, undefined, undefined, workers, undefined, terminalLog).getSnapshot();
    const briefing = snapshot.workerBriefings[0];
    expect(briefing.decision).toBe('Keep release verification behind the quality gate.');
    expect(briefing.risks).toContain('Provider credentials must remain local.');
    expect(briefing.needsCeoDecision).toBe(true);
    expect(snapshot.aiSessions[0].streamingOutput).toEqual(['[tool] reading release config']);
    fs.rmSync(logDir, { recursive: true, force: true });
  });
});
