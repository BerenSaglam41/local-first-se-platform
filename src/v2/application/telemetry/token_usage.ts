export type TokenUsageSource = 'PROVIDER' | 'ESTIMATED' | 'UNAVAILABLE';

export interface TokenUsageDetails {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  totalTokens: number;
  source: TokenUsageSource;
}

const NUMBER_KEYS = {
  inputTokens: ['input_tokens', 'inputTokens', 'prompt_tokens', 'promptTokens'],
  outputTokens: ['output_tokens', 'outputTokens', 'completion_tokens', 'completionTokens'],
  cachedInputTokens: ['cache_read_input_tokens', 'cacheReadInputTokens', 'cached_input_tokens', 'cachedInputTokens'],
};

function numberAt(value: Record<string, any>, keys: string[]): number | undefined {
  for (const key of keys) {
    if (typeof value[key] === 'number' && Number.isFinite(value[key])) return value[key];
  }
  return undefined;
}

function findUsage(value: any): TokenUsageDetails | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const usage = value.usage || value.token_usage || value.tokenUsage;
  if (usage && typeof usage === 'object') {
    const inputTokens = numberAt(usage, NUMBER_KEYS.inputTokens) || 0;
    const outputTokens = numberAt(usage, NUMBER_KEYS.outputTokens) || 0;
    const cachedInputTokens = numberAt(usage, NUMBER_KEYS.cachedInputTokens);
    if (inputTokens || outputTokens || cachedInputTokens) {
      return { inputTokens, outputTokens, cachedInputTokens, totalTokens: inputTokens + outputTokens, source: 'PROVIDER' };
    }
  }
  for (const child of Object.values(value)) {
    const found = findUsage(child);
    if (found) return found;
  }
  return undefined;
}

function parseJsonLines(raw: string): any[] {
  return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

export function parseProviderTokenUsage(raw: string): TokenUsageDetails | undefined {
  try {
    return findUsage(JSON.parse(raw));
  } catch {
    return parseJsonLines(raw).map(findUsage).find(Boolean) as TokenUsageDetails | undefined;
  }
}

export function estimateTokenUsage(text: string): TokenUsageDetails {
  const outputTokens = text ? Math.ceil(text.length / 4) : 0;
  return { inputTokens: 0, outputTokens, totalTokens: outputTokens, source: 'ESTIMATED' };
}

export function extractProviderText(raw: string): string {
  try {
    const value = JSON.parse(raw);
    if (typeof value.result === 'string') return value.result;
    if (typeof value.output === 'string') return value.output;
    if (typeof value.message === 'string') return value.message;
  } catch {
    const messages = parseJsonLines(raw).flatMap((event) => {
      const text = event?.item?.text || event?.item?.content || event?.message?.content || event?.text;
      return typeof text === 'string' ? [text] : [];
    });
    if (messages.length) return messages.join('\n');
  }
  return raw;
}
