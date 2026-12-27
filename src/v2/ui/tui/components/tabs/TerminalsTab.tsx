import React, { useEffect, useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { TelemetrySnapshot } from '../../../../contracts/itelemetry_aggregator';

interface TerminalsTabProps {
  snapshot: TelemetrySnapshot;
}

export const TerminalsTab: React.FC<TerminalsTabProps> = ({ snapshot }) => {
  const [selectedWorkerIndex, setSelectedWorkerIndex] = useState(0);

  const workers = Array.isArray(snapshot.workers) ? snapshot.workers : [];
  const currentWorker = workers[selectedWorkerIndex] || workers[0];
  // Real session for the SELECTED worker, not a hardcoded first entry — a session only exists
  // once that specific worker has actually run something.
  const activeSession = currentWorker
    ? (Array.isArray(snapshot.aiSessions) ? snapshot.aiSessions : []).find((s) => s.workerId === currentWorker.id)
    : undefined;
  const briefing = currentWorker
    ? snapshot.workerBriefings.find((item) => item.workerId === currentWorker.id)
    : undefined;

  // Worker lists can change while a mission starts/stops. Keep the selected index valid so a
  // terminal tab opened during that transition cannot address a stale worker.
  useEffect(() => {
    setSelectedWorkerIndex((prev) => workers.length === 0 ? 0 : Math.min(prev, workers.length - 1));
  }, [workers.length]);

  useInput((_input: string, key: any) => {
    if (workers.length === 0) return;
    if (key.leftArrow || key.upArrow) {
      setSelectedWorkerIndex((prev) => (prev > 0 ? prev - 1 : workers.length - 1));
    } else if (key.rightArrow || key.downArrow) {
      setSelectedWorkerIndex((prev) => (prev < workers.length - 1 ? prev + 1 : 0));
    }
  });

  return (
    <Box flexDirection="column" padding={1} width="100%">
      {/* Worker Selector Bar */}
      <Box borderStyle="single" borderColor="yellow" paddingX={1} gap={2}>
        <Text bold color="yellow">SELECT WORKER TERMINAL:</Text>
        {workers.map((w, idx) => {
          const isSelected = idx === selectedWorkerIndex;
          return (
            <Text
              key={w.id}
              color={isSelected ? 'black' : 'cyan'}
              backgroundColor={isSelected ? 'yellow' : undefined}
              bold={isSelected}
            >
              [{idx + 1}] {w.name} ({w.assignedProvider})
            </Text>
          );
        })}
      </Box>

      {workers.length === 0 && (
        <Box marginTop={1} borderStyle="single" borderColor="gray" padding={1}>
          <Text color="gray">Henüz worker terminali yok. Bir proje başlatıldığında gerçek terminal çıktısı burada görünecek.</Text>
        </Box>
      )}

      {/* Live Terminal View Container */}
      {currentWorker && (
        <Box marginTop={1} flexDirection="column" borderStyle="double" borderColor="green" padding={1}>
          <Box justifyContent="space-between">
            <Text bold color="green">
              WORKER ACTIVITY: {currentWorker.name} ({currentWorker.role}) — {currentWorker.assignedProvider}
            </Text>
            <Text color="gray">{currentWorker.terminalPane}</Text>
          </Box>

          <Box marginY={0}>
            <Text color="cyan">PWD: {currentWorker.workingDirectory || '(idle)'} | Branch: {currentWorker.gitBranch} | Command: {currentWorker.currentCommand}</Text>
          </Box>

          {/* Streaming Output Box — real per-worker terminal log tail, or an honest empty state */}
          <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="gray" padding={1}>
            <Text bold color="yellow">REAL PROCESS OUTPUT (tail):</Text>
            {activeSession && Array.isArray(activeSession.streamingOutput) && activeSession.streamingOutput.length > 0 ? (
              activeSession.streamingOutput.map((line, idx) => (
                <Text key={idx} color={line.startsWith('[exit 0]') ? 'green' : line.startsWith('[exit') ? 'red' : 'white'}>
                  &gt; {line}
                </Text>
              ))
            ) : (
              <Text color="gray">(no output yet — this worker hasn't run a task in this session)</Text>
            )}
          </Box>

          <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="cyan" padding={1}>
            <Text bold color="cyan">CEO BRIEFING:</Text>
            {briefing?.currentIntent ? <Text color="white">Intent: {briefing.currentIntent}</Text> : null}
            {briefing?.latestReport ? <Text color="green">Report: {briefing.latestReport}</Text> : null}
            {briefing?.collaborationSummary ? <Text color="yellow">Team: {briefing.collaborationSummary}</Text> : null}
            {briefing?.risks.map((risk) => <Text key={risk} color="red">Risk: {risk}</Text>)}
            {!briefing?.currentIntent && !briefing?.latestReport && !briefing?.collaborationSummary && !briefing?.risks.length ? (
              <Text color="gray">No evidence-backed executive report is available for this worker yet.</Text>
            ) : null}
          </Box>

          <Box marginTop={1} justifyContent="space-between">
            <Text color="gray">Status: {currentWorker.status}</Text>
            <Text color="cyan">Elapsed: {currentWorker.durationMs}ms</Text>
            <Text color={activeSession?.tokenUsageDetails?.source === 'PROVIDER' ? 'green' : 'yellow'}>
              {activeSession?.tokenUsageDetails?.source === 'PROVIDER' ? 'REAL' : 'EST.'} TOKENS: {activeSession?.tokenUsage ?? 0}
            </Text>
          </Box>
        </Box>
      )}
    </Box>
  );
};
