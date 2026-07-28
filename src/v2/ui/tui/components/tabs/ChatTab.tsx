import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';
import { TelemetrySnapshot } from '../../../../contracts/itelemetry_aggregator';
import { Kernel } from '../../../../kernel/kernel';

export interface ChatSubmitResult {
  success: boolean;
  summary: string;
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
  useInput((_input: string, key: any) => {
    if (key.escape) onExitChat();
  });

  const availableCommands = [
    { cmd: '/worker <name> <provider>', desc: 'Yapay zeka motorunu değiştir (Örn: /worker Alice antigravity)' },
    { cmd: '/auth <provider>', desc: 'Hesap bağlama ve doğrulama durumunu incele (Örn: /auth claude)' },
    { cmd: '/terminals', desc: 'Masaüstünde 5 adet fiziksel canlı OS terminal penceresi aç' },
    { cmd: '/status', desc: 'Canlı çalışanların ve AI sağlayıcılarının durumunu göster' },
    { cmd: '/start', desc: 'Mimar Alice ile kararlaştırılan projeyi 5 terminalde başlat' },
    { cmd: '/help', desc: 'Komut paleti ve kullanım rehberini göster' },
    { cmd: '/exit', desc: 'SE-OS sistemini ve açılan pencereleri kapat' },
  ];

  const matchingCommands = inputVal.startsWith('/')
    ? availableCommands.filter((c) => c.cmd.toLowerCase().startsWith(inputVal.toLowerCase()) || inputVal === '/')
    : [];

  const teamMessages = kernel
    ? kernel.getWorkerStore().list().flatMap((worker) => kernel.getCollaborationEngine().getInbox(worker.id).map((message) => ({ ...message, recipientName: worker.name }))).slice(-8)
    : [];
  const handleSend = (val: string) => {
    if (submitting) return;
    const text = val.trim();
    if (!text) return;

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
      text: 'Dispatched to workers, running...',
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
      <Text color="gray">You are the owner. SE-OS plans the work, assigns the right engineer, and reports the result here.</Text>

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
        <Text bold color="magenta">TEAM MAILBOX  /  Questions, answers, reviews</Text>
        {teamMessages.length === 0 ? (
          <Text color="gray">No worker messages yet. They will appear here when the team coordinates.</Text>
        ) : teamMessages.map((message) => (
          <Text key={message.id} color={message.messageType === 'QUESTION' ? 'yellow' : message.messageType === 'ANSWER' ? 'green' : 'gray'}>
            [{message.messageType}] {message.senderId} → {message.recipientName}: {message.summary}
          </Text>
        ))}
      </Box>

      {inputVal.startsWith('/') && matchingCommands.length > 0 && (
        <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor="yellow" padding={1}>
          <Text bold color="yellow">COMMAND PALETTE  /  Type slash commands (OMP Style)</Text>
          {matchingCommands.map((c) => (
            <Box key={c.cmd} justifyContent="space-between">
              <Text bold color="cyan">{c.cmd}</Text>
              <Text color="gray">{c.desc}</Text>
            </Box>
          ))}
        </Box>
      )}

      <Box marginTop={1} borderStyle="single" borderColor="yellow" paddingX={1}>
        <Text bold color="yellow">YOU  &gt; </Text>
        <TextInput value={inputVal} onChange={setInputVal} onSubmit={handleSend} placeholder={submitting ? 'Current project is running...' : 'Type / for command palette or talk to Alice...'} />
      </Box>
      <Box marginTop={0}>
        <Text color="gray">Enter = send goal  ·  ESC = overview  ·  Tab = next tab  {submitting ? '·  The team is working…' : ''}</Text>
      </Box>
    </Box>
  );
};
