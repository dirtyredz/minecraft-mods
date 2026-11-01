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
  mod-template/
    {.github/{workflows,actions/setup-mod-build},.ci/,gradle}
    tools/verify/
  build-host/
  test-world/{datapack,datapacks/1.21.1,test}
  ci-test/
  check-ci-workflows.mjs
docs/
```

- `tools/` — cross-mod tooling and the canonical shared mod files (`tools/mod-template/`)
- `docs/` — workspace decisions and gotchas

- `tools/mod-template/` - canonical standalone CI workflows, composite action, Node scripts and Gradle helpers.
- `tools/mod-template/tools/verify/` - standalone verification engines and shared tests synced only to the three private NeoForge forks.
- `tools/build-host/` - remote runner and deployment instructions; uses the canonical GameTest verifier.
- `tools/test-world/` - canonical datapacks (`datapack/` for Forge 1.20.1, `datapacks/1.21.1/` with singular `function/` paths for NeoForge) plus offline Forge world generation, validation and tests.
- `tools/ci-test/` - root-only release policy and GameTest fixtures (never synced).

Each `mods/<Name>/` is its own repo and declares its own Layout.

## Components (root repo)

`tools/mod-template/.github/workflows/` owns the shared push/release jobs;
`tools/mod-template/gradle/release-manifest.gradle` owns manifest assembly and provenance;
`tools/mod-template/gradle/verify-release-jar.gradle` owns reproducible archive settings, archive
validation and its synthetic contamination tests. Optional `.ci/mod.json` `jar` checks declare `requiredEntries` (entry names),
`manifestContains` (literal manifest substrings), and `entryContains` (`{entry, contains}` pairs).
`forbiddenEntries` uses case-sensitive Ant path patterns; `manifestExcludes` rejects case-insensitive
manifest substrings. `entryEquals` maps entry names to exact text (CRLF normalized and edge whitespace
trimmed), for singleton discovery files. Content substring checks also normalize CRLF.
Lists may be omitted; supplied values must be non-empty strings. These checks run in the same
guard as archive isolation. `gametests: true` also requires a `runGameTestServer` task.
`.ci/mod.json` and release notes stay per mod. The sync list also maps the profile's test datapack
into each standalone repo's `tools/test-world/datapack/`; no parent workspace is needed in CI.

**Build profiles.** `tools/mod-template/.ci/build-profiles.json` defines `forge-1.20.1` (the default
when `.ci/mod.json` has no `profile`) and `neoforge-1.21.1`: Java version, Gradle plugin, loader
metadata path (and other loaders' metadata to refuse), final archive task (`reobfJar` only on Forge),
GameTest world packs, test datapack, superseded datapack files and release identity.
`.ci/scripts/build-profile.mjs` is the sole resolver for that JSON: CI imports it directly, while
`gradle/build-profile.gradle` and `sync-mod-files.ps1` consume its `resolve` command's JSON. The
resolver rejects a profile whose Minecraft version or loader property disagrees with the build;
Gradle additionally checks the selected loader plugin and Java toolchain. A non-default profile must
declare its own `releaseBranch`; the
setup action's `release: 'true'` input and `release.mjs` refuse any other branch. Legacy Forge keeps
`v<version>` and `<id>-<mc>-<version>.jar`; NeoForge uses `neoforge-1.21.1-v<version>` and
`<id>-1.21.1-neoforge-<version>.jar`, ordered only within its own line; the profile releasing from `main` is the repository's latest, other lines never are.
Port worktrees for standalone mod branches live under `~/projects/.worktrees/<repo>/<branch>`.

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
| **Sync tooling** | Distribute canonical files byte-identical; select the profile's datapack; retire superseded datapack paths; detect drift | `tools/sync-mod-files.ps1` | add a path to the common list, or a profile field |
| **Build profiles** | Resolve loader/Minecraft/Java selection, release branch and tag/jar identity once for every consumer | `tools/mod-template/.ci/build-profiles.json`, `.ci/scripts/build-profile.mjs`; thin Gradle and PowerShell readers | add profile data to JSON and resolver policy/tests to JavaScript |
| **build-host test client** | Run long Gradle suites on the remote machine build-host, queued, one at a time | `tools/build-host-test.ps1`, runner + README mirror in `tools/build-host/` | add a mod: create its bare repo on build-host, extend the `-Mod` ValidateSet |
| **Mod CI templates** | Hosted gates, build profiles, resolved release manifest and tested publication policy | `tools/mod-template/{.github,.ci,.ci/scripts,gradle}`, `tools/ci-test/`, `tools/check-ci-workflows.mjs` | edit canonical files and tests, sync the pilot |
| **Test-world tooling** | Canonical Forge 1.20.1 and NeoForge 1.21.1 flat datapacks plus offline save generation/validation | `tools/test-world/datapack/`, `tools/test-world/datapacks/1.21.1/`, `tools/mod-template/gradle/{test-world,gametest-world}.gradle` | share staging and jar exclusions through the world definition |
| **Repo meta** | How to work here and the multi-repo boundary | `CLAUDE.md`, `.gitignore`, `.gitattributes` | edit when conventions change |

_Living doc - refresh with /project-docs when it drifts._
