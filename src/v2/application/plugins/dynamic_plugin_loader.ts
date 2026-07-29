import * as fs from 'fs';
import * as path from 'path';
import { IRuntimePlugin } from '../../contracts/iruntime_plugin_system';
import { IRuntimePlugin as ILegacyRuntimePlugin } from '../../contracts/iplugin_framework';
import { LegacyPluginAdapter } from './legacy_plugin_adapter';
import { IEventStore } from '../../contracts/ievent_store';

interface PluginManifestData {
  id: string;
  name: string;
  version: string;
  entryPoint: string;
  capabilities?: string[];
  minKernelVersion?: string;
  className?: string;
}

export class DynamicPluginLoader {
  constructor(private eventStore?: IEventStore) {}

  /**
   * Scans the given directory for subdirectories containing a plugin.json file.
   * Loads and instantiates the plugin, wrapping legacy ones via LegacyPluginAdapter.
   */
  async loadPluginsFromDirectory(pluginsDir: string): Promise<IRuntimePlugin[]> {
    const loadedPlugins: IRuntimePlugin[] = [];
    const absoluteDir = path.resolve(pluginsDir);

    if (!fs.existsSync(absoluteDir)) {
      return [];
    }

    try {
      const entries = await fs.promises.readdir(absoluteDir, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }

        const pluginFolder = path.join(absoluteDir, entry.name);
        const manifestPath = path.join(pluginFolder, 'plugin.json');

        if (!fs.existsSync(manifestPath)) {
          continue;
        }

        try {
          const manifestContent = await fs.promises.readFile(manifestPath, 'utf-8');
          const manifest: PluginManifestData = JSON.parse(manifestContent);

          if (!manifest.id || !manifest.entryPoint) {
            continue;
          }

          // Resolve the entry point path (handling TS or compiled JS)
          const entryPointPath = path.resolve(pluginFolder, manifest.entryPoint);
          
          // Dynamic import is required here because plugin path is resolved at runtime
          // from dynamic directory scanning, making static compile-time imports impossible.
          const module = await import(entryPointPath);
          // Find the plugin class in the exports
          let PluginClass: new () => ILegacyRuntimePlugin | undefined = module.default;

          if (!PluginClass) {
            if (manifest.className && typeof module[manifest.className] === 'function') {
              PluginClass = module[manifest.className];
            } else {
              // Fallback: look for the first exported class ending in "Plugin" or just the first function export
              for (const key of Object.keys(module)) {
                if (typeof module[key] === 'function') {
                  if (key.endsWith('Plugin')) {
                    PluginClass = module[key];
                    break;
                  }
                  if (!PluginClass) {
                    PluginClass = module[key];
                  }
                }
              }
            }
          }

          if (!PluginClass) {
            continue;
          }

          // Instantiate and wrap the legacy plugin in our adapter
          const instance = new PluginClass();
          if (instance) {
            const adapter = new LegacyPluginAdapter(instance, this.eventStore);
            loadedPlugins.push(adapter);
          }
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : 'Unknown error';
          console.warn(`[DynamicPluginLoader] Failed to load plugin in ${entry.name}: ${errorMsg}`);
        }
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Unknown error';
      console.warn(`[DynamicPluginLoader] Error reading plugins directory: ${errorMsg}`);
    }

    return loadedPlugins;
  }
}
