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

/** The primary operator surface: one CEO command terminal and one live terminal per worker. */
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

  return (
    <Box flexDirection="column" padding={1} width="100%">
      <Box borderStyle="double" borderColor="cyan" flexDirection="column" paddingX={1}>
        <Text bold color="cyan">CEO TERMINAL  /  SE-OS REAL WORKFORCE</Text>
        <Text color="gray">Claude · Codex · Antigravity  |  Ctrl+C: exit</Text>
        {ceoLines.slice(-6).map((line, index) => <Text key={`${line}-${index}`} color="yellow">{line}</Text>)}
        <Box>
          <Text bold color="green">CEO &gt; </Text>
          <TextInput value={goal} onChange={setGoal} onSubmit={submit} placeholder={running ? 'Workers are executing...' : 'Build a feature...'} />
        </Box>
      </Box>

      <Box marginTop={1} flexDirection="column">
        {snapshot.workers.map((worker) => {
          const session = snapshot.aiSessions.find((item) => item.workerId === worker.id);
          return (
            <Box key={worker.id} borderStyle="single" borderColor={worker.status === 'BUSY' ? 'green' : 'gray'} flexDirection="column" paddingX={1} marginBottom={1}>
              <Box justifyContent="space-between">
                <Text bold color={worker.status === 'BUSY' ? 'green' : 'cyan'}>{worker.name} / {worker.role}</Text>
                <Text color={worker.status === 'BUSY' ? 'yellow' : 'gray'}>{worker.assignedProvider} [{worker.status}]</Text>
              </Box>
              {worker.currentTaskTitle && <Text color="white">TASK: {worker.currentTaskTitle}</Text>}
              {session?.streamingOutput?.slice(-4).map((line, index) => <Text key={`${session.sessionId}-${index}`} color="gray">  {line}</Text>)}
              {!session && <Text color="gray">  idle — waiting for CEO command</Text>}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};
