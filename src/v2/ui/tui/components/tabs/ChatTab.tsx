import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';
import SelectInput from 'ink-select-input';
import { TelemetrySnapshot } from '../../../../contracts/itelemetry_aggregator';
import { Kernel } from '../../../../kernel/kernel';

export interface ChatSubmitResult {
  success: boolean;
  summary: string;
  sender?: 'ALICE' | 'SYSTEM' | 'WORKER';
  providerName?: string;
  workerName?: string;
  /** Present only for /usage — lets the TUI render real colored bars instead of plain text. */
  usagePanel?: import('../UsagePanel').UsagePanelData;
}

interface ChatTabProps {
  snapshot: TelemetrySnapshot;
  onSubmitChatGoal: (chatPrompt: string) => Promise<ChatSubmitResult>;
  messages: ChatMessage[];
  onMessagesChange: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onExitChat: () => void;
  kernel?: Kernel;
}

export interface ChatMessage {
  id: string;
  sender: 'USER' | 'SYSTEM';
  text: string;
  timestamp: string;
  pending?: boolean;
}

export const ChatTab: React.FC<ChatTabProps> = ({ snapshot, onSubmitChatGoal, messages, onMessagesChange, onExitChat, kernel }) => {
  const [inputVal, setInputVal] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [menuMode, setMenuMode] = useState<'NONE' | 'AUTH' | 'WORKER_NAME' | 'WORKER_PROVIDER'>('NONE');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('');

  useInput((_input: string, key: any) => {
    if (key.escape) {
      if (menuMode !== 'NONE') {
        setMenuMode('NONE');
        setInputVal('');
      } else {
        onExitChat();
      }
    }
  });

  const slashMenuItems = [
    { label: '🔐 /auth — Yapay Zeka Hesap Bağlama & Giriş Durumu (Yön tuşlarıyla seçin)', value: 'AUTH' },
    { label: '🤖 /worker — Çalışan AI Motorunu Değiştir (Worker-AI Ataması)', value: 'WORKER' },
    { label: '🖥️ /terminals — Masaüstünde 5 Tane Fiziksel OS Terminal Penceresi Aç', value: 'TERMINALS' },
    { label: '📊 /status — Çalışanların ve Motorların Durumunu Göster', value: 'STATUS' },
    { label: '🚀 /start — Mimar Alice İle Kararlaştırılan Projeyi Başlat', value: 'START' },
    { label: '❓ /help — Kullanım Kılavuzu', value: 'HELP' },
  ];

  const authMenuItems = [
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
  });

  const workerNameItems = [
    { label: '👤 Alice (Planner / Architect)', value: 'Alice' },
    { label: '👤 Bob (Software Engineer / Backend)', value: 'Bob' },
    { label: '👤 Charlie (Security & Reliability)', value: 'Charlie' },
    { label: '👤 Diana (QA & Accessibility)', value: 'Diana' },
    { label: '👤 Eve (Research & Release)', value: 'Eve' },
  ];

  const workerProviderItems = [
    { label: '⭐️ Antigravity AI Engine (agy)', value: 'antigravity' },
    { label: '   Claude Code CLI (claude)', value: 'claude' },
    { label: '   Codex CLI (codex)', value: 'codex' },
  ];

  const handleSlashSelect = (item: { label: string; value: string }) => {
    if (item.value === 'AUTH') {
      setMenuMode('AUTH');
      setInputVal('/auth');
    } else if (item.value === 'WORKER') {
      setMenuMode('WORKER_NAME');
      setInputVal('/worker');
    } else if (item.value === 'TERMINALS') {
      setMenuMode('NONE');
      setInputVal('');
      handleSend('/terminals');
    } else if (item.value === 'STATUS') {
      setMenuMode('NONE');
      setInputVal('');
      handleSend('/status');
    } else if (item.value === 'START') {
      setMenuMode('NONE');
      setInputVal('');
      handleSend('/start');
    } else if (item.value === 'HELP') {
      setMenuMode('NONE');
      setInputVal('');
      handleSend('/help');
    }
  };

  const handleAuthSelect = (item: { label: string; value: string }) => {
    setMenuMode('NONE');
    setInputVal('');
    handleSend(`/auth ${item.value}`);
  };

  const handleWorkerNameSelect = (item: { label: string; value: string }) => {
    setSelectedWorkerId(item.value);
    setMenuMode('WORKER_PROVIDER');
    setInputVal(`/worker ${item.value}`);
  };

  const handleWorkerProviderSelect = (item: { label: string; value: string }) => {
    const workerName = selectedWorkerId || 'Alice';
    setMenuMode('NONE');
    setInputVal('');
    setSelectedWorkerId('');
    handleSend(`/worker ${workerName} ${item.value}`);
  };
  const teamMessages = snapshot.teamDiscussion.slice(0, 8);
  const executiveBriefings = snapshot.workerBriefings.filter((briefing) =>
    briefing.currentIntent || briefing.latestReport || briefing.collaborationSummary || briefing.risks.length > 0
  ).slice(0, 8);
  const handleSend = (val: string) => {
    if (submitting) return;
    const text = val.trim();
    if (!text) return;

    if (menuMode !== 'NONE') return;

    if (text.startsWith('/')) {
      const knownFullCommands = [
        '/auth', '/login', '/worker', '/terminals', '/windows',
        '/status', '/help', '/yardim', '/hide', '/output', '/start', '/baslayalim',
        '/usage', '/kullanim', '/clear', '/version', '/quit', '/exit'
      ];
      const firstWord = text.split(/\s+/)[0].toLowerCase();
      const isKnownFullCommand = knownFullCommands.includes(firstWord);
      const filterTerm = text.slice(1).trim().toLowerCase();
      const filteredCount = slashMenuItems.filter(
        (item: { label: string; value: string }) => item.label.toLowerCase().includes(filterTerm) || item.value.toLowerCase().includes(filterTerm)
      ).length;
      if (!isKnownFullCommand && filteredCount > 0) {
        return;
      }
    }
    const userMsg: ChatMessage = {
      id: `m-${Date.now()}`,
      sender: 'USER',
      text,
      timestamp: new Date().toLocaleTimeString(),
    };
    const pendingId = `m-${Date.now() + 1}`;
    const pendingMsg: ChatMessage = {
      id: pendingId,
      sender: 'SYSTEM',
      text: 'CTO is coordinating the workforce; waiting for a real executive report...',
      timestamp: new Date().toLocaleTimeString(),
      pending: true,
    };

    onMessagesChange((prev) => [...prev, userMsg, pendingMsg]);
    setInputVal('');
    setSubmitting(true);

    // The message shown once this resolves is the real execution summary — never a scripted
    // "Bob is executing..." line generated before any work actually happened.
    onSubmitChatGoal(text)
      .then((result) => {
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === pendingId
              ? { ...m, text: result.summary, pending: false }
              : m
          )
        );
      })
      .catch((error: any) => {
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === pendingId
              ? { ...m, text: `Chat execution error: ${error?.message || 'Unknown error'}`, pending: false }
              : m
          )
        );
      })
      .finally(() => setSubmitting(false));
  };

  return (
    <Box flexDirection="column" padding={1} width="100%">
      <Text bold color="green">
        COMMAND CENTER  /  Tell the team what to build or change
      </Text>
      <Text color="gray">You are the CEO. The CTO layer coordinates the team and reports decisions, risks, and progress here.</Text>

      {/* Chat Messages Log */}
      <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="cyan" padding={1} height={12}>
        {messages.slice(-8).map((m) => (
          <Box key={m.id} marginY={0}>
            <Text bold color={m.sender === 'USER' ? 'yellow' : m.pending ? 'gray' : 'cyan'}>
              [{m.timestamp}] {m.sender}: {m.text}
            </Text>
          </Box>
        ))}
      </Box>

      <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="magenta" padding={1}>
        <Text bold color="magenta">TEAM DISCUSSION  /  Worker-to-worker coordination</Text>
        {teamMessages.length === 0 ? (
          <Text color="gray">No real team messages have been recorded yet.</Text>
        ) : teamMessages.map((message) => (
          <Text key={message.id} color={message.messageType === 'QUESTION' ? 'yellow' : message.messageType === 'ANSWER' ? 'green' : 'gray'}>
            [{new Date(message.timestamp).toLocaleTimeString()}] [{message.messageType}] {message.senderName} → {message.recipientName || 'TEAM'}: {message.summary}
          </Text>
        ))}
      </Box>

      <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="cyan" padding={1}>
        <Text bold color="cyan">CEO BRIEFING  /  Evidence-backed workforce reports</Text>
        {executiveBriefings.length === 0 ? (
          <Text color="gray">No worker activity has produced an executive report yet.</Text>
        ) : executiveBriefings.map((briefing) => (
          <Box key={briefing.workerId} flexDirection="column">
            <Text color="white">{briefing.workerName} ({briefing.role}) [{briefing.phase}]</Text>
            {briefing.currentIntent ? <Text color="gray">  Intent: {briefing.currentIntent}</Text> : null}
            {briefing.latestReport ? <Text color="green">  Report: {briefing.latestReport}</Text> : null}
            {briefing.collaborationSummary ? <Text color="yellow">  Team: {briefing.collaborationSummary}</Text> : null}
            {briefing.risks.map((risk) => <Text key={risk} color="red">  Risk: {risk}</Text>)}
            {briefing.needsCeoDecision ? <Text color="magenta">  CEO decision requested.</Text> : null}
          </Box>
        ))}
      </Box>

      {(inputVal === '/' || menuMode === 'AUTH' || menuMode === 'WORKER_NAME' || menuMode === 'WORKER_PROVIDER') && (
        <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="yellow" padding={1}>
          <Text bold color="yellow">
            SE-OS KOMUT PALETİ  /  Yön tuşlarıyla seçin, ENTER'a basın
          </Text>
          {inputVal === '/' && menuMode === 'NONE' && (
            <SelectInput items={slashMenuItems} onSelect={handleSlashSelect} />
          )}
          {menuMode === 'AUTH' && (
            <SelectInput items={authMenuItems} onSelect={handleAuthSelect} />
          )}
          {menuMode === 'WORKER_NAME' && (
            <Box flexDirection="column">
              <Text color="cyan">Çalışan AI Motorunu Değiştirmek İçin Çalışanı Seçin:</Text>
              <SelectInput items={workerNameItems} onSelect={handleWorkerNameSelect} />
            </Box>
          )}
          {menuMode === 'WORKER_PROVIDER' && (
            <Box flexDirection="column">
              <Text color="cyan">{selectedWorkerId} İçin Yeni AI Motorunu Seçin:</Text>
              <SelectInput items={workerProviderItems} onSelect={handleWorkerProviderSelect} />
            </Box>
          )}
        </Box>
      )}

      <Box marginTop={1} borderStyle="single" borderColor="yellow" paddingX={1}>
        <Text bold color="yellow">YOU  &gt; </Text>
        <TextInput
          focus={true}
          value={inputVal}
          onChange={setInputVal}
          onSubmit={handleSend}
          placeholder={submitting ? 'Current project is running...' : 'Type / for command palette or talk to Alice...'}
        />
      </Box>
      <Box marginTop={0}>
        <Text color="gray">Enter = send CEO goal  ·  ESC = overview  ·  Tab = next tab  {submitting ? '·  The team is working…' : ''}</Text>
      </Box>
    </Box>
  );
};
