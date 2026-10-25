# STRUCTURE - minecraft-mods workspace

<!-- Last full review: never -->

Where things live in the **root repo** and how the workspace is shaped. Pairs with
[README.md](README.md) (quick-start, mod index) and the [docs/](docs/) set.

## Overview

Two layers of git:

- **Root repo** (this one): the mod index README, workspace docs and shared tooling. It has no build.
- **Nested mod repos** under `mods/<Name>/`: each its own standalone git repo with its own release
  process. Git tooling here never descends into them (`mods/` is ignored).

## Layout

- `tools/` — cross-mod tooling and the canonical shared mod files (`tools/mod-template/`)
- `docs/` — workspace decisions and gotchas

Each `mods/<Name>/` is its own repo and declares its own Layout.

## Components (root repo)

`tools/mod-template/.github/workflows/` owns the shared push/release jobs;
`tools/mod-template/gradle/verify-release-jar.gradle` owns archive validation and its synthetic
contamination tests. `.ci/mod.json` and release notes stay per mod. The sync list also maps
`tools/test-world/datapack/` into standalone repos; no parent workspace is needed in CI.

The root fast gate is `node tools/test-sync-mod-files.mjs` (PowerShell fixtures for explicit
targets and drift), `tools/sync-mod-files.ps1 -Check -Mod <pilot-path>`, and `git diff --check`.
Workflow YAML and embedded Bash/Python also need syntax validation when edited; the final-jar
guard tests run as part of `verifyReleaseJar` on build-host.

`tools/test-world/` owns canonical flat-world datapack assets, offline Forge provisioning,
profile-specific generation, NBT/region validation and installation. Usage and verification:
[TEST-WORLDS](docs/TEST-WORLDS.md). Generated jobs live in ignored `.test-world-artifacts/`.

| Component | Responsibility | Key files | Seam (where change lands) |
|---|---|---|---|
| **Mod index README** | Human quick-start and the table of mods | `README.md` | add a row when a mod is created |
| **Workspace docs** | Decisions and traps that span mods | `docs/DECISIONS.md`, `docs/GOTCHAS.md` | add an ADR or gotcha |
| **Shared mod files** | Canonical Gradle wrapper and git config copied into every mod | `tools/mod-template/` | edit here, then run the sync |
| **Sync tooling** | Distribute canonical files byte-identical; detect drift | `tools/sync-mod-files.ps1` | add a path to the canonical list |
| **build-host test client** | Run long Gradle suites on the remote machine build-host, queued, one at a time | `tools/build-host-test.ps1`, runner + README mirror in `tools/build-host/` | add a mod: create its bare repo on build-host, extend the `-Mod` ValidateSet |
| **Repo meta** | How to work here and the multi-repo boundary | `CLAUDE.md`, `.gitignore`, `.gitattributes` | edit when conventions change |

_Living doc - refresh with /project-docs when it drifts._
