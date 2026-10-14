import { App, Notice, Plugin, PluginSettingTab, Setting, TFile } from 'obsidian';
import { InMemoryVaultCompiler } from './compiler.ts';
import { ObsidianLinkResolver } from './resolver.ts';
import { ObsidianAssetManager } from './assets.ts';
import { computeContentHash } from './utils.ts';
import {
  isDesktopRuntime,
  renderTextMapperBlock,
} from './textmapper.ts';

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

    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (file instanceof TFile && file.extension.toLowerCase() === 'md') {
          menu.addItem(item => {
            item
              .setTitle('Compile vault from this file')
              .setIcon('document')
              .onClick(() => {
                this.settings.startingFile = file.path;
                void this.saveSettings();
                void this.compileVault();
              });
          });
        }
      })
    );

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
    const startingFile = this.app.vault.getAbstractFileByPath(this.settings.startingFile);
    if (!(startingFile instanceof TFile)) {
      new Notice('Starting file not found.');
      return;
    }

    const outputFile = this.settings.outputFile;
    const existingOutput = this.app.vault.getAbstractFileByPath(outputFile);
    if (existingOutput && !window.confirm(`Overwrite existing file ${outputFile}?`)) {
      new Notice('Compilation cancelled.');
      return;
    }

    new Notice('Vault compilation started.');

    try {
      const sourceSnapshot = new Map(this.app.vault.getFiles().map(file => [file.path, file.stat.mtime]));
      const files: Record<string, string> = {};
      const vaultFiles = this.app.vault.getFiles();
      for (const file of vaultFiles) {
        if (file.extension.toLowerCase() === 'md') {
          files[file.path] = await this.app.vault.read(file);
        } else {
          files[file.path] = '';
        }
      }

      const resolver = new ObsidianLinkResolver(this.app);
      const compiler = new InMemoryVaultCompiler(files, {
        enableTextMapper: this.settings.enableTextMapper,
        assetFolder: 'assets',
        resolve: (raw: string, currentFile: string) => resolver.resolve(raw, currentFile),
      });

      const result = compiler.compile(this.settings.startingFile);

      const outputDir = outputFile.includes('/') ? outputFile.slice(0, outputFile.lastIndexOf('/')) : '';
      if (outputDir) {
        await this.ensureFolder(outputDir);
      }
      await this.ensureFolder(outputDir ? `${outputDir}/assets` : 'assets');

      const assetManager = new ObsidianAssetManager(this.app);
      const usedAssetNames = new Set(compiler.assetNames);
      for (const [sourcePath, destination] of compiler.sourceToAssetMap) {
        const destPath = outputDir ? `${outputDir}/${destination}` : destination;
        assetManager.getDestination(sourcePath, outputDir, usedAssetNames);
        await assetManager.copy(sourcePath, destPath);
      }

      if (this.settings.enableTextMapper) {
        const resultContent = result.content;
        const refs = new Set([...resultContent.matchAll(/assets\/textmapper\/([0-9a-fA-F]+)_0001\.png/g)].map(match => match[0]));
        const blockMap = new Map<string, string>();
        for (const file of vaultFiles) {
          if (!file.path.toLowerCase().endsWith('.md')) continue;
          const content = files[file.path];
          for (const match of content.matchAll(/```text-mapper\n([\s\S]*?)\n```/g)) {
            const hash = computeContentHash(match[1]);
            if (!blockMap.has(hash)) {
              blockMap.set(hash, match[1]);
            }
          }
        }

        for (const ref of refs) {
          const hash = ref.match(/assets\/textmapper\/([0-9a-fA-F]+)_0001\.png/)?.[1]?.toLowerCase();
          const code = hash ? blockMap.get(hash) : undefined;
          const destinationPath = outputDir ? `${outputDir}/${ref}` : ref;
          if (!isDesktopRuntime() || !code) {
            const message = !isDesktopRuntime() ? 'desktop runtime required' : 'source block not found';
            result.content = result.content.replace(
              new RegExp('!\\\\[[^\\]]*\\\\]\\\\(' + this.escapeRegExp(ref) + '\\\\)', 'g'),
              `<!-- TextMapper Render Failure: ${message} -->`
            );
            continue;
          }
          try {
            await renderTextMapperBlock(this.app, code, destinationPath);
          } catch (error) {
            const message = (error as Error).message;
            result.content = result.content.replace(
              new RegExp('!\\\\[[^\\]]*\\\\]\\\\(' + this.escapeRegExp(ref) + '\\\\)', 'g'),
              `<!-- TextMapper Render Failure: ${message} -->`
            );
          }
        }
      }

      await this.writeText(outputFile, result.content);
      await this.verifySourceVaultUnchanged(sourceSnapshot, outputDir);

      new Notice(
        `Compilation complete: ${result.stats.filesProcessed} files, ${result.stats.assetsCopied} assets, ${result.stats.assetsDeduplicated} deduplicated.`
      );

      new Notice(
        `Compilation complete: ${result.stats.filesProcessed} files, ${result.stats.assetsCopied} assets, ${result.stats.assetsDeduplicated} deduplicated.`
      );
    } catch (error) {
      new Notice(`Compilation failed: ${(error as Error).message}`);
    }
  }

  private async ensureFolder(path: string): Promise<void> {
    const parts = path.split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (!existing) {
        await this.app.vault.createFolder(current);
      }
    }
  }

  private escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&');
  }

  private async verifySourceVaultUnchanged(snapshot: Map<string, number>, outputDir: string): Promise<void> {
    const outputPrefix = outputDir ? `${outputDir}/` : '';
    for (const file of this.app.vault.getFiles()) {
      if (file.path === this.settings.outputFile || file.path.startsWith(`${outputPrefix}assets/`)) {
        continue;
      }
      const before = snapshot.get(file.path);
      if (before === undefined) {
        throw new Error(`Unexpected new vault file created during compilation: ${file.path}`);
      }
      if (before !== file.stat.mtime) {
        throw new Error(`Source vault file was modified during compilation: ${file.path}`);
      }
    }
  }

  private async writeText(path: string, content: string): Promise<void> {
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing) {
      await this.app.vault.modify(existing as unknown as TFile, content);
    } else {
      await this.app.vault.create(path, content);
    }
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
      .setDesc('Render text-mapper code blocks to PNG path references when supported.')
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
