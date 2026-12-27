// `import type` here, not a plain `import`: every one of these is a type/interface with no
// runtime export at all (iplugin_framework.ts is a pure contracts file). Node's native
// type-stripping — how this plugin actually runs, via DynamicPluginLoader's real dynamic
// import() of raw .ts source — strips `export type`/interface declarations from the TARGET
// module too, so a plain (non-`type`) import of a type-only binding fails at runtime with "does
// not provide an export named X" the moment the importing module is evaluated.
import type {
  CapabilityType,
  IRuntimePlugin,
  IWorkerHandle,
  PluginHealthStatus,
  PluginManifest,
  WorkerSpawnConfig,
} from '../../src/v2/contracts/iplugin_framework.ts';
import { ClaudeSession } from './claude_session.ts';
import { ClaudeExecutor } from './claude_executor.ts';

// Previously read plugin.json from disk via `path.join(__dirname, 'plugin.json')`, falling back
// to this exact same literal object if the read failed. `__dirname` is a CommonJS-only global —
// this file runs as real ESM (DynamicPluginLoader's real dynamic import() of raw .ts source,
// following this project's own package.json "type": "module") — and the real ESM replacement
// (`path.dirname(fileURLToPath(import.meta.url))`) uses `import.meta`, which ts-jest's default
// CommonJS-targeted compile of this same file (see tests/v2/dynamic_plugin_loader.test.ts and
// milestone4_claude_plugin.test.ts, which import it statically) rejects outright. Since the
// fallback literal was already byte-for-byte identical to plugin.json's real content, dropping the
// redundant file read removes the whole __dirname/import.meta conflict with zero behavior change.
const MANIFEST: PluginManifest = {
  id: 'plugin-claude-cli',
  name: 'Claude CLI Runtime Plugin',
  version: '1.0.0',
  minKernelVersion: '2.0.0',
  entryPoint: 'claude_runtime_plugin.ts',
  capabilities: ['CODE_GENERATION', 'ARCHITECTURE', 'CODE_REVIEW', 'DEBUGGING', 'TEST_GENERATION'],
  supportedPlatforms: ['darwin', 'linux', 'win32'],
};

export class ClaudeRuntimePlugin implements IRuntimePlugin {
  private sessions = new Map<string, ClaudeSession>();
  private executor = new ClaudeExecutor();
  private manifestData: PluginManifest = MANIFEST;

  metadata(): PluginManifest {
    return this.manifestData;
  }

  capabilities(): CapabilityType[] {
    return this.manifestData.capabilities;
  }

  async initialize(): Promise<void> {}

  async shutdown(): Promise<void> {
    for (const session of this.sessions.values()) {
      session.close();
    }
    this.sessions.clear();
  }

  async spawnWorker(config: WorkerSpawnConfig): Promise<IWorkerHandle> {
    const sessionId = `session-${config.workerId}`;
    const session = new ClaudeSession(sessionId, config.workerId);
    this.sessions.set(config.workerId, session);

    return {
      workerId: config.workerId,
      pid: session.getInfo().pid,
      status: 'IDLE',
    };
  }

  async stopWorker(workerId: string): Promise<boolean> {
    const session = this.sessions.get(workerId);
    if (session) {
      session.close();
      this.sessions.delete(workerId);
      return true;
    }
    return false;
  }

  async restartWorker(workerId: string): Promise<IWorkerHandle> {
    const session = this.sessions.get(workerId);
    let pid = 0;
    if (session) {
      pid = session.restart();
    } else {
      const handle = await this.spawnWorker({
        workerId,
        name: workerId,
        role: 'Worker',
        department: 'Engineering',
      });
      pid = handle.pid;
    }
    return {
      workerId,
      pid,
      status: 'IDLE',
    };
  }

  async execute(taskPayload: Record<string, any>): Promise<Record<string, any>> {
    const workerId = taskPayload.workerId || 'default-worker';
    let session = this.sessions.get(workerId);
    if (!session) {
      await this.spawnWorker({
        workerId,
        name: workerId,
        role: 'Worker',
        department: 'Engineering',
      });
      session = this.sessions.get(workerId)!;
    }

    const result = await this.executor.executeTask(session, taskPayload);
    return result;
  }

  async health(): Promise<PluginHealthStatus> {
    return {
      status: 'HEALTHY',
      metrics: {
        activeSessions: this.sessions.size,
        sessionIds: Array.from(this.sessions.keys()),
      },
    };
  }

  getSession(workerId: string): ClaudeSession | undefined {
    return this.sessions.get(workerId);
  }
}
