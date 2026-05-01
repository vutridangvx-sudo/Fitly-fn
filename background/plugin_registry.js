/**
 * Plugin registry for Fitly extension
 * Handles plugin registration and management
 */

class PluginRegistry {
  constructor() {
    this.registry = new Map();
  }

  register(plugin) {
    this.registry.set(plugin.getName(), {
      plugin: plugin,
      metadata: plugin.getMetadata(),
      status: 'loaded',
      lastUsed: Date.now(),
      usageCount: 0
    });
  }

  getPlugin(name) {
    const entry = this.registry.get(name);
    return entry ? entry.plugin : null;
  }

  getAvailablePlugins() {
    return Array.from(this.registry.values()).map(entry => ({
      name: entry.metadata.name,
      version: entry.metadata.version,
      description: entry.metadata.description,
      status: entry.status,
      capabilities: entry.metadata.capabilities
    }));
  }

  getPluginsByCapability(capability) {
    return Array.from(this.registry.values())
      .filter(entry => entry.metadata.capabilities.includes(capability))

 .map(entry => entry.plugin);
  }
}

// Export the plugin registry instance
export default new PluginRegistry();