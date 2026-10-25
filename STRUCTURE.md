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

```text
tools/
  mod-template/{.github/{workflows,actions/setup-mod-build},.ci/scripts,gradle}
  build-host/
  test-world/{datapack,test}
  ci-test/
  check-ci-workflows.mjs
docs/
```

- `tools/` — cross-mod tooling and the canonical shared mod files (`tools/mod-template/`)
- `docs/` — workspace decisions and gotchas

- `tools/mod-template/` - canonical standalone CI workflows, composite action, Node scripts and Gradle helpers.
- `tools/build-host/` - remote runner and deployment instructions; uses the canonical GameTest verifier.
- `tools/test-world/` - canonical datapack plus offline world generation, validation and tests.
- `tools/ci-test/` - root-only release policy and GameTest fixtures (never synced).

Each `mods/<Name>/` is its own repo and declares its own Layout.

## Components (root repo)

`tools/mod-template/.github/workflows/` owns the shared push/release jobs;
`tools/mod-template/gradle/verify-release-jar.gradle` owns reproducible archive settings, archive validation and its synthetic
contamination tests. Optional `.ci/mod.json` `jar` checks declare `requiredEntries` (entry names),
`manifestContains` (literal manifest substrings), and `entryContains` (`{entry, contains}` pairs).
`forbiddenEntries` uses case-sensitive Ant path patterns; `manifestExcludes` rejects case-insensitive
manifest substrings. `entryEquals` maps entry names to exact text (CRLF normalized and edge whitespace
trimmed), for singleton discovery files. Content substring checks also normalize CRLF.
Lists may be omitted; supplied values must be non-empty strings. These checks run in the same
guard as archive isolation. `gametests: true` also requires a `runGameTestServer` task.
`.ci/mod.json` and release notes stay per mod. The sync list also maps
`tools/test-world/datapack/` into standalone repos; no parent workspace is needed in CI.

The root fast gate is `node --test tools/ci-test/*.test.mjs`,
`node tools/test-sync-mod-files.mjs`, `tools/sync-mod-files.ps1 -Check -Mod <pilot-path>`,
and `git diff --check`. Workflow validation is
`node tools/check-ci-workflows.mjs --yaml <installed-yaml-module-file>` (the existing Node `yaml`
module entry file, no download; omit `--yaml` if locally resolvable). Run it again with `--online`
whenever action pins change: read-only `gh api` checks every distinct repository/commit and fails
closed on missing pins or API errors. `--help` explains arguments; workflow directories are not
accepted. Parse changed PowerShell with `System.Management.Automation.Language.Parser.ParseFile`.
Roundwood's local fast gate is `./gradlew --offline test build verifyReleaseJar`; this includes
synthetic jar contamination and world-staging tests. Long GameTests remain on build-host.

`gradle/test-world.gradle` is the shared staging/forbidden-resource definition.
`verifyReleaseJar` emits `build/ci/release.json` beside the staged jar directory; the release
artifact carries both, and publishing uses only that manifest. `.ci/scripts/release.mjs`
owns assets and publication policy; `verify.mjs` is the shared hosted verify entry point.
Checkout remains a pinned bootstrap step because a local composite cannot run before checkout.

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
| **Mod CI templates** | Hosted gates, resolved release manifest and tested publication policy | `tools/mod-template/{.github,.ci/scripts,gradle}`, `tools/ci-test/`, `tools/check-ci-workflows.mjs` | edit canonical files and tests, sync the pilot |
| **Test-world tooling** | Canonical flat datapack and offline save generation/validation | `tools/test-world/`, `tools/mod-template/gradle/{test-world,gametest-world}.gradle` | share staging and jar exclusions through the world definition |
| **Repo meta** | How to work here and the multi-repo boundary | `CLAUDE.md`, `.gitignore`, `.gitattributes` | edit when conventions change |

_Living doc - refresh with /project-docs when it drifts._
