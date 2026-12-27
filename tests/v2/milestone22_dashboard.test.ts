import { Kernel } from '../../src/v2/kernel/kernel';
import { SeOsCli } from '../../src/v2/cli/se_os_cli';
import { createFakeClaudeSpawner, createAvailableDetector , createSafeTestProviderOverrides } from './helpers/fake_claude_process';
import { SeOsApiService } from '../../dashboard/src/services/se_os_api';
import { DashboardState } from '../../dashboard/src/types/dashboard';
import * as fs from 'fs';

describe('SE-OS v2.0 Milestone 22 — Mission Control Dashboard Suite', () => {
  const testDbPath = './se_company_m22_test.db';
  let kernel: Kernel;

  beforeEach(async () => {
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    kernel = new Kernel();
  });

  afterEach(async () => {
    if (kernel.isReady()) {
      await kernel.shutdown();
    }
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  });

  // ─── 1. Dashboard State Model Integrity ───────────────────────────

  it('should remain honest when no live telemetry endpoint is configured', () => {
    const state: DashboardState = SeOsApiService.fetchDashboardState();

    expect(state.dataSource).toBe('UNAVAILABLE');
    expect(state.systemHealth.kernelStatus).toBe('OFFLINE');
    expect(state.tasks).toEqual([]);
    expect(state.workers).toEqual([]);
    expect(state.aiSessions).toEqual([]);
    expect(state.workerBriefings).toEqual([]);
    expect(state.teamDiscussion).toEqual([]);
  });

  // ─── 2. AI Session Monitor Data Structure ──────────────────────────

  it('should not claim a live AI session without a real telemetry response', () => {
    const state: DashboardState = SeOsApiService.fetchDashboardState();
    expect(state.aiSessions).toHaveLength(0);
  });

  // ─── 3. Dashboard Web Files Structure ──────────────────────────────

  it('should maintain dashboard HTML, Vite config, and package.json files', () => {
    expect(fs.existsSync('./dashboard/package.json')).toBe(true);
    expect(fs.existsSync('./dashboard/vite.config.ts')).toBe(true);
    expect(fs.existsSync('./dashboard/index.html')).toBe(true);
    expect(fs.existsSync('./dashboard/src/App.tsx')).toBe(true);
  });

  // ─── 4. CLI Integration ──────────────────────────────────────────

  it('should execute CLI dashboard subcommand cleanly', async () => {
    const cli = new SeOsCli(createSafeTestProviderOverrides());
    await cli.boot('./non_existent_config.json');

    await cli.dashboardLaunch();

    await cli.shutdown();
  });
});
