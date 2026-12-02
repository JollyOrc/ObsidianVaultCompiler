// US-7.6 AC-4 (SCAR-036, #142): the licences of what the bundle really holds,
// read from esbuild's metafile (`main.meta.json`) and from each package's own
// package.json, checked against the allowed list. Pure functions; release.mjs
// reads the files and stops the release on any problem.
//
// Copied 2026-12-02 from the sibling plugin Game Card Creator,
// `build/licences.mjs` (US-008 AC-8), SCAR-001. Changed here: the allowed
// list is this plugin's (owner's decision 2026-12-02); the sibling's font
// licence (OFL-1.1) and its command-line-tool exception are not copied.

/** The licences a bundled package may have (owner, 2026-12-02). */
export const ALLOWED_LICENCES = [
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
];

/**
 * US-7.6 | AC-4: The package folder of every package the metafile's inputs
 * come from: name -> folder (the innermost `node_modules` of a nested
 * package; scoped names are whole, `@scope/name`).
 */
export function packageDirs(metafile) {
  const dirs = new Map();
  for (const input of Object.keys(metafile.inputs ?? {})) {
    const at = input.lastIndexOf('node_modules/');
    if (at < 0) continue;
    const rest = input.slice(at + 'node_modules/'.length).split('/');
    const parts = rest[0].startsWith('@') ? rest.slice(0, 2) : rest.slice(0, 1);
    if (parts.length === 0 || parts.some((p) => p === '')) continue;
    const name = parts.join('/');
    dirs.set(name, input.slice(0, at) + 'node_modules/' + name);
  }
  return dirs;
}

/**
 * US-7.6 | AC-4: The names of the packages the bundle holds, each once,
 * sorted. Read from the metafile, not from package.json.
 */
export function bundledPackages(metafile) {
  return [...packageDirs(metafile).keys()].sort();
}

/**
 * US-7.6 | AC-4: Version and licence of each package, from its own
 * package.json (`read(name)` gives `{version, license}` or null). A missing
 * package or a licence that is not an SPDX string becomes empty.
 */
export function licenceReport(names, read) {
  return names.map((name) => {
    const found = read(name);
    const license = found?.license;
    return {
      name,
      version: found?.version ?? '',
      licence: typeof license === 'string' ? license : '',
    };
  });
}

/** Whether an SPDX expression is allowed: OR needs one allowed, AND needs all. */
function allowed(expression) {
  const text = expression.trim().replace(/^\(|\)$/g, '');
  return text
    .split(/\s+OR\s+/)
    .some((alt) =>
      alt
        .split(/\s+AND\s+/)
        .every((id) => ALLOWED_LICENCES.includes(id.trim())),
    );
}

/**
 * US-7.6 | AC-4: The problems of a licence report, one line each, in the
 * report's order: a package with no licence, or with a licence not on the
 * allowed list. Passing packages give no line.
 */
export function checkLicences(report) {
  const problems = [];
  for (const {name, version, licence} of report) {
    const who = `${name}${version === '' ? '' : ` ${version}`}`;
    if (licence === '') {
      problems.push(`${who} has no licence`);
    } else if (!allowed(licence)) {
      problems.push(
        `${who} has the licence ${licence}, not on the allowed list`,
      );
    }
  }
  return problems;
}
