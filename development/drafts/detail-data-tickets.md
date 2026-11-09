# Tickets — Detail data from note properties (epic #118)

**Status (2026-11-09):** G0 to G3 done on the branch `118-detail-data`; code in progress. Resume here if a run is cut off.

| Gate | Done | Commit |
|---|---|---|
| G0 step-0 SCAR review | yes | `e451720` (`detail-data-scar-review.md`) |
| `scars/` pointer to shared `95f35b0` | yes | `6e8f51b` |
| G1 stories: US-9.5 (Epic 9) | yes | see `git log` |
| G2 tests (107 integration + 17 unit, written before the code) | yes | `fcc197f` |
| G3 tickets | yes: #120, #121, #122 | listed on #118 |

Order of work: #120 (block, setting, placement), #121 (links), #122 (fixture chapter, M22, test build `0.23.0-m22.1`). Each is committed after the full gate (typecheck, lint, unit, integration) is green, with a mutation check.

Next action: see the last line of this file.

Done: #120, #121 and #122 committed (see `git log`; suite 382 unit + 934 integration green; manifest version `0.23.0-m22.1` committed as for M21). Next: build, back up the fixture vault's state with checksums, check `pgrep -x Obsidian` and `obsidian.json`, install `0.23.0-m22.1` and Obsidian2Typst 0.14.0 into `tests/fixtures/basic-vault/.obsidian/plugins/`, then record sha256 and stop for the user's check (no publish, release or push).
