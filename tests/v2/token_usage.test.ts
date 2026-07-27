import { estimateTokenUsage, extractProviderText, parseProviderTokenUsage } from '../../src/v2/application/telemetry/token_usage';

describe('provider token usage telemetry', () => {
  it('reads Claude-style JSON usage and result text', () => {
    const raw = JSON.stringify({ result: 'answer', usage: { input_tokens: 120, output_tokens: 45, cache_read_input_tokens: 10 } });
    expect(parseProviderTokenUsage(raw)).toMatchObject({ inputTokens: 120, outputTokens: 45, totalTokens: 165, source: 'PROVIDER' });
    expect(extractProviderText(raw)).toBe('answer');
  });

  it('reads Codex-style JSONL usage events', () => {
    const raw = [
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'answer' } }),
      JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 300, output_tokens: 80 } }),
    ].join('\n');
    expect(parseProviderTokenUsage(raw)).toMatchObject({ inputTokens: 300, outputTokens: 80, source: 'PROVIDER' });
    expect(extractProviderText(raw)).toBe('answer');
  });

  it('marks non-JSON provider output as estimated instead of pretending it is real', () => {
    expect(parseProviderTokenUsage('plain Antigravity output')).toBeUndefined();
    expect(estimateTokenUsage('1234')).toMatchObject({ totalTokens: 1, source: 'ESTIMATED' });
  });
});
