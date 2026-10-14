import { App, Notice, Plugin, PluginSettingTab, Setting } from 'obsidian';

interface VaultCompilerSettings {
  startingFile: string;
  outputFile: string;
  enableTextMapper: boolean;
}

const DEFAULT_SETTINGS: VaultCompilerSettings = {
  startingFile: 'index2compile.md',
  outputFile: 'compiledtext.md',
  enableTextMapper: true,
};

export default class VaultCompilerPlugin extends Plugin {
  settings: VaultCompilerSettings;

  async onload() {
    await this.loadSettings();

    this.addCommand({
      id: 'compile-vault',
      name: 'Compile vault',
      callback: () => void this.compileVault(),
    });

    this.addSettingTab(new VaultCompilerSettingTab(this.app, this));
  }

  onunload() {}

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async compileVault() {
    new Notice('Vault compilation started.');
    // Implementation will be added by the compiler service.
    new Notice('Vault compilation is not yet implemented.');
  }
}

class VaultCompilerSettingTab extends PluginSettingTab {
  plugin: VaultCompilerPlugin;

  constructor(app: App, plugin: VaultCompilerPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName('Starting file')
      .setDesc('Vault-relative path of the markdown file used as the compilation entry point.')
      .addText(text =>
        text
          .setPlaceholder('index2compile.md')
          .setValue(this.plugin.settings.startingFile)
          .onChange(async value => {
            this.plugin.settings.startingFile = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Output file')
      .setDesc('Vault-relative path of the compiled master file.')
      .addText(text =>
        text
          .setPlaceholder('compiledtext.md')
          .setValue(this.plugin.settings.outputFile)
          .onChange(async value => {
            this.plugin.settings.outputFile = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Enable TextMapper rendering')
      .setDesc('Render text-mapper code blocks to PNG when obsidian-text-mapper is available.')
      .addToggle(toggle =>
        toggle
          .setValue(this.plugin.settings.enableTextMapper)
          .onChange(async value => {
            this.plugin.settings.enableTextMapper = value;
            await this.plugin.saveSettings();
          })
      );
  }
}
