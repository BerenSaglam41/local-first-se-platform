import React from 'react';
import { Box, Text } from 'ink';
import { TelemetryUsageSummary } from '../../../contracts/itelemetry_aggregator.js';

interface OmpStatusLineProps {
  activeProviderName: string;
  workspaceFolder: string;
  gitBranch: string;
  heapMemoryMb: number;
  usage: TelemetryUsageSummary;
}

/** Compact "12.3k" / "1.2M" formatting — matches oh-my-pi's token segment style. */
function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${n}`;
}

interface StatusSegment {
  bg: string;
  fg: string;
  text: string;
}

/**
 * Powerline-style status line, one segment per colored block, chained with solid
 * triangle separators — mirrors can1357/oh-my-pi's statusLine (model/path/git/tokens/
 * cost/context segments) without depending on a Nerd Font/Powerline font: '▶' is a
 * plain Unicode geometric shape, not a PUA glyph, so it renders on any terminal font.
 */
export const OmpStatusLine: React.FC<OmpStatusLineProps> = ({
  activeProviderName,
  workspaceFolder,
  gitBranch,
  heapMemoryMb,
  usage,
}) => {
  const segments: StatusSegment[] = [
    { bg: 'magenta', fg: 'white', text: ' π ' },
    { bg: 'cyan', fg: 'black', text: ` ⬡ ${activeProviderName} ` },
    { bg: 'yellow', fg: 'black', text: ` 📁 ${workspaceFolder} ` },
    { bg: 'green', fg: 'black', text: ` ⑂ ${gitBranch} ` },
  ];

  if (usage.source === 'UNAVAILABLE') {
    segments.push({ bg: 'gray', fg: 'white', text: ' ⌀ kullanım: henüz veri yok ' });
  } else {
    const sourceMark = usage.source === 'PROVIDER' ? '' : '~';
    segments.push({
      bg: 'blue',
      fg: 'white',
      text: ` ↑${formatTokenCount(usage.inputTokens)} ↓${formatTokenCount(usage.outputTokens)}${sourceMark} `,
    });
    if (usage.cachedInputTokens > 0) {
      segments.push({ bg: 'gray', fg: 'white', text: ` ⇄${formatTokenCount(usage.cachedInputTokens)} ` });
    }
    segments.push({ bg: 'red', fg: 'white', text: ` $${usage.estimatedCostUSD.toFixed(4)}${sourceMark} ` });
  }

  segments.push({ bg: 'blackBright', fg: 'white', text: ` ◫ ${heapMemoryMb}MB ↺ ` });

  return (
    <Box width="100%">
      {segments.map((segment, index) => {
        const next = segments[index + 1];
        return (
          <React.Fragment key={index}>
            <Text backgroundColor={segment.bg} color={segment.fg}>{segment.text}</Text>
            <Text backgroundColor={next?.bg} color={segment.bg as any}>{'▶'}</Text>
          </React.Fragment>
        );
      })}
    </Box>
  );
};
