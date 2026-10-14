import fs from 'node:fs';
import path from 'node:path';
import { InMemoryVaultCompiler } from '../plugin/src/compiler.ts';

const root = path.resolve('Example Vault');
const files = {};
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else {
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (entry.name.toLowerCase().endsWith('.md')) {
        files[rel] = fs.readFileSync(full, 'utf8');
      } else {
        files[rel] = '';
      }
    }
  }
}
walk(root);

const compiler = new InMemoryVaultCompiler(files, { enableTextMapper: true, assetFolder: 'assets' });
const result = compiler.compile('index2compile.md');
const outPath = path.resolve('/tmp/vault-compiled.md');
fs.writeFileSync(outPath, result.content, 'utf8');

console.log('filesProcessed:', result.stats.filesProcessed);
console.log('assetsCopied:', result.stats.assetsCopied);
console.log('assetsDeduplicated:', result.stats.assetsDeduplicated);
console.log('missingReferences:', result.stats.missingReferences);
console.log('warnings:', result.warnings.length);
console.log('outputBytes:', Buffer.byteLength(result.content, 'utf8'));
console.log('FIRST WARNINGS:', result.warnings.slice(0, 12));
console.log('outputFile:', outPath);
