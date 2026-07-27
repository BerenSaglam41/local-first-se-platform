import React, { useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import TextInput from 'ink-text-input';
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
    'SE-OS ready. CEO terminal online. Type a goal and press Enter.',
  ]);
  const [running, setRunning] = useState(false);

  useInput((_input, key) => {
    if (key.ctrl && _input === 'c') {
      onExit();
      exit();
    }
  });

  const submit = async (value: string) => {
    const command = value.trim();
    if (!command || running) return;
    setGoal('');
    setRunning(true);
    setCeoLines((prev) => [...prev.slice(-5), `CEO > ${command}`, 'Dispatched to real workers...']);
    try {
      const result = await onSubmitGoal(command);
      setCeoLines((prev) => [...prev.slice(-5), result.summary]);
    } catch (error: any) {
      setCeoLines((prev) => [...prev.slice(-5), `ERROR: ${error?.message || 'Execution failed'}`]);
    } finally {
      setRunning(false);
    }
  };

  const workforceLines = snapshot.workers.map((worker) => {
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
    // Prefer the provider's real response over the prompt that was sent to it — a worker's own
    // task/system prompt is not "what it did," and showing it back as if it were made the
    // TAMAMLANDI/HATA lines look like real output when they were only ever the outgoing request.
    const task = (worker.currentTaskTitle || session?.finalResponse || session?.prompt || 'Yeni görev bekliyor').replace(/\s+/g, ' ').slice(0, 120);
    return { worker, state, task: state === 'BLOKLANDI' ? 'Önceki görev başarısız; bu worker başlatılmadı' : task };
  });

  return (
    <Box flexDirection="column" padding={1} width="100%">
      <Box borderStyle="double" borderColor="cyan" flexDirection="column" paddingX={1}>
        <Text bold color="cyan">CEO TERMINAL  /  SE-OS REAL WORKFORCE</Text>
        <Text color="gray">Claude · Codex · Antigravity  |  Ctrl+C: exit</Text>
        <Text color="gray">Provider değiştir: /worker Alice antigravity</Text>
        {ceoLines.slice(-6).map((line, index) => <Text key={`${line}-${index}`} color="yellow">{line}</Text>)}
        <Box>
          <Text bold color="green">CEO &gt; </Text>
          <TextInput value={goal} onChange={setGoal} onSubmit={submit} placeholder={running ? 'Workers are executing...' : 'Build a feature...'} />
        </Box>
      </Box>

      <Box marginTop={1} borderStyle="single" borderColor="green" flexDirection="column" paddingX={1}>
        <Text bold color="green">WORKFORCE OUTPUT</Text>
        <Text color="gray">Ham provider JSON’u yerine yalnızca görev durumu gösterilir.</Text>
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
    </Box>
  );
};
