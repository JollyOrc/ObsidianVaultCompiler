#!/usr/bin/env bash
#
# Builds github-publish/: the parts of this repository that people need to
# build and develop the plugin themselves, without the example vault and with
# personal names replaced. Run from anywhere; the folder is rebuilt from
# scratch each time.

set -euo pipefail

readonly ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly OUT="${ROOT}/github-publish"
readonly TEMPLATES="${ROOT}/development/publish"

# Words that must not appear in the published copy (checked at the end).
readonly FORBIDDEN='user|user|employer|Book|Vault|Example Vault|Artist|Artist'
# The public repository's own address names the GitHub account; it is the only
# allowed match of FORBIDDEN (issue links in the documents).
readonly REPO_URL='github.com/JollyOrc/ObsidianVaultCompiler'

#######################################
# Copies paths relative to ROOT into OUT, keeping their folders.
# Arguments:
#   Paths to copy.
#######################################
copy() {
  local path
  for path in "$@"; do
    mkdir -p "${OUT}/$(dirname "${path}")"
    rsync -a --exclude node_modules --exclude .DS_Store --exclude main.js \
      --exclude data.json "${ROOT}/${path}" "${OUT}/$(dirname "${path}")/"
  done
}

main() {
  rm -rf "${OUT}"
  mkdir -p "${OUT}/plugin" "${OUT}/releases"

  # Plugin source and build files; manifest.json is a symlink into the
  # example vault, so its target is copied.
  copy plugin/src plugin/package.json plugin/package-lock.json \
    plugin/tsconfig.json plugin/esbuild.config.mjs plugin/eslint.config.mjs \
    plugin/styles.css plugin/versions.json plugin/version-bump.mjs \
    plugin/release.mjs
  cp -L "${ROOT}/plugin/manifest.json" "${OUT}/plugin/manifest.json"

  # Tests, documents and process files.
  copy tests txt-loader.mjs docs scars development CLAUDE.md AGENTS.md LICENSE
  rm -rf "${OUT}/development/publish" "${OUT}/development/scripts"
  cp "${ROOT}"/releases/v*.md "${OUT}/releases/"

  # Public versions of the files that only work on the author's machine.
  cp "${TEMPLATES}/README.md" "${OUT}/README.md"
  cp "${TEMPLATES}/gitignore" "${OUT}/.gitignore"
  mkdir -p "${OUT}/.github"
  cp -R "${TEMPLATES}/ISSUE_TEMPLATE" "${OUT}/.github/ISSUE_TEMPLATE"
  cp "${TEMPLATES}/deploy.mjs" "${OUT}/plugin/deploy.mjs"
  cp "${TEMPLATES}/manual-compile.mjs" "${OUT}/tests/manual-compile.mjs"
  node -e '
    const fs = require("fs");
    const p = process.argv[1];
    const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
    pkg.scripts.deploy = "node deploy.mjs";
    fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
  ' "${OUT}/plugin/package.json"

  # Replace personal names in every text file (longest phrases first).
  find "${OUT}" -type f \( -name '*.md' -o -name '*.ts' -o -name '*.mjs' \
    -o -name '*.json' -o -name '*.css' -o -name '.gitignore' -o -name 'LICENSE' \) \
    -print0 | xargs -0 perl -pi -e '
      s/Example Vault/Example Vault/g;
      s/My Book/My Book/g;
      s/Example Vault/Example Vault/g;
      s/user/user/g;
      s/Artist/Artist/g;
      s/Vault/Vault/g;
      s/Book/Book/g;
    '

  # Stop when anything personal is left.
  if (cd "${OUT}" && grep -rIEin "${FORBIDDEN}" .) | sed "s#${REPO_URL}##g" \
      | grep -iE "${FORBIDDEN}"; then
    echo "prepare-github-publish: forbidden words left in the lines above" >&2
    exit 1
  fi
  if grep -rIEo '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' "${OUT}" \
      | grep -v '@example\.com$'; then
    echo "prepare-github-publish: e-mail addresses left (see above)" >&2
    exit 1
  fi
  echo "github-publish/ ready: $(find "${OUT}" -type f | wc -l | tr -d ' ') files"
}

main "$@"
