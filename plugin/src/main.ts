/* eslint-disable @typescript-eslint/no-explicit-any */
import { App, Modal, Notice, Plugin, PluginSettingTab, Setting, TFile } from 'obsidian';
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
  outputFolder: string;
  outputFile: string;
  enableTextMapper: boolean;
  normaliseHeadings: boolean;
}

const DEFAULT_SETTINGS: VaultCompilerSettings = {
  startingFile: 'index2compile.md',
  outputFolder: '',
  outputFile: 'compiledtext.md',
  enableTextMapper: true,
  normaliseHeadings: false,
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
                new ExportPathModal(this.app, this).open();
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
    if (this.settings.outputFile.includes('/') && !this.settings.outputFolder) {
      const parts = this.settings.outputFile.split('/').filter(Boolean);
      this.settings.outputFile = parts.pop() || DEFAULT_SETTINGS.outputFile;
      this.settings.outputFolder = parts.join('/');
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  getOutputPath(): string {
    return this.settings.outputFolder
      ? `${this.settings.outputFolder}/${this.settings.outputFile}`
      : this.settings.outputFile;
  }

  async compileVault() {
    const startingFile = this.app.vault.getAbstractFileByPath(this.settings.startingFile);
    if (!(startingFile instanceof TFile)) {
      new Notice('Starting file not found.');
      return;
    }

    const outputFile = this.getOutputPath();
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
        normaliseHeadings: this.settings.normaliseHeadings,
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
              new RegExp('!\\[[^\\]]*\\]\\(' + this.escapeRegExp(ref) + '\\)', 'g'),
              `<!-- TextMapper Render Failure: ${message} -->`
            );
            continue;
          }
          try {
            await renderTextMapperBlock(this.app, code, destinationPath);
          } catch (error) {
            const message = (error as Error).message;
            result.content = result.content.replace(
              new RegExp('!\\[[^\\]]*\\]\\(' + this.escapeRegExp(ref) + '\\)', 'g'),
              `<!-- TextMapper Render Failure: ${message} -->`
            );
          }
        }
      }

      await this.writeText(outputFile, result.content);

      const ignoredPaths = new Set([outputFile]);
      if (result.warningDetails?.length) {
        const now = new Date();
        const pad = (value: number) => String(value).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
        const warningPath = outputDir ? `${outputDir}/warnings_${stamp}.md` : `warnings_${stamp}.md`;
        const escapeCell = (value: unknown) =>
          String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ');
        const lines = [
          '# Compilation warnings',
          '',
          '| warning | original link | filename of imported file where the original link was | line number within that filename |',
          '|---|---|---|---|',
          ...result.warningDetails.map(detail =>
            `| ${escapeCell(detail.message)} | ${escapeCell(detail.link)} | ${escapeCell(detail.file)} | ${detail.line} |`
          ),
        ];
        await this.writeText(warningPath, lines.join('\n'));
        ignoredPaths.add(warningPath);
      }

      await this.verifySourceVaultUnchanged(sourceSnapshot, outputDir, ignoredPaths);

      new Notice(
        `Compilation complete: ${result.stats.filesProcessed} files, ${result.stats.assetsCopied} assets, ${result.stats.assetsDeduplicated} deduplicated.`
      );
    } catch (error) {
      new Notice(`Compilation failed: ${(error as Error).message}`);
    }
  }

  private escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private async verifySourceVaultUnchanged(snapshot: Map<string, number>, outputDir: string, ignoredPaths: Set<string> = new Set()): Promise<void> {
    const outputPrefix = outputDir ? `${outputDir}/` : '';
    for (const file of this.app.vault.getFiles()) {
      if (ignoredPaths.has(file.path) || file.path === this.getOutputPath() || file.path.startsWith(`${outputPrefix}assets/`)) {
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

  private async writeText(path: string, content: string): Promise<void> {
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing) {
      await this.app.vault.modify(existing as unknown as TFile, content);
    } else {
      await this.app.vault.create(path, content);
    }
  }

  async chooseOutputFolder(): Promise<void> {
    let remoteDialog: any;
    try {
      remoteDialog = (window as any).require?.('@electron/remote')?.dialog;
    } catch {
      remoteDialog = undefined;
    }

    if (remoteDialog) {
      const result = await remoteDialog.showOpenDialog({ properties: ['openDirectory'], title: 'Choose output folder' });
      if (!result.canceled && result.filePaths?.length) {
        const absolute = result.filePaths[0];
        const vaultRoot = (this.app.vault.adapter as any).basePath;
        if (typeof vaultRoot === 'string' && absolute.startsWith(vaultRoot)) {
          this.settings.outputFolder = absolute.slice(vaultRoot.length).replace(/^[/\\]/, '');
        } else {
          this.settings.outputFolder = absolute;
        }
        await this.saveSettings();
      }
    } else {
      const entered = window.prompt('Output folder', this.settings.outputFolder);
      if (entered !== null) {
        this.settings.outputFolder = entered;
        await this.saveSettings();
      }
    }
  }
}

class ExportPathModal extends Modal {
  private plugin: VaultCompilerPlugin;
  private folderInput: any;
  private fileInput: any;

  constructor(app: App, plugin: VaultCompilerPlugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: 'Export compiled markdown' });

    new Setting(contentEl)
      .setName('Output folder')
      .setDesc(`Resolved output path: ${this.plugin.getOutputPath()}`)
      .addText(text => {
        this.folderInput = text;
        text.setValue(this.plugin.settings.outputFolder);
      })
      .addButton(button => button.setButtonText('Browse').onClick(() => void this.plugin.chooseOutputFolder()));

    new Setting(contentEl)
      .setName('Output filename')
      .addText(text => {
        this.fileInput = text;
        text.setValue(this.plugin.settings.outputFile);
      });

    new Setting(contentEl)
      .addButton(button => button.setButtonText('Compile').setCta().onClick(async () => {
        this.plugin.settings.outputFolder = this.folderInput.getValue();
        this.plugin.settings.outputFile = this.fileInput.getValue();
        await this.plugin.saveSettings();
        this.close();
        await this.plugin.compileVault();
      }))
      .addButton(button => button.setButtonText('Cancel').onClick(() => this.close()));
  }

  onClose() {
    this.contentEl.empty();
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
      .setName('Output folder')
      .setDesc(`Vault-relative folder for the compiled master file. Resolved output path: ${this.plugin.getOutputPath()}`)
      .addText(text =>
        text
          .setPlaceholder('')
          .setValue(this.plugin.settings.outputFolder)
          .onChange(async value => {
            this.plugin.settings.outputFolder = value;
            await this.plugin.saveSettings();
          })
      )
      .addButton(button => button.setButtonText('Browse').onClick(() => void this.plugin.chooseOutputFolder()));

    new Setting(containerEl)
      .setName('Output filename')
      .setDesc('Filename of the compiled master file.')
      .addText(text =>
        text
          .setPlaceholder('compiledtext.md')
          .setValue(this.plugin.settings.outputFile)
          .onChange(async value => {
            this.plugin.settings.outputFile = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName('Resolved output path').setDesc(this.plugin.getOutputPath());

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

    new Setting(containerEl)
      .setName('Normalise headings')
      .setDesc(
        'Automatically adjust heading levels when embedding files, so each file\u2019s headings ' +
        'nest correctly within the document hierarchy. Files with a numeric prefix (e.g. "1.3.2 ") ' +
        'are placed at the corresponding depth; unprefixed files inherit depth from their parent.'
      )
      .addToggle(toggle =>
        toggle
          .setValue(this.plugin.settings.normaliseHeadings)
          .onChange(async value => {
            this.plugin.settings.normaliseHeadings = value;
            await this.plugin.saveSettings();
          })
      );
  }
}
