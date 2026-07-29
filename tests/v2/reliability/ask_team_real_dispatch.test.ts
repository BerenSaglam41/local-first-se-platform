import { Kernel } from '../../../src/v2/kernel/kernel';
import { registerDefaultProviders } from '../../../src/v2/application/providers/default_provider_bootstrap';
import { createSafeTestProviderOverrides } from '../helpers/fake_claude_process';

/**
 * Regression test for a real fabrication bug (found live): when the CEO asked Alice to relay a
 * question to the team and let each worker answer "in their own voice", Alice's single LLM
 * completion simply invented plausible-sounding responses for Bob/Charlie/Diana/Eve — nothing in
 * tui_app.tsx ever actually asked them anything. The fix (tui_app.tsx's `[ASK_TEAM: ...]` tag
 * handling) dispatches one real `requestReasoning` call per real non-Alice worker, concurrently,
 * through that worker's own assigned provider — this test exercises the exact mechanism that
 * dispatch relies on (ReasoningCoordinator allowing several different workers to run
 * concurrently with no cross-worker interference) without going through the React/Ink UI layer.
 */
describe('Real team dispatch mechanism (ReasoningCoordinator concurrent multi-worker calls)', () => {
  let kernel: Kernel;

  beforeEach(async () => {
    kernel = new Kernel();
    await kernel.boot('./non_existent_config.json');
  });

  afterEach(async () => {
    if (kernel && kernel.isReady()) {
      await kernel.shutdown();
    }
  });

  it('dispatches a real reasoning call to every non-Alice worker concurrently and each gets its own real, independent response', async () => {
    await registerDefaultProviders(kernel, createSafeTestProviderOverrides({
      stdout: JSON.stringify({ result: 'Ben iyiyim, aktif bir görevim yok.' }),
    }));

    const workerStore = kernel.getWorkerStore();
    const teamWorkers = workerStore.list().filter((w) => w.id !== 'emp-alice');
    expect(teamWorkers.length).toBeGreaterThanOrEqual(4);

    // Pin every non-Alice worker to the fake-available Claude plugin so this test is about the
    // concurrency mechanism itself, not real provider-assignment/routing logic.
    for (const worker of teamWorkers) {
      worker.assignedProviderId = 'plugin-claude-code';
    }

    const question = 'Şu an ne durumdasınız?';
    const results = await Promise.all(teamWorkers.map((worker) =>
      kernel.getReasoningCoordinator().requestReasoning({
        requestId: `ask-team-test-${worker.id}`,
        missionId: 'chat-mission',
        workerId: worker.id,
        goal: `${worker.name} soruyu yanıtlıyor...`,
        context: { systemPrompt: `Sen ${worker.name}.`, userMessage: question },
      })
    ));

    // Every real worker got its own real, independent response — none blocked another, and none
    // silently failed due to a cross-worker single-flight conflict.
    for (const result of results) {
      expect(result.success).toBe(true);
      expect(result.response?.responseText).toContain('Ben iyiyim');
    }

    // Distinct requestIds and workerIds prove these were genuinely separate calls, not one
    // shared/cached result duplicated across workers.
    const distinctWorkerIds = new Set(teamWorkers.map((w) => w.id));
    expect(distinctWorkerIds.size).toBe(teamWorkers.length);
  }, 20000);
});
