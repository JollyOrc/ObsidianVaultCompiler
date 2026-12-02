#!/usr/bin/env bash
#
# Stops a commit or release that would publish private words. This repository
# is public, so every tracked file, every release archive and every commit
# message since the last tag must be free of the words in the git-ignored
# development/scripts/private-words.sh (FORBIDDEN, a case-insensitive
# extended regex) and of real e-mail addresses. Only the GitHub account name,
# spelt exactly `JollyOrc`, is allowed to match. Read-only.
#
# Usage: development/scripts/check-private-words.sh   (from anywhere)
# Exit status: 0 clean, 1 something private found, 2 the word list is missing.

set -euo pipefail

readonly ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly PRIVATE_WORDS="${ROOT}/development/scripts/private-words.sh"
readonly GITHUB_ACCOUNT='JollyOrc'
# E-mail addresses that may appear: placeholders, and the author credit in
# the licence header of the bundled `yaml` library.
readonly MAIL_ALLOWED='@example\.com$|^eemeli@gmail\.com$'

#######################################
# Prints the lines of stdin that hold a forbidden word once the account name
# is removed.
# Globals:
#   FORBIDDEN, GITHUB_ACCOUNT
#######################################
forbidden_lines() {
  sed "s#${GITHUB_ACCOUNT}##g" | grep -aiE "${FORBIDDEN}"
}

main() {
  if [[ ! -f "${PRIVATE_WORDS}" ]]; then
    echo "check-private-words: ${PRIVATE_WORDS} is missing" >&2
    exit 2
  fi
  # shellcheck source=/dev/null
  source "${PRIVATE_WORDS}"
  cd "${ROOT}"
  local found=0 zip last_tag range

  if git grep -IiEn "${FORBIDDEN}" -- . | forbidden_lines; then
    echo "check-private-words: forbidden words in tracked files (above)" >&2
    found=1
  fi
  if git ls-files | forbidden_lines; then
    echo "check-private-words: forbidden words in file names (above)" >&2
    found=1
  fi
  while IFS= read -r zip; do
    if unzip -p "${zip}" | forbidden_lines > /dev/null; then
      echo "check-private-words: forbidden words in ${zip}" >&2
      found=1
    fi
  done < <(git ls-files 'releases/*.zip')
  if git grep -IhoE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' -- . \
      | grep -vE "${MAIL_ALLOWED}"; then
    echo "check-private-words: e-mail addresses in tracked files (above)" >&2
    found=1
  fi
  last_tag="$(git describe --tags --abbrev=0 2> /dev/null || true)"
  range="${last_tag:+${last_tag}..}HEAD"
  if git log --format='%an %ae %cn %ce%n%B' "${range}" | forbidden_lines; then
    echo "check-private-words: forbidden words in commits ${range} (above)" >&2
    found=1
  fi

  if ((found)); then
    exit 1
  fi
  echo "check-private-words: clean ($(git ls-files | wc -l | tr -d ' ') files, commits ${range})"
}

main "$@"
