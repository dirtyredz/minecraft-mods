# Decisions

Newest first.

## 2026-11-01 - Owned-mod consolidation: Tweaks, Client, Essentials

The Evil Eye pack replaces about 35 small gameplay, presentation and compatibility mods with three owned
mods, each its own standalone repo: **EvilEyeTweaks** (`evileye_tweaks`: server-authoritative gameplay,
inventory transactions, small compat adapters), **EvilEyeClient** (`evileye_client`: HUD, screens,
controls, appearance) and **EvilEyeEssentials** (`evileye_essentials`: commands, permissions, persistent
player/server state, kept apart so durable-data schemas never ride in an ordinary tweak release). Each
feature is its own package with its own mixin package/config; no central tick handler or "tweak
manager". Upstream jars are mostly All Rights Reserved: behaviour is reimplemented from observation,
never copied, and each mod records the exact upstream evidence in `docs/upstream-contracts.md`. Waves
ship independently; wave 1 (EvilEyeTweaks 0.2.0) replaces Fuel Goes Here and Double Doors, and with them
Collective. DankRecipeTransfer, FlatWorldFix, Roundwood and the content forks stay separate. The RedzCore
rule is unchanged: shared build tooling is not shared runtime code, so no RedzCore dependency until two
mods actually share code.

## 2026-11-01 - NeoForge 1.21.1 cutover: main is NeoForge, Forge frozen at forge-1.20.1

Owner-authorized for DankRecipeTransfer, FlatWorldFix and Roundwood: the Forge tip became the local
`forge-1.20.1` branch (old main: DankRecipeTransfer 233d9fd, FlatWorldFix f872a37, Roundwood 4a3bdfb) and
`main` fast-forwarded to `neoforge-1.21.1`. Forge is frozen and not releasable (a future Forge hotfix would first need a commit on `forge-1.20.1` that syncs the current `.ci` tooling (resolver + `build-profiles.json`, so it cannot take "latest") and sets
`releaseBranch: forge-1.20.1`); existing Forge releases and the Evil Eye
pack's last Forge builds are untouched. Profile selection stays per mod (`.ci/mod.json`), not by branch
name: the table default is still Forge so un-migrated mods build as before. The resolver change: a
non-default profile must still declare `releaseBranch` explicitly, and the profile releasing from `main` is that
repository's latest (`repositoryLatest` derives only from `releaseBranch === 'main'`; the per-profile flag is gone); NeoForge
mods now declare `releaseBranch: main`. Cache-write and release-branch checks follow unchanged
(`main` + the declared branch). Historical Forge `v<version>` tags are untouched. `neoforge-1.21.1` is kept as a local alias for now (still checked out by linked worktrees);
retire it, locally and on origin, at push time. Forks (AlexsCaves, AlexsMobs, IceAndFire, ArsInstrumentum)
stay on their own `neoforge-1.21.1` branches.

## 2026-10-29 - Loader/Minecraft build profiles for the NeoForge 1.21.1 programme

Each port lives on a long-lived `neoforge-1.21.1` branch of its standalone repo; `main` stays Forge
1.20.1 until an owner-authorized cutover (which first preserves the Forge tip as `forge-1.20.1`). The
shared template stays one byte-identical set: a profile table selects Java (17 vs 21), metadata
(`mods.toml` vs `neoforge.mods.toml`), the final archive (`reobfJar` vs ModDevGradle 2.0.148's `jar`),
GameTest world packs (`mod:forge,mod:<id>` vs NeoForge's combined `mod_data`), the test datapack and the
release identity. An absent profile is exactly the old Forge behaviour, so un-migrated mods build and
release identically until they are next synced. New lines use `<loader>-<minecraft>-v<version>` tags and
`<id>-<minecraft>-<loader>-<version>.jar`; historical `v<version>` tags are the Forge line. Ordering
and "latest" are scoped per line and NeoForge never moves the repository-wide latest. Writable Gradle
caches are limited to `main` and the profile's release branch (cache keys already differ by build
files). RedzCore stays out of the first port: build/CI helpers are root tooling, and runtime code
moves only once two ports use it. Rejected: a second template per loader (drift), and qualifying the
Forge line's names now (would break immutable existing tags and the pack's URLs).

`build-profile.mjs` is the single resolver and exposes a JSON `resolve` command. Gradle executes Node
(already a hosted-CI prerequisite), and PowerShell sync invokes the same command; neither duplicates
defaults, branch syntax, table validation, Minecraft checks or release-identity formulas.

Not yet done: build-host Java 21 selection, loader-isolated work directories and the shared pack-test lease
(`tools/build-host/`), and NeoForge offline world provisioning (`tools/test-world/*.ps1`); both are
separate work items.

## 2026-10-25 - Declarative negative jar checks for compile stubs

CorgiKubeJSCompat needs explicit dependency-package exclusions and absence of agent/mixin
activation. Extend the existing shared guard with forbiddenEntries (Ant paths), manifestExcludes
(case-insensitive text), and entryEquals (normalized exact text for plugin discovery). Keep
the existing main-package isolation as an independent defense. Synthetic jars exercise each
new rejection and invalid configuration in testReleaseJarVerifier; no publication policy changes.

## 2026-10-25 - CI rollout and current action majors

The canonical template now pins checkout 7.0.1, setup-java 6.1.0, upload-artifact 7.0.2,
download-artifact 8.0.2 and gradle/actions 6.4.0. Pins are checked against repository commits
with the workflow guard's explicit online mode before adoption. Offline tests mock that resolver,
including the nonexistent setup-java pin failure that syntax checks missed.

