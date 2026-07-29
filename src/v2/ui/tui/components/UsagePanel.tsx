import React from 'react';
import { Box, Text } from 'ink';

export interface UsagePanelAccountRow {
  authBadge: string;
  providerName: string;
  accountText: string;
}

export interface UsageBarRow {
  label: string;
  /** Real server-reported percent (0-100) — undefined means "no bar to draw", never a guess. */
  usedPercent?: number;
  detail: string;
}

export interface ClaudeActivityRow {
  windowLabel: string;
  inputTokens: number;
  outputTokens: number;
  cacheTokens: number;
  messageCount: number;
}

export interface UsagePanelData {
  accounts: UsagePanelAccountRow[];
  /** Real percent-based bars — currently only Codex's server-reported rate limit qualifies. */
  percentBars: UsageBarRow[];
  /** Real token-composition bars (input/output/cache proportions) — not a limit %, just what
   *  actually happened, since Anthropic doesn't publish a numeric cap to compute a % against. */
  claudeActivity: ClaudeActivityRow[];
  sessionUsageText: string;
}

const BAR_WIDTH = 24;

// Colored by what's actually left, not what's spent — a "fuel gauge" reading (low remaining =
// red warning), since that's what an operator deciding whether they can start another task
// actually needs to know.
function remainingBarColor(remainingPercent: number): string {
  if (remainingPercent <= 20) return 'red';
  if (remainingPercent <= 50) return 'yellow';
  return 'green';
}

const PercentBar: React.FC<{ row: UsageBarRow }> = ({ row }) => {
  if (row.usedPercent === undefined) {
    return (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold>{row.label}</Text>
        <Text color="gray">  {row.detail}</Text>
      </Box>
    );
  }
  const remainingPercent = Math.min(Math.max(100 - row.usedPercent, 0), 100);
  const filled = Math.round((remainingPercent / 100) * BAR_WIDTH);
  const color = remainingBarColor(remainingPercent);
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box justifyContent="space-between">
        <Text bold>{row.label}</Text>
        <Text bold color={color}>%{remainingPercent.toFixed(1)} kaldı</Text>
      </Box>
      <Box>
        <Text color={color}>{'█'.repeat(filled)}</Text>
        <Text color="gray">{'░'.repeat(BAR_WIDTH - filled)}</Text>
      </Box>
      <Text color="gray">  {row.detail}</Text>
    </Box>
  );
};

/** A real proportion bar (input/output/cache share of tokens actually used) — deliberately not a
 *  "% of limit" bar, since no published numeric cap exists to divide by. */
const ClaudeActivityBar: React.FC<{ row: ClaudeActivityRow }> = ({ row }) => {
  const total = row.inputTokens + row.outputTokens + row.cacheTokens;
  const inputWidth = total > 0 ? Math.round((row.inputTokens / total) * BAR_WIDTH) : 0;
  const outputWidth = total > 0 ? Math.round((row.outputTokens / total) * BAR_WIDTH) : 0;
  const cacheWidth = Math.max(0, BAR_WIDTH - inputWidth - outputWidth);
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box justifyContent="space-between">
        <Text bold>{row.windowLabel}</Text>
        <Text color="gray">{row.messageCount} yanıt · {total.toLocaleString('tr-TR')} token</Text>
      </Box>
      <Box>
        <Text color="blue">{'█'.repeat(inputWidth)}</Text>
        <Text color="green">{'█'.repeat(outputWidth)}</Text>
        <Text color="gray">{'█'.repeat(cacheWidth)}</Text>
      </Box>
      <Text color="gray">
        {'  '}<Text color="blue">■</Text> girdi ↑{row.inputTokens.toLocaleString('tr-TR')}{'  '}
        <Text color="green">■</Text> çıktı ↓{row.outputTokens.toLocaleString('tr-TR')}{'  '}
        <Text color="gray">■</Text> önbellek ⇄{row.cacheTokens.toLocaleString('tr-TR')}
      </Text>
    </Box>
  );
};

/** Real-data usage display, styled after oh-my-pi's colored /usage bars — every bar here is
 *  driven by a value actually read from a local file or CLI (see codex_rate_limit_reader.ts /
 *  claude_transcript_usage.ts), never invented to fill the visual. */
export const UsagePanel: React.FC<{ data: UsagePanelData }> = ({ data }) => {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold color="cyan">📊 HESAP & KULLANIM DURUMU</Text>
      <Box flexDirection="column" marginTop={1} marginBottom={1}>
        {data.accounts.map((a, i) => (
          <Text key={i}>{a.authBadge} {a.providerName}: {a.accountText}</Text>
        ))}
      </Box>

      {data.percentBars.map((row, i) => (
        <PercentBar key={i} row={row} />
      ))}

      {data.claudeActivity.length > 0 && (
        <Box flexDirection="column" marginBottom={1}>
          <Text bold color="magenta">🧠 Claude Code gerçek kullanım (bu makinedeki tüm projeler)</Text>
          {data.claudeActivity.map((row, i) => (
            <ClaudeActivityBar key={i} row={row} />
          ))}
          <Text color="gray">(Anthropic plan başına ham token tavanını yayınlamıyor — bu yüzden bir "%kullanılan limit" hesaplamıyoruz, sadece gerçek kullanım oranı.)</Text>
        </Box>
      )}

      <Box marginTop={1}>
        <Text color="white">{data.sessionUsageText}</Text>
      </Box>
    </Box>
  );
};
