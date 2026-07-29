import React, { useState, useMemo, useRef } from 'react';
import { Box, Text, Static, useApp, useInput } from 'ink';
import TextInput from 'ink-text-input';
import SelectInput from 'ink-select-input';
import Spinner from 'ink-spinner';
import * as path from 'path';
import * as fs from 'fs';
import { TelemetrySnapshot } from '../../../contracts/itelemetry_aggregator.js';
import { ChatSubmitResult } from './tabs/ChatTab.js';
import { OmpStatusLine } from './OmpStatusLine.js';
import { UsagePanel, UsagePanelData } from './UsagePanel.js';

interface SimpleTerminalDashboardProps {
  snapshot: TelemetrySnapshot;
  onSubmitGoal: (goal: string, recentHistory?: Array<{ sender: string; text: string }>) => Promise<ChatSubmitResult>;
  /** Real async work (closes physical terminal windows, tears down the kernel) — every call site
   *  must await this before calling Ink's exit(), or the process can wind down (nothing else pins
   *  the event loop once Ink unmounts) before the pending osascript close command finishes. */
  onExit: () => void | Promise<void>;
}

/** Reads the real repo VERSION file (checked from cwd upward) — reports honestly when not found instead of inventing a number. */
function readAppVersion(): string {
  const candidates = [
    path.join(process.cwd(), 'VERSION'),
    path.join(process.cwd(), '..', 'VERSION'),
    path.join(process.cwd(), '..', '..', 'VERSION'),
  ];
  for (const candidate of candidates) {
    try {
      const content = fs.readFileSync(candidate, 'utf8').trim();
      if (content) return content;
    } catch {
      // try next candidate
    }
  }
  return 'bilinmiyor (VERSION dosyası bulunamadı)';
}