Upstream major-release review: [checkout v7](https://github.com/actions/checkout/releases/tag/v7.0.0)
restricts fork checkout on pull_request_target/workflow_run (neither is used here);
[setup-java v6](https://github.com/actions/setup-java/releases/tag/v6.0.0) retains our Temurin/version
inputs (the renamed jdk-file input is unused). [Upload v7](https://github.com/actions/upload-artifact/releases/tag/v7.0.0)
adds opt-in direct single-file upload; keep the default archive mode for our multi-file handoff.
[Download v8](https://github.com/actions/download-artifact/releases/tag/v8.0.0) keeps artifact-ids
and extraction, and fails digest mismatches by default. Keep merge-multiple for the existing
build/ci layout. [Gradle v6](https://github.com/gradle/actions/releases/tag/v6.0.0) removes old
configuration-cache support (unused here); caching is now separately licensed under Gradle's
terms. Main-only cache writes remain configured. Hosted Ubuntu runners supply the current runtime.

HerbalWitch, DankRecipeTransfer and FlatWorldFix adopt the standalone template; Roundwood's
next sync belongs to its release session. HerbalWitch retains its art and qualification wiring;
FlatWorldFix's dedicated-server proofs are not Forge GameTests and remain manual qualification.
No release publication policy changes or version bumps are part of this rollout.

## 2026-10-25 - Node release policy and one Gradle-resolved manifest

Gradle resolves mod identity, display name, version, tag, pack side, jar filename and prerelease
flag once into `build/ci/release.json`, after the final jar passes verification. The exact build
artifact carries this manifest alongside `release/`; publishing never reparses properties or
mod metadata. Node scripts under the synced `.ci/scripts/` own asset generation, reuse refusal,
stable-version ordering, draft readback and publish. Root `node:test` fixtures exercise these
policies with a fake GitHub command port; they never write to GitHub.

Node uses only built-ins, matches existing root tooling and build-host's installed Node 22, and avoids
maintaining Python and PowerShell policy variants. CI and build-host use the same positive-completion,
zero-required-failures GameTest verifier; optional failures are informational. Deploy that script
beside the build-host runner when updating it. Hosted Java/Gradle setup is a local composite; checkout
must remain pinned in each job to bootstrap the local action. CI and release share one verify
entry point. Other-mod rollout remains explicit; HerbalWitch is untouched in this change.

## 2026-10-25 - Lean hosted CI following Command Deck's release model

Pushes test, build, verify the final jar and check datagen drift; they publish nothing.
Releases are deliberate: the agent dispatches `release.yml` on main after green CI and owner
authorization. Read-only verify and nonzero successful GameTests (where configured) gate a
separate build; the publisher consumes its exact artifact ID, refuses reused releases/tags,
creates the tag at the built commit, uploads a draft, reads every asset back and compares
SHA-256 before publishing. Versioned notes are required. Versions starting with `0.` or
containing `-` are prereleases; stable latest never moves backward. The owner does not
publish by hand; the pack session consumes the published `.pw.toml` asset.

Jobs run on GitHub-hosted Ubuntu with Java 17. build-host remains for manual qualification.
Roundwood is the pilot; other mods are not migrated. No candidate selection or provenance
bundles. A re-dispatch resumes only a draft whose tag points at the exact built SHA and whose
asset names and SHA-256s all match the rebuilt assets (archives are reproducible for this);
partial uploads, public releases and duplicate matches still need deliberate recovery.
Publication never replaces bytes or moves an existing tag.

## 2026-10-24 - World-local dimension override and separate Flat Test templates

Flat testing uses `tools/test-world/datapack/` inside new validated profile-specific saves.
Terralith's explicit dimension wins over flat presets, so the dimension itself must be overridden.
Separate Dev/Test generation preserves registry compatibility; no pack-wide worldgen changes.
The canonical assets belong in root tooling, not release jars or RedzCore. GameTest integration
must explicitly copy them into independent mod repos. See [TEST-WORLDS](TEST-WORLDS.md).

## 2026-10-20 - ForgeGradle 6.0.54 + Gradle 8.13 + official mappings, Java 17 toolchain via foojay

Matches the Forge 1.20.1 MDK. Gradle 8.13 was already cached locally. The Java 17 toolchain is
auto-provisioned by the foojay resolver so a fresh clone needs no manual JDK setup.

## 2026-10-20 - RedzCore stays near-empty

A shared base mod exists so a second mod has a home for shared code, but nothing used by only one
mod goes in it. DankRecipeTransfer does not depend on it: a pack would otherwise have to install an
empty mod. Rejected: pre-emptively extracting networking/util code before a second consumer exists.

## 2026-10-20 - Shared Gradle files are copied, not referenced

The wrapper, `.gitattributes` and `.gitignore` live canonically in `tools/mod-template/` and are
copied byte-identical into each mod by `tools/sync-mod-files.ps1` (`-Check` fails on drift).
Rejected: a root `apply from:` convention script, because a standalone clone would not build.
`build.gradle` stays per mod because dependencies differ.

## 2026-10-20 - Workspace: root repo + one standalone git repo per mod

Each mod releases independently and must build when cloned alone. Rejected: one Gradle
multi-project, which couples releases and breaks standalone clones.

## Private fork verification distribution (2026-10-30)

Use standalone byte-identical copies of the template verification modules, with
per-mod JSON and rule modules. The three forks are verification-only sync targets;
do not install common release workflows into them. Preserve static and runtime
inventory strategies because generated IceAndFire IDs require live registries.
