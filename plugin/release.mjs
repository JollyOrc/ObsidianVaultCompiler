/**
 * release.mjs — Post-build release packager
 *
 * 0. Refuses when releases/<plugin-id>-v<version>.zip exists (exit 1, nothing
 *    written: a released version is never rebuilt), then runs `npm run build`
 *    (the whole gate and the production bundle; it stops on any failure),
 *    then checks the licences of the bundled packages (from main.meta.json)
 *    and runs development/scripts/check-private-words.sh; any finding stops
 *    the release before anything is written (exit 1).
 *
 * 1. Creates releases/<plugin-id>-v<version>.zip containing main.js,
 *    manifest.json, styles.css — everything needed to install the plugin
 *    into any Obsidian vault's .obsidian/plugins/<id>/ directory.
 *
 * 2. Keeps hand-written releases/v<version>.md notes (adding the download link
 *    if missing); writes a stub only when no notes exist for this version.
 *
 * 3. Rewrites releases/RELEASES.md listing the last 5 versions with links
 *    to their release notes and zip files.
 *
 * Usage: `npm run release` (only when asked; `npm run build` never calls it).
 * The zip writer is in release-lib.mjs; the same files give the same bytes.
 */

import { execSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildZip, releaseRefusal } from './release-lib.mjs';
import { bundledPackages, checkLicences, licenceReport, packageDirs } from './licences.mjs';

const __dirname   = dirname(fileURLToPath(import.meta.url));
const root        = resolve(__dirname, '..');
const pluginDir   = __dirname;
const releasesDir = join(root, 'releases');

// ─── helpers ──────────────────────────────────────────────────────────────────

function readJson(p) { return JSON.parse(readFileSync(p, 'utf8')); }

function sortVersions(vs) {
  return [...vs].sort((a, b) => {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pb[i] - pa[i]; }
    return 0;
  });
}

// ─── main ─────────────────────────────────────────────────────────────────────

const manifest     = readJson(join(pluginDir, 'manifest.json'));
const { id, name: pluginName, version } = manifest;
const today        = new Date().toISOString().slice(0, 10);
const zipName      = `${id}-v${version}.zip`;
const notesName    = `v${version}.md`;
const zipPath      = join(releasesDir, zipName);
const notesPath    = join(releasesDir, notesName);

// 0. Refuse a released version; then the whole gate and the bundle ----------
const refusal = releaseRefusal(`releases/${zipName}`, existsSync(zipPath));
if (refusal) {
  console.error(refusal);
  process.exit(1);
}
execSync('npm run build', { cwd: pluginDir, stdio: 'inherit' });

// 0b. The licences of what the bundle really holds (US-7.6 AC-4, SCAR-036) ---
const metafile = readJson(join(pluginDir, 'main.meta.json'));
const dirs = packageDirs(metafile);
const readPackage = (name) => {
  const path = join(pluginDir, dirs.get(name), 'package.json');
  return existsSync(path) ? readJson(path) : null;
};
const licenceProblems = checkLicences(licenceReport(bundledPackages(metafile), readPackage));
if (licenceProblems.length > 0) {
  for (const line of licenceProblems) console.error(`release: ${line}`);
  process.exit(1);
}

// 0c. Nothing private in what is published (SCAR-035) ------------------------
const privateWords = spawnSync('bash', [join(root, 'development/scripts/check-private-words.sh')], { stdio: 'inherit' });
if (privateWords.status !== 0) {
  console.error('release: check-private-words.sh did not pass; nothing written');
  process.exit(1);
}

mkdirSync(releasesDir, { recursive: true });

// 1. Build zip ----------------------------------------------------------------
const entries = ['main.js', 'manifest.json', 'styles.css']
  .filter(f => existsSync(join(pluginDir, f)))
  .map(f => ({ name: f, data: readFileSync(join(pluginDir, f)) }));

writeFileSync(zipPath, buildZip(entries));
console.log(`  📦 releases/${zipName}`);

// 2. Write release notes ------------------------------------------------------
// If releases/v<version>.md already exists, leave it alone (hand-written notes
// take precedence). Only write an auto-generated stub when the file is absent.
if (!existsSync(notesPath)) {
  const stub = `# v${version} Release Notes

**Released:** ${today}
**[⬇ Download ${zipName}](${zipName})**

---

*(Add release notes here.)*
`;
  writeFileSync(notesPath, stub);
  console.log(`  📝 releases/${notesName} (stub — edit before publishing)`);
} else {
  // Ensure the zip download link is present in the existing notes
  let notes = readFileSync(notesPath, 'utf8');
  const linkLine = `**[⬇ Download ${zipName}](${zipName})**`;
  if (!notes.includes(zipName)) {
    // Insert the download link after the first heading line
    notes = notes.replace(/^(# .+)$/m, `$1\n\n${linkLine}`);
    writeFileSync(notesPath, notes);
    console.log(`  📝 releases/${notesName} (download link added)`);
  } else {
    console.log(`  📝 releases/${notesName} (unchanged)`);
  }
}

// 3. Rewrite RELEASES.md -------------------------------------------------------
const allVersions = sortVersions(
  Object.keys(readJson(join(pluginDir, 'versions.json')))
).slice(0, 5);

const rows = allVersions.map(v => {
  const zn   = `${id}-v${v}.zip`;
  const nn   = `v${v}.md`;
  const hasZ = existsSync(join(releasesDir, zn));
  const hasN = existsSync(join(releasesDir, nn));
  const zip  = hasZ ? `[⬇ zip](${zn})` : '*(no zip)*';
  const notes = hasN ? `[release notes](${nn})` : '*(no notes)*';
  return `| v${v} | ${notes} | ${zip} |`;
});

const releasesMd = `# Releases

Last 5 releases of **${pluginName}**.

| Version | Release Notes | Download |
|---------|---------------|----------|
${rows.join('\n')}

## Installation

1. Download the zip for the version you want.
2. Extract it into your vault's \`.obsidian/plugins/${id}/\` directory.
3. In Obsidian, open **Settings → Community Plugins** and enable **${pluginName}**.
`;

writeFileSync(join(releasesDir, 'RELEASES.md'), releasesMd);
console.log(`  📋 releases/RELEASES.md updated`);
