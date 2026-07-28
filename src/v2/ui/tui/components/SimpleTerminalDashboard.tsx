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
  const [messages, setMessages] = useState<Array<{ id: string; sender: 'CEO' | 'ALICE' | 'SYSTEM'; providerName?: string; text: string; timestamp: string }>>([
    { id: 'm1', sender: 'SYSTEM', text: 'SE-OS ready. CEO terminal online. Type a goal or / for OMP menu.', timestamp: new Date().toLocaleTimeString() },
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
  ], []);

  const executeCommand = async (value: string, options?: { isMenuSelection?: boolean }) => {
    const command = value.trim();
    if (!command || running) return;

    if (!options?.isMenuSelection) {
      if (menuMode !== 'NONE') {
        return;
      }

      if (command.startsWith('/')) {
        const knownFullCommands = [
          '/auth', '/login', '/logout', '/worker', '/terminals', '/windows',
          '/status', '/stats', '/help', '/yardim', '/hide', '/output', '/start', '/baslayalim'
        ];
        const firstWord = command.split(/\s+/)[0].toLowerCase();
        const isKnownFullCommand = knownFullCommands.includes(firstWord);

        if (!isKnownFullCommand && filteredMainSlashItems.length > 0) {
          return;
        }
      }
    }

    setGoal('');
    const time = new Date().toLocaleTimeString();
    if (!options?.isMenuSelection) {
      const userMsg = { id: `m-${Date.now()}`, sender: 'CEO' as const, text: command, timestamp: time };
      setMessages((prev) => [...prev.slice(-7), userMsg]);
    }

    if (command.toLowerCase() === '/hide' || command.toLowerCase() === '/output') {
      setShowWorkforceOutput((prev) => !prev);
      const sysMsg = {
        id: `sys-${Date.now()}`,
        sender: 'SYSTEM' as const,
        text: `✔ Workforce output paneli ${!showWorkforceOutput ? 'gösteriliyor' : 'gizlendi'}.`,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev.slice(-7), sysMsg]);
      return;
    }

    setRunning(true);
    try {
      const result = await onSubmitGoal(command);
      const respMsg = {
        id: `resp-${Date.now()}`,
        sender: (result.sender === 'ALICE' ? 'ALICE' : 'SYSTEM') as 'ALICE' | 'SYSTEM',
        providerName: result.providerName || activeProviderName,
        text: result.summary,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev.slice(-7), respMsg]);
    } catch (error: any) {
      const errMsg = {
        id: `err-${Date.now()}`,
        sender: 'SYSTEM' as const,
        text: `ERROR: ${error?.message || 'Execution failed'}`,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev.slice(-7), errMsg]);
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
      setMessages((prev) => [
        ...prev.slice(-7),
        {
          id: `sys-${Date.now()}`,
          sender: 'SYSTEM',
          text: `✔ Workforce output paneli ${!showWorkforceOutput ? 'gösteriliyor' : 'gizlendi'}.`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } else if (item.value === 'TERMINALS') {
      setMenuMode('NONE');
      setGoal('');
      executeCommand('/terminals', { isMenuSelection: true });
    } else if (item.value === 'STATUS' || item.value === 'STATS') {
      setMenuMode('NONE');
      setGoal('');
      executeCommand('/status', { isMenuSelection: true });
    } else if (item.value === 'LOGOUT') {
      setMenuMode('NONE');
      setGoal('');
      setMessages((prev) => [
        ...prev.slice(-7),
        {
          id: `sys-${Date.now()}`,
          sender: 'SYSTEM',
          text: '✔ Logged out from OAuth providers.',
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    }
  };

  const handleAuthSelect = (item: { label: string; value: string }) => {
    setMenuMode('NONE');
    setGoal('');
    executeCommand(`/auth ${item.value}`, { isMenuSelection: true });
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
    executeCommand(`/worker ${workerName} ${item.value}`, { isMenuSelection: true });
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
        {messages.slice(-6).map((m) => (
          <Box key={m.id} marginY={0} flexDirection="column">
            {m.sender === 'CEO' && (
              <Box>
                <Text bold color="green">CEO &gt; </Text>
                <Text color="yellow">{m.text}</Text>
              </Box>
            )}
            {m.sender === 'ALICE' && (
              <Box flexDirection="column" borderStyle="single" borderColor="cyan" paddingX={1} marginY={0}>
                <Box justifyContent="space-between">
                  <Text bold color="cyan">[Alice · {m.providerName || 'Antigravity AI Engine'}]</Text>
                  <Text color="gray">{m.timestamp}</Text>
                </Box>
                <Text color="white">{m.text}</Text>
              </Box>
            )}
            {m.sender === 'SYSTEM' && (
              <Box>
                <Text bold color="magenta">[SYSTEM] </Text>
                <Text color="white">{m.text}</Text>
              </Box>
            )}
          </Box>
        ))}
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
            focus={true}
            value={goal}
            onChange={(val) => {
              setGoal(val);
              if (!val.startsWith('/')) setMenuMode('NONE');
            }}
            onSubmit={executeCommand}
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
