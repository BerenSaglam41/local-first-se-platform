import { EventEmitter } from 'events';
import { Kernel } from '../../../src/v2/kernel/kernel';
import { CliRuntimePlugin } from '../../../src/v2/application/plugins/cli_runtime_plugin';
import { FakeCliDetector } from '../helpers/fake_claude_process';

/**
 * Real bug: ReasoningCoordinator.requestReasoning() calls worker.beginExecution({ pluginId:
 * <primary plugin's id>, ... }) BEFORE executing, then — if the primary plugin fails — retries
 * with a fallback plugin (a completely separate CliRuntimePlugin instance, with its own
 * activeChildProcesses map keyed by workerId). activeExecution.pluginId was never updated to the
 * fallback's id, so a real cancelForWorker() call made WHILE the fallback attempt is in flight
 * looked up and cancelled the PRIMARY plugin instance — which had already finished and had nothing
 * to cancel — while the actual live process (owned by the fallback plugin instance) kept running
 * untouched. See ADR-0016's sibling fix in reasoning_coordinator.ts / worker.ts.
 */
describe('ReasoningCoordinator — cancellation during a fallback-provider retry targets the real running plugin', () => {
  let kernel: Kernel;

  beforeEach(() => {
    kernel = new Kernel();
  });

  afterEach(async () => {
    if (kernel.isReady()) await kernel.shutdown();
  });

  it('kills the fallback plugin\'s real process, never the already-finished primary\'s', async () => {
    await kernel.boot('./non_existent_config.json');

    let primaryKilled = false;
    // Fails fast and cleanly (exit code 1) so requestReasoning's fallback loop kicks in almost
    // immediately, without depending on any real timeout.
    const primarySpawner = () => {
      const child: any = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => { primaryKilled = true; return true; };
      setImmediate(() => child.emit('close', 1));
      return child;
    };

    let fallbackKilled = false;
    // Never resolves on its own — there is something genuinely in-flight for cancelForWorker()
    // to interrupt by the time it runs, exactly like the existing hanging-spawner pattern used
    // for the single-plugin cancellation test in milestone28_multi_provider_workforce.test.ts.
    const fallbackSpawner = () => {
      const child: any = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => { fallbackKilled = true; return true; };
      return child;
    };

    // Detection must never depend on whether some real CLI happens to be on the machine's PATH —
    // FakeCliDetector (already used elsewhere for exactly this reason) always reports "available"
    // here so execute() actually invokes the injected spawner instead of short-circuiting with a
    // real "not installed" failure before the spawner ever runs.
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      new CliRuntimePlugin(
        { id: 'plugin-primary', name: 'Primary', command: 'primary-cli', buildArgs: (p) => ['-p', p] },
        kernel.getEventStore(),
        primarySpawner as any,
        new FakeCliDetector({ available: true, executablePath: '/fake/primary-cli' })
      )
    );
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      new CliRuntimePlugin(
        { id: 'plugin-fallback', name: 'Fallback', command: 'fallback-cli', buildArgs: (p) => ['-p', p] },
        kernel.getEventStore(),
        fallbackSpawner as any,
        new FakeCliDetector({ available: true, executablePath: '/fake/fallback-cli' })
      )
    );
    kernel.getWorkerStore().get('emp-alice')!.assignedProviderId = 'plugin-primary';

    const coordinator = kernel.getReasoningCoordinator();
    const pending = coordinator.requestReasoning({
      requestId: 'r-fallback-1', missionId: 'm', workerId: 'emp-alice', goal: 'goal that fails on the primary provider',
    });

    // Let the primary fail and the fallback attempt actually start.
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    const execution = coordinator.getActiveExecutionForWorker('emp-alice');
    expect(execution).toBeDefined();
    // The real, currently-running plugin is the fallback, not the primary that already failed.
    expect(execution!.pluginId).toBe('plugin-fallback');

    const cancelled = await coordinator.cancelForWorker('emp-alice');
    expect(cancelled).toBe(true);
    expect(fallbackKilled).toBe(true);
    expect(primaryKilled).toBe(false);
    expect(coordinator.getActiveExecutionForWorker('emp-alice')).toBeUndefined();

    // `pending` (the original requestReasoning() call) never resolves on its own here: the fake
    // fallback child is a plain EventEmitter, not a real OS process, so killProcessGroup()'s real
    // signal has nothing to actually terminate and trigger a 'close' event — exactly like the
    // existing single-plugin cancellation test in milestone28_multi_provider_workforce.test.ts,
    // it is intentionally left unawaited; the assertions above already prove the real behavior.
    void pending;
  });
});
