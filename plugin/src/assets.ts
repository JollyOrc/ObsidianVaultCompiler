import { App, TFile } from 'obsidian';

export class ObsidianAssetManager {
  private sourceToAsset = new Map<string, string>();

  constructor(private app: App) {}

  async ensureFolder(path: string): Promise<void> {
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

  getDestination(sourcePath: string, outputDir: string, usedNames: Set<string>): string {
    if (this.sourceToAsset.has(sourcePath)) {
      return this.sourceToAsset.get(sourcePath)!;
    }

    const source = this.app.vault.getAbstractFileByPath(sourcePath);
    const base = source instanceof TFile ? source.name : sourcePath.split('/').pop() || sourcePath;
    let unique = base;
    if (usedNames.has(unique)) {
      const dotIndex = base.lastIndexOf('.');
      const stem = dotIndex > 0 ? base.slice(0, dotIndex) : base;
      const ext = dotIndex > 0 ? base.slice(dotIndex) : '';
      let i = 1;
      while (usedNames.has(`${stem}_${i}${ext}`)) {
        i += 1;
      }
      unique = `${stem}_${i}${ext}`;
    }
    usedNames.add(unique);
    const relative = `assets/${unique}`;
    const destination = outputDir ? `${outputDir}/${relative}` : relative;
    this.sourceToAsset.set(sourcePath, destination);
    return destination;
  }

  async copy(sourcePath: string, destinationPath: string): Promise<void> {
    const existing = this.app.vault.getAbstractFileByPath(destinationPath);
    if (existing) { return; }
    const source = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!(source instanceof TFile)) return;
    await this.ensureFolder(destinationPath.split('/').slice(0, -1).join('/'));
    const data = await this.app.vault.readBinary(source);
    await this.app.vault.createBinary(destinationPath, data);
  }

  getSourceToAsset(): ReadonlyMap<string, string> {
    return this.sourceToAsset;
  }
}
