#!/usr/bin/env bash
#
# Builds github-publish/: the parts of this repository that people need to
# build and develop the plugin themselves, with personal names replaced. Run from anywhere; the folder is rebuilt from
# scratch each time, except its .git folder: github-publish/ is a clone of the
# public repository, so a rebuild followed by a commit there publishes it.

set -euo pipefail

readonly ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly OUT="${ROOT}/github-publish"
readonly TEMPLATES="${ROOT}/development/publish"

# The words that must not appear in the published copy (checked at the end)
# and their replacements (FORBIDDEN, REPLACE) live in a git-ignored file, so
# the list itself is never published.
readonly PRIVATE_WORDS="${ROOT}/development/scripts/private-words.sh"
if [[ ! -f "${PRIVATE_WORDS}" ]]; then
  echo "prepare-github-publish: ${PRIVATE_WORDS} is missing" >&2
  exit 1
fi
# shellcheck source=/dev/null
source "${PRIVATE_WORDS}"
# The GitHub account name, spelt exactly so, is public (repository address,
# manifest author) and the only allowed match of FORBIDDEN; the local user
# name in paths is lowercase and stays forbidden.
readonly GITHUB_ACCOUNT='JollyOrc'

#######################################
# Copies paths relative to ROOT into OUT, keeping their folders. Only files
# tracked by git are copied, so the public copy is the commit, never the
# working tree: ignored or untracked files (the fixture vault's .obsidian/ and
# Export/, build output) are never copied or scanned (SCAR-018, 2026-11-07).
# Arguments:
#   Paths to copy.
#######################################
copy() {
  local path
  for path in "$@"; do
    git -C "${ROOT}" ls-files -z --recurse-submodules -- "${path}" \
      | rsync -a --from0 --files-from=- \
          --exclude .DS_Store --exclude main.js --exclude data.json \
          "${ROOT}/" "${OUT}/"
  done
}

main() {
  mkdir -p "${OUT}"
  find "${OUT}" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
  mkdir -p "${OUT}/plugin" "${OUT}/releases"

  # Plugin source and build files.
  copy plugin/src plugin/package.json plugin/package-lock.json \
    plugin/tsconfig.json plugin/esbuild.config.mjs plugin/eslint.config.mjs \
    plugin/styles.css plugin/versions.json plugin/version-bump.mjs \
    plugin/release.mjs plugin/deploy.mjs plugin/manifest.json

  # Tests, documents and process files.
  copy tests txt-loader.mjs docs scars development CLAUDE.md AGENTS.md LICENSE \
    manual
  rm -rf "${OUT}/development/publish" "${OUT}/development/scripts"
  cp "${ROOT}"/releases/v*.md "${ROOT}/releases/RELEASES.md" \
    "${ROOT}"/releases/*.zip "${OUT}/releases/"

  # Public versions of the files that differ from this repository's.
  cp "${TEMPLATES}/README.md" "${OUT}/README.md"
  cp "${TEMPLATES}/gitignore" "${OUT}/.gitignore"
  mkdir -p "${OUT}/.github"
  cp -R "${TEMPLATES}/ISSUE_TEMPLATE" "${OUT}/.github/ISSUE_TEMPLATE"

  # Replace personal names in every text file (longest phrases first).
  find "${OUT}" -type f \( -name '*.md' -o -name '*.ts' -o -name '*.mjs' \
    -o -name '*.json' -o -name '*.css' -o -name '.gitignore' -o -name 'LICENSE' \) \
    -print0 | xargs -0 perl -pi -e "${REPLACE}"

  # Stop when anything personal is left.
  if (cd "${OUT}" && grep -rIEin --exclude-dir=.git "${FORBIDDEN}" .) \
      | sed "s#${GITHUB_ACCOUNT}##g" | grep -iE "${FORBIDDEN}"; then
    echo "prepare-github-publish: forbidden words left in the lines above" >&2
    exit 1
  fi
  # Release archives are binary, so their contents are checked one by one.
  local zip
  for zip in "${OUT}"/releases/*.zip; do
    if unzip -p "${zip}" | sed "s#${GITHUB_ACCOUNT}##g" \
        | grep -aiE "${FORBIDDEN}" > /dev/null; then
      echo "prepare-github-publish: forbidden words in ${zip}" >&2
      exit 1
    fi
  done
  if grep -rIEo --exclude-dir=.git '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' "${OUT}" \
      | grep -v '@example\.com$'; then
    echo "prepare-github-publish: e-mail addresses left (see above)" >&2
    exit 1
  fi
  echo "github-publish/ ready: $(find "${OUT}" -path "${OUT}/.git" -prune -o -type f -print | wc -l | tr -d ' ') files"
}

main "$@"