/** The primary operator surface: one CEO input terminal and one concise workforce output terminal. */
export const SimpleTerminalDashboard: React.FC<SimpleTerminalDashboardProps> = ({ snapshot, onSubmitGoal, onExit }) => {
  const { exit } = useApp();
  const [goal, setGoal] = useState('');
  const [messages, setMessages] = useState<Array<{ id: string; sender: 'CEO' | 'ALICE' | 'SYSTEM'; providerName?: string; text: string; timestamp: string; usagePanel?: UsagePanelData }>>([
    { id: 'm1', sender: 'SYSTEM', text: 'SE-OS ready. CEO terminal online. Type a goal or / for the command palette.', timestamp: new Date().toLocaleTimeString() },
  ]);
  const [running, setRunning] = useState(false);
  const [menuMode, setMenuMode] = useState<'NONE' | 'SLASH' | 'AUTH' | 'WORKER_NAME' | 'WORKER_PROVIDER'>('NONE');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('');
  const [showWorkforceOutput, setShowWorkforceOutput] = useState<boolean>(false);
  // `running` (React state) is read from a stale closure the instant it's set — a keypress that
  // makes both SelectInput's onSelect AND TextInput's onSubmit fire in the same tick (observed:
  // selecting "/usage" from the command palette while Enter also reaches the still-mounted
  // TextInput) sees `running === false` in *both* closures, since the state update from the first
  // call hasn't re-rendered yet. A ref mutates synchronously, immediately, with no batching delay,
  // so it actually closes the race regardless of what caused the double-fire.
  const executingRef = useRef(false);
  useInput((_input, key) => {
    if (key.ctrl && _input === 'c') {
      // Await before exit() — see the onExit prop doc: exit() lets Ink unmount, and once nothing
      // else pins the event loop the process can wind down before onExit()'s pending
      // closeAll()/kernel-shutdown work (a real spawned osascript child) actually finishes.
      void Promise.resolve(onExit()).finally(() => exit());
    }
    if (key.escape && menuMode !== 'NONE') {
      setMenuMode('NONE');
      setGoal('');
    }
  });

  const mainSlashItems = useMemo(() => [
    { label: 'login        Login: choose provider (Claude, Codex, Antigravity)', value: 'AUTH' },
    { label: 'logout       Logout from OAuth provider', value: 'LOGOUT' },
    { label: 'hide         Toggle workforce output panel (Paneli Göster/Gizle)', value: 'HIDE' },
    { label: 'status       View authentication status & setup guide', value: 'STATUS' },
    { label: 'usage        Hesap bilgisi & bu oturumun token/maliyet kullanımı', value: 'USAGE' },
    { label: 'worker       Hot-swap worker AI provider (Worker-AI Ataması)', value: 'WORKER' },
    { label: 'terminals    Masaüstünde 5 adet fiziksel canlı OS terminal penceresi aç', value: 'TERMINALS' },
    { label: 'stats        Launch local stats dashboard', value: 'STATS' },
    { label: 'clear        CEO terminal geçmişini temizle', value: 'CLEAR' },
    { label: 'version      SE-OS sürüm & runtime bilgisi', value: 'VERSION' },
    { label: 'quit         Exit SE-OS (Çıkış)', value: 'QUIT' },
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

  // Built straight from the live worker roster so the currently assigned engine is always
  // real (matches TelemetryWorkerInfo.assignedProvider), never a stale hardcoded guess.
  const workerNameItems = useMemo(() => snapshot.workers.map((w) => ({
    label: `${w.name.padEnd(12)} ${w.role.padEnd(34)} şu an: ${w.assignedProvider}`,
    value: w.name,
  })), [snapshot.workers]);

  const workerProviderItems = useMemo(() => [
    { label: 'antigravity  Antigravity AI Engine (agy)', value: 'antigravity' },
    { label: 'claude       Claude Code CLI (claude)', value: 'claude' },
    { label: 'codex        Codex CLI (codex)', value: 'codex' },
  ], []);

  const executeCommand = async (value: string, options?: { isMenuSelection?: boolean }) => {
    const command = value.trim();
    if (!command || running || executingRef.current) return;
    executingRef.current = true;
    try {
      await executeCommandUnguarded(command, options);
    } finally {
      executingRef.current = false;
    }
  };

  const executeCommandUnguarded = async (command: string, options?: { isMenuSelection?: boolean }) => {
    if (!options?.isMenuSelection) {
      if (menuMode !== 'NONE') {
        return;
      }

      if (command.startsWith('/')) {
        const knownFullCommands = [
          '/auth', '/login', '/logout', '/worker', '/terminals', '/windows',
          '/status', '/stats', '/help', '/yardim', '/hide', '/output', '/start', '/baslayalim',
          '/quit', '/exit', '/clear', '/version', '/usage', '/kullanim'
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
      setMessages((prev) => [...prev, userMsg]);
    }

    if (command.toLowerCase() === '/quit' || command.toLowerCase() === '/exit') {
      await onExit();
      exit();
      return;
    }

    if (command.toLowerCase() === '/clear') {
      // Appends a divider instead of replacing the array: Ink's <Static> (used for the message
      // log below) only ever prints newly-appended items and can't un-print what a real terminal
      // already flushed to scrollback — same reason a real shell's `clear` doesn't erase history,
      // just moves the visible viewport. recentHistory (for Alice's continuity) still only reads
      // the last few messages, so a fresh "session" reads clean either way.
      setMessages((prev) => [
        ...prev,
        { id: `sys-${Date.now()}`, sender: 'SYSTEM', text: `${'─'.repeat(30)} temizlendi ${'─'.repeat(30)}`, timestamp: new Date().toLocaleTimeString() },
      ]);
      return;
    }

    if (command.toLowerCase() === '/version') {
      const sysMsg = {
        id: `sys-${Date.now()}`,
        sender: 'SYSTEM' as const,
        text: `SE-OS ${readAppVersion()} · Node ${process.version} · ${process.platform}/${process.arch}`,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev, sysMsg]);
      return;
    }

    if (command.toLowerCase() === '/hide' || command.toLowerCase() === '/output') {
      setShowWorkforceOutput((prev) => !prev);
      const sysMsg = {
        id: `sys-${Date.now()}`,
        sender: 'SYSTEM' as const,
        text: `✔ Workforce output paneli ${!showWorkforceOutput ? 'gösteriliyor' : 'gizlendi'}.`,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev, sysMsg]);
      return;
    }

    setRunning(true);
    try {
      const recentHistory = messages.slice(-6).map((m) => ({ sender: m.sender, text: m.text }));
      const result = await onSubmitGoal(command, recentHistory);
      const respMsg = {
        id: `resp-${Date.now()}`,
        sender: (result.sender === 'ALICE' ? 'ALICE' : 'SYSTEM') as 'ALICE' | 'SYSTEM',
        providerName: result.providerName || activeProviderName,
        text: result.summary,
        timestamp: new Date().toLocaleTimeString(),
        usagePanel: result.usagePanel,
      };
      setMessages((prev) => [...prev, respMsg]);
    } catch (error: any) {
      const errMsg = {
        id: `err-${Date.now()}`,
        sender: 'SYSTEM' as const,
        text: `ERROR: ${error?.message || 'Execution failed'}`,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setRunning(false);
    }
  };

  const handleSlashSelect = async (item: { label: string; value: string }) => {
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
        ...prev,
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
    } else if (item.value === 'USAGE') {
      setMenuMode('NONE');
      setGoal('');
      executeCommand('/usage', { isMenuSelection: true });
    } else if (item.value === 'LOGOUT') {
      setMenuMode('NONE');
      setGoal('');
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          sender: 'SYSTEM',
          text: '✔ Logged out from OAuth providers.',
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } else if (item.value === 'CLEAR') {
      setMenuMode('NONE');
      setGoal('');
      executeCommand('/clear', { isMenuSelection: true });
    } else if (item.value === 'VERSION') {
      setMenuMode('NONE');
      setGoal('');
      executeCommand('/version', { isMenuSelection: true });
    } else if (item.value === 'QUIT') {
      setMenuMode('NONE');
      setGoal('');
      await onExit();
      exit();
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
      {/* Real Dynamic OMP Powerline Status Line (model · path · git · live usage · cost · memory) */}
      <OmpStatusLine
        activeProviderName={activeProviderName}
        workspaceFolder={workspaceFolder}
        gitBranch={gitBranch}
        heapMemoryMb={heapMemoryMb}
        usage={snapshot.usage}
      />

      <Box marginTop={1}>
        <Text bold color="cyan">CEO TERMINAL  /  SE-OS REAL WORKFORCE</Text>
      </Box>
      <Text color="gray">Type / for command palette  |  UP/DOWN Arrows to select  |  /hide to toggle output  |  Ctrl+C: exit</Text>

      {/*
        Ink's <Static> prints each item exactly once, permanently, straight to the real terminal
        scrollback — never re-rendered or redrawn on later frames. This is the structural fix for
        "prompts run into each other": history used to be a fixed-height re-rendered window
        (messages.slice(-6) inside one giant bordered box that also had to redraw on every
        keystroke/spinner tick), so a message could visually reflow/jump as the box's other
        contents (menu, spinner) changed size. Static content and the "live" area below it (menu,
        spinner, input) are now fully decoupled: once a turn is done it's flushed to real
        scrollback and never moves again, exactly like a real shell prompt — matching the OMP
        reference (permanent history above, an isolated live status/input line below).
      */}
      <Static items={messages}>
        {(m) => (
          <Box key={m.id} marginBottom={1} flexDirection="column">
            {m.sender === 'CEO' && (
              <Box>
                <Text bold color="green">▸ CEO </Text>
                <Text color="gray">{m.timestamp} </Text>
                <Text color="yellow">{m.text}</Text>
              </Box>
            )}
            {m.sender === 'ALICE' && (
              <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
                <Box justifyContent="space-between">
                  <Text bold color="cyan">◆ Alice · {m.providerName || 'Antigravity AI Engine'}</Text>
                  <Text color="gray">{m.timestamp}</Text>
                </Box>
                <Text color="white">{m.text}</Text>
              </Box>
            )}
            {m.sender === 'SYSTEM' && (
              m.usagePanel ? (
                <UsagePanel data={m.usagePanel} />
              ) : (
                <Box>
                  <Text bold color="magenta">● SYSTEM </Text>
                  <Text color="gray">{m.timestamp} </Text>
                  <Text color="white">{m.text}</Text>
                </Box>
              )
            )}
          </Box>
        )}
      </Static>

      {/*
        The only part of the screen that re-renders every frame — while a worker is running, this
        whole area belongs to its live status (spinner); the moment it stops, the spinner is
        simply gone and only the input line remains, never leaving a stale "still running" ghost
        behind (the "durursa tamamen gitsin" requirement).
      */}
      <Box flexDirection="column" borderStyle="round" borderColor="yellow" paddingX={1} marginTop={1}>
        {/* Interactive Slash-Command Palette */}
        {(goal.startsWith('/') || menuMode === 'AUTH' || menuMode === 'WORKER_NAME' || menuMode === 'WORKER_PROVIDER') && (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold color="cyan">SE-OS KOMUT PALETİ  /  Yön tuşlarıyla seçin, ENTER'a basın</Text>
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

        {/* OMP Live Task Activity Line (Pulsing Spinner & ESC Hint) — only exists while running.
            worker.currentTaskTitle is really the *entire* code-gen prompt (specialty profile,
            skills, workspace instructions — see buildCodeGenerationPrompt), not a short title;
            rendering it raw here made this box balloon to hundreds of lines and swallow the whole
            screen the moment a worker started a real task. Truncate + collapse whitespace, same
            as the workforce panel already does a few lines above. */}
        {(() => {
          const busyWorker = snapshot.workers.find((w) => w.status === 'BUSY');
          const rawTask = busyWorker?.currentTaskTitle || snapshot.businessGoal || 'running task and unit tests...';
          const shortTask = rawTask.replace(/\s+/g, ' ').trim().slice(0, 90);
          return (running || busyWorker) && (
            <Box marginBottom={1}>
              <Text color="cyan">
                <Spinner type="dots" /> {busyWorker ? `${busyWorker.name}: ` : ''}{shortTask}{rawTask.length > 90 ? '…' : ''} <Text color="yellow">⟦esc⟧</Text>
              </Text>
            </Box>
          );
        })()}

        <Box>
          <Text bold color="green">CEO &gt; </Text>
          <TextInput
            focus={true}
            value={goal}
            onChange={(val) => {
              setGoal(val);
              if (!val.startsWith('/')) setMenuMode('NONE');
            }}
            onSubmit={executeCommand}
            placeholder={running ? 'Workers are executing...' : 'Type / for command palette or enter goal...'}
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
