import React, { useState, useMemo } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import TextInput from 'ink-text-input';
import SelectInput from 'ink-select-input';
import Spinner from 'ink-spinner';
import * as path from 'path';
import { TelemetrySnapshot } from '../../../contracts/itelemetry_aggregator.js';
import { ChatSubmitResult } from './tabs/ChatTab.js';

interface SimpleTerminalDashboardProps {
  snapshot: TelemetrySnapshot;
  onSubmitGoal: (goal: string) => Promise<ChatSubmitResult>;
  onExit: () => void;
}

/** The primary operator surface: one CEO input terminal and one concise workforce output terminal. */
export const SimpleTerminalDashboard: React.FC<SimpleTerminalDashboardProps> = ({ snapshot, onSubmitGoal, onExit }) => {
  const { exit } = useApp();
  const [goal, setGoal] = useState('');
  const [ceoLines, setCeoLines] = useState<string[]>([
    'SE-OS ready. CEO terminal online. Type a goal or / for OMP menu.',
  ]);
  const [running, setRunning] = useState(false);
  const [menuMode, setMenuMode] = useState<'NONE' | 'SLASH' | 'AUTH' | 'WORKER_NAME' | 'WORKER_PROVIDER'>('NONE');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('');
  const [showWorkforceOutput, setShowWorkforceOutput] = useState<boolean>(false);
  useInput((_input, key) => {
    if (key.ctrl && _input === 'c') {
      onExit();
      exit();
    }
    if (key.escape && menuMode !== 'NONE') {
      setMenuMode('NONE');
      setGoal('');
    }
  });

  const mainSlashItems = useMemo(() => [
    { label: 'login        Login: choose provider (Claude, Codex, Antigravity, Gemini)', value: 'AUTH' },
    { label: 'logout       Logout from OAuth provider', value: 'LOGOUT' },
    { label: 'hide         Toggle workforce output panel (Paneli Göster/Gizle)', value: 'HIDE' },
    { label: 'status       View authentication status & setup guide', value: 'STATUS' },
    { label: 'worker       Hot-swap worker AI provider (Worker-AI Ataması)', value: 'WORKER' },
    { label: 'terminals    Masaüstünde 5 adet fiziksel canlı OS terminal penceresi aç', value: 'TERMINALS' },
    { label: 'stats        Launch local stats dashboard', value: 'STATS' },
  ], []);

  const authMenuItems = useMemo(() => [
    { id: 'claude', name: 'Claude Code CLI' },
    { id: 'codex', name: 'Codex CLI (OpenAI)' },
    { id: 'antigravity', name: 'Antigravity AI Engine' },
    { id: 'gemini', name: 'Gemini CLI' },
  ].map((item) => {
    const provider = snapshot.runtimeProviders.find(
      (p) => p.id === `plugin-${item.id}` || p.id === `plugin-${item.id}-cli` || p.name.toLowerCase().includes(item.id)
    );
    const isVerified = provider?.authentication === 'AUTHENTICATED' || provider?.installed;
    const badge = isVerified ? '🟢 [VERIFIED / LOGGED IN]' : '⚪️ [UNVERIFIED / Click to Login]';
    return {
      label: `${item.id.padEnd(12)} ${item.name.padEnd(28)} ${badge}`,
      value: item.id,
    };
  }), [snapshot.runtimeProviders]);

  const workerNameItems = useMemo(() => [
    { label: 'Alice        Planner / Architect (Lead Co-Pilot)', value: 'Alice' },
    { label: 'Bob          Software Engineer / Backend', value: 'Bob' },
    { label: 'Charlie      Security & Reliability Engineer', value: 'Charlie' },
    { label: 'Diana        QA & Accessibility Engineer', value: 'Diana' },
    { label: 'Eve          Research & Release Verification Engineer', value: 'Eve' },
  ], []);

  const workerProviderItems = useMemo(() => [
    { label: 'antigravity  Antigravity AI Engine (agy)', value: 'antigravity' },
    { label: 'claude       Claude Code CLI (claude)', value: 'claude' },
    { label: 'codex        Codex CLI (codex)', value: 'codex' },
    { label: 'gemini       Gemini CLI (gemini)', value: 'gemini' },
  ], []);
  const submit = async (value: string) => {
    const command = value.trim();
    if (!command || running) return;
    setGoal('');

    if (command.toLowerCase() === '/hide' || command.toLowerCase() === '/output') {
      setShowWorkforceOutput((prev) => !prev);
      setCeoLines((prev) => [...prev.slice(-5), `CEO > ${command}`, `✔ Workforce output paneli ${!showWorkforceOutput ? 'gösteriliyor' : 'gizlendi'}.`]);
      return;
    }

    setRunning(true);
    setCeoLines((prev) => [...prev.slice(-5), `CEO > ${command}`]);
    try {
      const result = await onSubmitGoal(command);
      setCeoLines((prev) => [...prev.slice(-5), result.summary]);
    } catch (error: any) {
      setCeoLines((prev) => [...prev.slice(-5), `ERROR: ${error?.message || 'Execution failed'}`]);
    } finally {
      setRunning(false);
    }
  };

  const handleSlashSelect = (item: { label: string; value: string }) => {
    if (item.value === 'AUTH') {
      setMenuMode('AUTH');
      setGoal('/auth');
    } else if (item.value === 'WORKER') {
      setMenuMode('WORKER_NAME');
      setGoal('/worker');
    } else if (item.value === 'HIDE') {
      setMenuMode('NONE');
      setGoal('');
      setShowWorkforceOutput((prev) => !prev);
      setCeoLines((prev) => [...prev.slice(-5), `✔ Workforce output paneli ${!showWorkforceOutput ? 'gösteriliyor' : 'gizlendi'}.`]);
    } else if (item.value === 'TERMINALS') {
      setMenuMode('NONE');
      setGoal('');
      submit('/terminals');
    } else if (item.value === 'STATUS' || item.value === 'STATS') {
      setMenuMode('NONE');
      setGoal('');
      submit('/status');
    } else if (item.value === 'LOGOUT') {
      setMenuMode('NONE');
      setGoal('');
      setCeoLines((prev) => [...prev.slice(-5), '✔ Logged out from OAuth providers.']);
    }
  };

  const handleAuthSelect = (item: { label: string; value: string }) => {
    setMenuMode('NONE');
    setGoal('');
    submit(`/auth ${item.value}`);
  };

  const handleWorkerNameSelect = (item: { label: string; value: string }) => {
    setSelectedWorkerId(item.value);
    setMenuMode('WORKER_PROVIDER');
    setGoal(`/worker ${item.value}`);
  };

  const handleWorkerProviderSelect = (item: { label: string; value: string }) => {
    const workerName = selectedWorkerId || 'Alice';
    setMenuMode('NONE');
    setGoal('');
    setSelectedWorkerId('');
    submit(`/worker ${workerName} ${item.value}`);
  };

  const workforceLines = useMemo(() => snapshot.workers.map((worker) => {
    const session = snapshot.aiSessions.find((item) => item.workerId === worker.id);
    const isWorking = worker.status === 'BUSY' || session?.status === 'STREAMING';
    const state = isWorking
      ? 'ÇALIŞIYOR'
      : session?.status === 'FAILED'
        ? 'HATA'
        : snapshot.projectStatus === 'FAILED' && !session
          ? 'BLOKLANDI'
          : session
            ? 'TAMAMLANDI'
            : 'BEKLİYOR';
    const task = (worker.currentTaskTitle || session?.finalResponse || session?.prompt || 'Yeni görev bekliyor').replace(/\s+/g, ' ').slice(0, 120);
    return { worker, state, task: state === 'BLOKLANDI' ? 'Önceki görev başarısız; bu worker başlatılmadı' : task };
  }), [snapshot.workers, snapshot.aiSessions, snapshot.projectStatus]);

  const activeProviderName = snapshot.runtimeProviders.find((p) => p.active)?.name || snapshot.activeRuntimeProviderId || 'Antigravity AI Engine';
  const workspaceFolder = path.basename(snapshot.verification?.workspacePath || process.cwd());
  const gitBranch = snapshot.workers.map((w) => w.gitBranch).find((b) => !!b) || 'master *1';
  const heapMemoryMb = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);

  const filterTerm = goal.startsWith('/') ? goal.slice(1).trim().toLowerCase() : '';
  const filteredMainSlashItems = useMemo(() => mainSlashItems.filter(
    (item) => item.label.toLowerCase().includes(filterTerm) || item.value.toLowerCase().includes(filterTerm)
  ), [mainSlashItems, filterTerm]);

  return (
    <Box flexDirection="column" padding={1} width="100%">
      {/* Real Dynamic OMP Prompt Header Bar */}
      <Box borderStyle="single" borderColor="blue" paddingX={1} justifyContent="space-between" width="100%">
        <Text bold color="magenta">π &gt; </Text>
        <Text bold color="cyan">⬡ {activeProviderName} </Text>
        <Text color="gray">· </Text>
        <Text color="yellow">📁 ...{workspaceFolder} </Text>
        <Text color="gray">&gt; </Text>
        <Text color="green">⑂ {gitBranch} </Text>
        <Text color="gray">&gt; </Text>
        <Text color="red">◫ {heapMemoryMb}MB ↺ </Text>
        <Text color="gray">&gt; (sub) ──&gt;</Text>
      </Box>

      <Box borderStyle="double" borderColor="cyan" flexDirection="column" paddingX={1} marginTop={1}>
        <Text bold color="cyan">CEO TERMINAL  /  SE-OS REAL WORKFORCE</Text>
        <Text color="gray">Type / for OMP menu  |  UP/DOWN Arrows to select  |  /hide to toggle output  |  Ctrl+C: exit</Text>
        {ceoLines.slice(-6).map((line, index) => <Text key={`${line}-${index}`} color="yellow">{line}</Text>)}

        {/* OMP Style Interactive Dropdown Menu */}
        {(goal.startsWith('/') || menuMode === 'AUTH' || menuMode === 'WORKER_NAME' || menuMode === 'WORKER_PROVIDER') && (
          <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="cyan" paddingX={1}>
            <Text bold color="cyan">OMP MENU  /  Use UP/DOWN Arrows &amp; ENTER to Select</Text>
            {goal.startsWith('/') && menuMode === 'NONE' && (
              <SelectInput items={filteredMainSlashItems.length > 0 ? filteredMainSlashItems : mainSlashItems} onSelect={handleSlashSelect} />
            )}
            {menuMode === 'AUTH' && (
              <SelectInput items={authMenuItems} onSelect={handleAuthSelect} />
            )}
            {menuMode === 'WORKER_NAME' && (
              <Box flexDirection="column">
                <Text color="yellow">Worker Seçin:</Text>
                <SelectInput items={workerNameItems} onSelect={handleWorkerNameSelect} />
              </Box>
            )}
            {menuMode === 'WORKER_PROVIDER' && (
              <Box flexDirection="column">
                <Text color="yellow">{selectedWorkerId} için AI Motoru Seçin:</Text>
                <SelectInput items={workerProviderItems} onSelect={handleWorkerProviderSelect} />
              </Box>
            )}
          </Box>
        )}

        {/* OMP Live Task Activity Line (Pulsing Spinner & ESC Hint) */}
        {(running || snapshot.workers.some((w) => w.status === 'BUSY')) && (
          <Box marginTop={1} paddingX={1}>
            <Text color="cyan">
              <Spinner type="dots" /> {snapshot.workers.find((w) => w.status === 'BUSY')?.currentTaskTitle || snapshot.businessGoal || 'running task and unit tests...'} <Text color="yellow">⟦esc⟧</Text>
            </Text>
          </Box>
        )}

        <Box marginTop={1} borderStyle="round" borderColor="yellow" paddingX={1}>
          <Text bold color="green">CEO &gt; </Text>
          <TextInput
            focus={menuMode === 'NONE' && !goal.startsWith('/')}
            value={goal}
            onChange={(val) => {
              setGoal(val);
              if (!val.startsWith('/')) setMenuMode('NONE');
            }}
            onSubmit={submit}
            placeholder={running ? 'Workers are executing...' : 'Type / for OMP menu or enter goal...'}
          />
        </Box>
      </Box>

      {showWorkforceOutput && (
        <Box marginTop={1} borderStyle="single" borderColor="green" flexDirection="column" paddingX={1}>
          <Text bold color="green">WORKFORCE OUTPUT</Text>
          <Text color="gray">Ham provider JSON’u yerine yalnızca görev durumu gösterilir. (Gizlemek için /hide yazın)</Text>
          {workforceLines.map(({ worker, state, task }) => (
            <Box key={worker.id} flexDirection="column" marginTop={1}>
              <Box justifyContent="space-between">
                <Text bold color={state === 'ÇALIŞIYOR' ? 'yellow' : state === 'HATA' ? 'red' : state === 'BLOKLANDI' ? 'magenta' : 'cyan'}>
                  {state === 'ÇALIŞIYOR' ? '▶' : state === 'HATA' ? '✖' : state === 'BLOKLANDI' ? '!' : state === 'TAMAMLANDI' ? '✓' : '○'} {worker.name} — {state}
                </Text>
                <Text color="gray">{worker.assignedProvider}</Text>
              </Box>
              <Text color="gray">  {worker.role}: {state === 'ÇALIŞIYOR' ? 'görevi üzerinde çalışıyor' : task}</Text>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};
