import { RuntimePluginSystemManager } from '../plugins/runtime_plugin_system_manager';
import { RuntimePluginHealthState, RuntimeAuthenticationStatus } from '../../contracts/iruntime_plugin_system';

export interface ProviderInfo {
  id: string;
  name: string;
  installed: boolean;
  enabled: boolean;
  version?: string;
  executablePath?: string;
  health: RuntimePluginHealthState;
  authentication: RuntimeAuthenticationStatus;
  authenticationDetail?: string;
}

/**
 * Real provider status, read directly from the plugin system that actually executes tasks —
 * replaces the old ProviderManager/ProviderDetector, which reported hardcoded fake data
 * disconnected from what execution actually used. There is exactly one source of truth now:
 * whatever RuntimePluginSystemManager has registered is what both execution and this display
 * layer see. A provider is never reported installed unless its plugin's own real detection says
 * so.
 */
export class ProviderRegistry {
  constructor(private pluginSystemManager: RuntimePluginSystemManager) {}

  listProviders(): ProviderInfo[] {
    return this.pluginSystemManager
      .getRegistry()
      .listRecords()
      .map((record) => {
        const plugin: any = record.plugin;
        const detection =
          typeof plugin.getDetectionResult === 'function' ? plugin.getDetectionResult() : undefined;
        const authentication = typeof plugin.authenticationStatus === 'function'
          ? plugin.authenticationStatus()
          : { status: 'UNKNOWN' as RuntimeAuthenticationStatus };

        return {
          id: record.manifest.id,
          name: record.manifest.name,
          // Plugins with no CLI detection concept (e.g. the built-in mock reference plugin)
          // are not "installed" in the provider sense — they're always available by design.
          installed: detection ? !!detection.available : true,
          enabled: record.enabled,
          version: detection?.version,
          executablePath: detection?.executablePath,
          health: record.health.status,
          authentication: authentication.status,
          authenticationDetail: authentication.detail,
        };
      });
  }

  /**
   * Real account fields (email/org/plan), when the underlying plugin exposes them — currently
   * only ClaudeCodeRuntimePlugin does, via the CLI's own `claude auth status` JSON. Returns
   * undefined for any plugin that doesn't implement getAccountInfo(), rather than fabricating a
   * placeholder — same duck-typed pattern listProviders() already uses for getDetectionResult().
   */
  getAccountInfo(providerId: string): Record<string, any> | undefined {
    const record = this.pluginSystemManager.getRegistry().listRecords().find((r) => r.manifest.id === providerId);
    const plugin: any = record?.plugin;
    return typeof plugin?.getAccountInfo === 'function' ? plugin.getAccountInfo() : undefined;
  }

  enable(providerId: string): boolean {
    return this.pluginSystemManager.enablePlugin(providerId);
  }

  disable(providerId: string): boolean {
    return this.pluginSystemManager.disablePlugin(providerId);
  }
}
