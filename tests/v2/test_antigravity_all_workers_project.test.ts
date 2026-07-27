import { Kernel } from '../../src/v2/kernel/kernel';
import { createSpawnRecorder, createFakeClaudeSpawner, FakeCliDetector } from './helpers/fake_claude_process';
import { CliRuntimePlugin } from '../../src/v2/application/plugins/cli_runtime_plugin';
import * as fs from 'fs';

describe('SE-OS v2.0 — All Workers Assigned to Antigravity AI Engine Suite', () => {
  const testDbPath = './se_antigravity_all_workers_test.db';
  let kernel: Kernel;

  beforeEach(async () => {
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    kernel = new Kernel();
  });

  afterEach(async () => {
    if (kernel && kernel.isReady()) {
      await kernel.shutdown();
    }
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  });

  it('should assign all workforce employees to plugin-antigravity and process project goal end-to-end', async () => {
    await kernel.boot('./non_existent_config.json');

    const antigravityRecorder = createSpawnRecorder();

    // Register Antigravity AI Engine provider plugin
    await kernel.registerProviderPlugins([
      new CliRuntimePlugin(
        { id: 'plugin-antigravity', name: 'Antigravity AI Engine', command: 'agy', buildArgs: (p) => ['--dangerously-skip-permissions', '-p', p] },
        kernel.getEventStore(),
        createFakeClaudeSpawner({ recorder: antigravityRecorder }),
        new FakeCliDetector({ available: true, executablePath: '/fake/bin/agy', version: 'agy 1.1.7' })
      ),
    ]);

    // Assign ALL 5 workforce workers to plugin-antigravity
    const workerStore = kernel.getWorkerStore();
    for (const worker of workerStore.list()) {
      worker.assignedProviderId = 'plugin-antigravity';
    }

    // Verify all workers are set to plugin-antigravity
    for (const worker of workerStore.list()) {
      expect(worker.assignedProviderId).toBe('plugin-antigravity');
    }

    const orchestrator = kernel.getProjectLifecycleOrchestrator();
    const result = await orchestrator.runProject('Create Modular Todo Web Application with Auth and Storage');

    expect(result).toBeDefined();
    expect(result.state.projectId).toBeDefined();
    expect(result.state.goal).toContain('Todo Web Application');

    // Verify all invocations went to antigravity recorder
    expect(antigravityRecorder.calls.length).toBeGreaterThan(0);
    for (const call of antigravityRecorder.calls) {
      expect(call.args).toContain('--dangerously-skip-permissions');
    }

    // Verify REPORT.md was generated
    const reportPath = `${result.state.workspacePath}/REPORT.md`;
    expect(fs.existsSync(reportPath)).toBe(true);
    const reportContent = fs.readFileSync(reportPath, 'utf8');
    expect(reportContent).toContain('SE-OS v2.0 Execution Report');
  });
});
