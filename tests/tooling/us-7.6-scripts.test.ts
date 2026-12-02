/**
 * US-7.6 AC-1, AC-2, AC-5, AC-7, AC-8, AC-9, AC-10 (G2, 2026-12-02): the
 * toolchain's scripts, configuration and documents, checked as text. What the
 * checks cannot see is a procedure recorded per ticket in the SCAR ledger:
 * AC-1 `git status` empty after a real build, AC-6 the main.js checksums,
 * AC-7 the test counts, AC-8 zero type errors, AC-9 main.js equal across the
 * reformat. Red until the ticket named in each describe (#141 to #146).
 */

import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const at = (path: string): URL => new URL(path, root);
const read = (path: string): string => {
  assert.ok(existsSync(at(path)), `${path} exists`);
  return readFileSync(at(path), 'utf8');
};
const pkg = (): {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
} => JSON.parse(read('plugin/package.json'));

/** Test files under tests/, recursively, excluding the fixture vault. */
const testFiles = (dir = 'tests/'): string[] =>
  readdirSync(at(dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'fixtures' ? [] : testFiles(`${path}/`);
    return /\.test\.(ts|mjs|js)$/.test(entry.name) ? [path] : [];
  });

describe('US-7.6 AC-1 (#141): build only builds', () => {
  it('the build script names no deploy and no release step', () => {
    const build = pkg().scripts.build;
    assert.ok(build, 'a build script exists');
    assert.doesNotMatch(build, /deploy/);
    assert.doesNotMatch(build, /release/);
  });

  it('the build script still runs the whole gate and the production bundle', () => {
    const build = pkg().scripts.build;
    for (const step of ['typecheck', 'lint', 'test', 'test:integration', 'esbuild.config.mjs production']) {
      assert.ok(build.includes(step), `build runs ${step}`);
    }
  });
});

describe('US-7.6 AC-2 (#141): deploy runs only when asked', () => {
  it('a deploy script runs deploy.mjs', () => {
    assert.equal(pkg().scripts.deploy, 'node deploy.mjs');
  });

  it('no other script calls deploy', () => {
    const others = Object.entries(pkg().scripts).filter(([name]) => name !== 'deploy');
    for (const [name, command] of others) {
      assert.doesNotMatch(command, /deploy/, `script ${name} does not deploy`);
    }
  });
});

describe('US-7.6 AC-5 (#143): pinned versions and one toolchain', () => {
  it('no dependency is a range or a tag', () => {
    const { dependencies, devDependencies } = pkg();
    for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
      assert.match(version, /^\d+\.\d+\.\d+$/, `${name} is pinned exactly (was ${version})`);
    }
  });

  // Skipped until #146 (prettier) (rule 3: marker and linked issue); that ticket removes the skip.
  it.skip('the shared tools have the siblings\' versions', () => {
    const { dependencies, devDependencies } = pkg();
    const all = { ...dependencies, ...devDependencies };
    const expected: Record<string, string> = {
      typescript: '5.9.3',
      esbuild: '0.28.2',
      eslint: '10.12.0',
      '@eslint/js': '10.0.1',
      'typescript-eslint': '8.71.2',
      obsidian: '1.14.4',
      prettier: '3.9.10',
      vitest: '5.0.5',
      yaml: '2.9.1',
    };
    for (const [name, version] of Object.entries(expected)) {
      assert.equal(all[name], version, name);
    }
  });

  it('the README states the real Node requirement', () => {
    const readme = read('README.md');
    assert.match(readme, /Node\.js 22\.13 or later/); // AC-5 amended at #143 (eslint 10)
    assert.doesNotMatch(readme, /Node\.js 18/);
  });
});

describe('US-7.6 AC-7 (#144): vitest runs the tests', () => {
  it('no test file imports node:test', () => {
    const offenders = testFiles().filter((path) => /from ['"]node:test['"]/.test(read(path)));
    assert.deepEqual(offenders, []);
  });

  it('the test scripts run vitest over the four folders', () => {
    const { scripts } = pkg();
    assert.match(scripts.test, /vitest run/);
    assert.match(scripts.test, /tests\/unit/);
    assert.match(scripts.test, /tests\/fuzz/);
    assert.match(scripts.test, /tests\/tooling/);
    assert.match(scripts['test:integration'], /vitest run/);
    assert.match(scripts['test:integration'], /tests\/integration/);
    assert.match(scripts['test:integration'], /tests\/sanity/);
  });

  it('the vitest config has the siblings\' 30 s time limit', () => {
    assert.match(read('plugin/vitest.config.ts'), /testTimeout:\s*30_000/);
  });

  it('txt-loader.mjs and the .txt loader are gone', () => {
    assert.ok(!existsSync(at('txt-loader.mjs')), 'txt-loader.mjs removed');
    assert.doesNotMatch(read('plugin/esbuild.config.mjs'), /\.txt/);
  });
});

describe('US-7.6 AC-8 (#145): strict types, tests included', () => {
  // Skipped until #145 (rule 3: marker and linked issue); that ticket removes the skip.
  it.skip('tsconfig.json is strict and includes the tests', () => {
    const tsconfig = JSON.parse(read('plugin/tsconfig.json'));
    assert.equal(tsconfig.compilerOptions.strict, true);
    assert.ok(
      (tsconfig.include as string[]).some((glob) => glob.startsWith('../tests')),
      'include names ../tests',
    );
  });
});

describe('US-7.6 AC-9 (#146): Prettier', () => {
  // Skipped until #146 (rule 3: marker and linked issue); that ticket removes the skip.
  it.skip('.prettierrc.json has the siblings\' settings', () => {
    assert.deepEqual(JSON.parse(read('.prettierrc.json')), {
      singleQuote: true,
      trailingComma: 'all',
      printWidth: 80,
      bracketSpacing: false,
    });
  });

  // Skipped until #146 (rule 3: marker and linked issue); that ticket removes the skip.
  it.skip('lint runs eslint and prettier --check', () => {
    const lint = pkg().scripts.lint;
    assert.match(lint, /eslint/);
    assert.match(lint, /prettier --check/);
  });
});

describe('US-7.6 AC-10 (#141, #144): the documents name the new commands', () => {
  const documents = [
    'CLAUDE.md',
    'README.md',
    'tests/README.md',
    'docs/technical/tests.md',
    'docs/technical/dependencies.md',
    ...readdirSync(at('tests/manual/')).map((name) => `tests/manual/${name}`),
  ];

  it('no document names the old test runner or its loader (#144)', () => {
    for (const path of documents) {
      assert.doesNotMatch(
        read(path),
        /node --test|node:test|--loader|txt-loader|strip-types/,
        path,
      );
    }
  });

  it('no document says that build deploys or releases (#141)', () => {
    for (const path of documents) {
      assert.doesNotMatch(
        read(path),
        /npm run build`?[^.\n]*\b(deploys|releases|writes `?releases)/,
        path,
      );
    }
  });
});
