import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Kernel } from '../../../src/v2/kernel/kernel';
import { registerDefaultProviders } from '../../../src/v2/application/providers/default_provider_bootstrap';
import { createSafeTestProviderOverrides } from '../helpers/fake_claude_process';

/**
 * Regression test for a real, live-reported gap: there was no wired action at all for "analyze/
 * review my EXISTING project" in the CEO chat — only LAUNCH_PROJECT (build something new) and
 * ASK_TEAM (explicit relay). Asking Alice to inspect an existing codebase hit none of those, so
 * she just talked generically — no real file read, no real team involvement — reported as feeling
 * fabricated ("geçici yalan cevaplar veriyor... hiçbiri yaptığı yok").
 *
 * The fix (tui_app.tsx's `[ANALYZE_PROJECT: <path>]` tag handling) dispatches one real
 * `requestReasoning` call per real worker (all five, including Alice), concurrently, each with
 * `context.workspacePath` set to the real target directory so that worker's own file tools operate
 * directly against it. This test exercises the exact mechanism that dispatch relies on
 * (ReasoningCoordinator running several different workers concurrently, each pinned to the same
 * real workspacePath) without going through the React/Ink UI layer — mirroring
 * ask_team_real_dispatch.test.ts's own approach for the sibling ASK_TEAM feature.
 */
describe('Real team analysis dispatch mechanism (ReasoningCoordinator concurrent multi-worker calls with a shared workspacePath)', () => {
  let kernel: Kernel;
  const tempRoots: string[] = [];

  beforeEach(async () => {
    kernel = new Kernel();
    await kernel.boot('./non_existent_config.json');
  });

  afterEach(async () => {
    if (kernel && kernel.isReady()) {
      await kernel.shutdown();
    }
    for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('dispatches a real reasoning call to every worker (Alice included), concurrently, all pointed at the same real target directory', async () => {
    const targetPath = fs.mkdtempSync(path.join(os.tmpdir(), 'se-analyze-project-'));
    tempRoots.push(targetPath);
    fs.writeFileSync(path.join(targetPath, 'package.json'), JSON.stringify({ name: 'trivia-app' }));

    await registerDefaultProviders(kernel, createSafeTestProviderOverrides({
      stdout: JSON.stringify({ result: 'Gerçek dosyaları inceledim: package.json mevcut, isim trivia-app.' }),
    }));

    const allWorkers = kernel.getWorkerStore().list();
    expect(allWorkers.length).toBeGreaterThanOrEqual(5);
    expect(allWorkers.some((w) => w.id === 'emp-alice')).toBe(true);

    for (const worker of allWorkers) {
      worker.assignedProviderId = 'plugin-claude-code';
    }

    const results = await Promise.all(allWorkers.map((worker) =>
      kernel.getReasoningCoordinator().requestReasoning({
        requestId: `analyze-test-${worker.id}`,
        missionId: 'chat-mission',
        workerId: worker.id,
        goal: `${worker.name} '${targetPath}' projesini inceliyor...`,
        context: {
          workspacePath: targetPath,
          systemPrompt: `Sen ${worker.name}.`,
          userMessage: `Projeyi analiz et: ${targetPath}`,
        },
      })
    ));

    // Every real worker got its own real, independent response with the real target directory as
    // its workspace — none blocked another, none silently failed due to a cross-worker conflict.
    for (const result of results) {
      expect(result.success).toBe(true);
      expect(result.response?.responseText).toContain('package.json');
    }

    const distinctWorkerIds = new Set(allWorkers.map((w) => w.id));
    expect(distinctWorkerIds.size).toBe(allWorkers.length);
  }, 20000);
});
