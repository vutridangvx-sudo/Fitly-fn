/**
 * Plugin loader for Fitly extension
 * Handles loading and managing plugins for the extension
 */

class Plugin {
  constructor(name, execute, canHandle, getConfigurationSchema, getCapabilities) {
    this.name = name;
    this.execute = execute;
    this.canHandle = canHandle;
    this.getConfigurationSchema = getConfigurationSchema;
    this.getCapabilities = getCapabilities;
  }

  getName() {
    return this.name;
  }
}

class PluginLoader {
  constructor(settingsManager, messageRouter) {
    this.settingsManager = settingsManager;
    this.messageRouter = messageRouter;
    this.plugins = new Map();
    this.pluginPaths = [
      '/Fitly/plugins/core',
      '/Fitly/plugins/user'
    ];
  }

  async loadPlugins() {
    // Create plugins directory if it doesn't exist
    for (const path of this.pluginPaths) {
      // Load all plugins in directory
      const pluginDirs = await this.listPluginDirectories(path);

      for (const dir of pluginDirs) {
        const pluginMetadata = await this.readPluginMetadata(dir);
        if (pluginMetadata && this.validatePlugin(pluginMetadata)) {
          const plugin = await this.loadPluginImplementation(dir);
          this.plugins.set(plugin.getName(), plugin);

          // Register plugin with message router
          this.messageRouter.registerPlugin(plugin.getName(), plugin.execute);
        }
      }
    }
  }

  async listPluginDirectories(directoryPath) {
    // Implementation would use filesystem tools to list directories
    // This is a simplified example - actual implementation would use proper filesystem APIs
    return [];
  }

  validatePlugin(metadata) {
    // Validate plugin metadata against required fields
    return metadata.name &&
           metadata.version &&
           metadata.description &&
           typeof metadata.execute === 'function';
  }

  async findPluginsForContext(context) {
    // Return plugins that can handle the current context
    const matchingPlugins = [];
    for (const [name, plugin] of this.plugins.entries()) {
      if (plugin.canHandle(context)) {
        matchingPlugins.push(plugin);
      }
    }
    return matchingPlugins;
  }
}

// Export the plugin loader instance
export default new PluginLoader();