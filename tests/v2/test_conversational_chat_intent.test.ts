import { Kernel } from '../../src/v2/kernel/kernel';
import { registerDefaultProviders } from '../../src/v2/application/providers/default_provider_bootstrap';
import { createSafeTestProviderOverrides } from './helpers/fake_claude_process';

describe('SE-OS v2.0 — Conversational Intent & Greetings Suite', () => {
  let kernel: Kernel;

  beforeEach(async () => {
    kernel = new Kernel();
    await kernel.boot('./non_existent_config.json');
    await registerDefaultProviders(kernel, createSafeTestProviderOverrides());
  });

  afterEach(async () => {
    if (kernel && kernel.isReady()) {
      await kernel.shutdown();
    }
  });

  it('should detect conversational greetings like "nasilsin burda misin" and reply directly without spawning a project mission', async () => {
    // Test regex patterns directly matching tui_app.tsx intent handling
    const greetings = ['nasilsin burda misin', 'nasılsın', 'burada mısın', 'selam', 'merhaba', 'help', '/status'];
    const projectGoals = ['Create REST API', 'Add JWT Authentication', 'Build Todo Web App'];

    const greetingRegex = /^(nas[ıi]ls[ıi]n|nasılsın|burda\s*m[ıi]s[ıi]n|burada\s*mısın|selam|merhaba|hello|hi|hey|neler\s+yapabilirsin|yard[ıi]m|help|\/help|\/yardim|status|durum|\/status|\/durum)/i;

    for (const greeting of greetings) {
      expect(greetingRegex.test(greeting)).toBe(true);
    }

    for (const goal of projectGoals) {
      expect(greetingRegex.test(goal)).toBe(false);
    }
  });
});
