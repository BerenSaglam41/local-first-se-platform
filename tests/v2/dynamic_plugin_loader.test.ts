import { Kernel } from '../../src/v2/kernel/kernel';
import { registerDefaultProviders } from '../../src/v2/application/providers/default_provider_bootstrap';
import { createSafeTestProviderOverrides } from './helpers/fake_claude_process';

describe('Dynamic Plugin Loader & Legacy Adapter Integration Test Suite', () => {
  let kernel: Kernel;

  beforeEach(async () => {
    kernel = new Kernel();
    await kernel.boot('./non_existent_config.json');
    // Boots with default providers + dynamic plugins
    await registerDefaultProviders(kernel, createSafeTestProviderOverrides());
  });

  afterEach(async () => {
    await kernel.shutdown();
  });

  it('should successfully discover and register the dynamic plugins from `./plugins`', () => {
    const providerRegistry = kernel.getProviderRegistry();
    const providers = providerRegistry.listProviders();

    // Verify that the dynamic plugin `plugin-claude-cli` from `./plugins/claude-cli/plugin.json` is registered
    const dynamicPlugin = providers.find((p) => p.id === 'plugin-claude-cli');
    
    expect(dynamicPlugin).toBeDefined();
    expect(dynamicPlugin?.name).toBe('Claude CLI Runtime Plugin');
    expect(dynamicPlugin?.enabled).toBe(true);
  });

  it('should successfully execute tasks through the dynamic plugin adapter and track usage', async () => {
    const pluginSystemManager = (kernel as any).container.resolve('RuntimePluginSystemManager');
    const plugin = pluginSystemManager.getPlugin('plugin-claude-cli');

    expect(plugin).toBeDefined();

    // Execute a test task payload
    const result = await plugin.execute({
      workerId: 'emp-test',
      prompt: 'Verify dynamic plugin integration',
      workspacePath: './',
    });

    expect(result.success).toBe(true);
    expect(result.pluginId).toBe('plugin-claude-cli');
    expect(result.output).toBeDefined();
    expect(result.tokenUsage).toBeDefined();
    expect(result.tokenUsage.totalTokens).toBeGreaterThan(0);
    expect(result.tokenUsage.source).toBe('ESTIMATED');
  });
});
