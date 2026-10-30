# Gotchas

- **A full SHA can still be nonexistent.** Whenever action pins change, run both offline workflow
  validation and `node tools/check-ci-workflows.mjs --online --yaml <installed-yaml-module-file>`.
  The online guard needs authenticated `gh` read access and verifies repository commits (including
  actions in subdirectories). API/auth/network errors fail closed; offline syntax alone is not evidence.

- **build-host verifier deployment is paired.** Copy the canonical `.ci/scripts/verify-gametest.mjs`
  beside `run-suite.ps1` when deploying the runner; missing verifier fails GameTest jobs closed.
- **Release manifests travel with the exact artifact.** Keep `build/ci/release.json` beside the
  `release/` asset directory in upload/download wiring; it is metadata, not a fourth release asset.

- **Hosted CI starts cold.** Forge dependency and transformation caches can take most of the
  first 20-minute build window; only main writes the shared Gradle cache. A cold-run timeout
  needs diagnosis from the workflow log, not a local full build.
- **Draft assets are not public.** The generated packwiz URL becomes usable by the pack session
  only after the workflow verifies the uploaded bytes and publishes. Release lists can lag draft
  creation: publishing polls up to ten times, three seconds apart, for exactly one private draft.
  A rerun can reuse a tag only at the exact built commit, and resumes a draft only when its asset
  names and every downloaded SHA-256 match the local build. A matching tag without a release can
  receive a new draft. Public releases, duplicate matches and differing assets fail closed; tags
  never move and assets are never replaced. Shared archive settings disable timestamps and sort
  entries for byte-identical rebuilds through ForgeGradle reobfuscation. Older drafts built without
  these settings may still need owner-authorized recovery if their bytes differ.
- **CI rollout is explicit.** `sync-mod-files.ps1 -Mod <path>[,<path>...]` accepts standalone
  worktrees. The expanded check reports missing CI files on un-migrated mods; do not sync other
  repos merely to silence it during the Roundwood pilot.

- **Superflat selection can still produce Terralith noise terrain.** Its explicit overworld
  dimension wins over the selected preset at `WorldDimensions.bake`. Disabling structures alone
  does not disable terrain/features. Use the world-local override and separately generated
  Dev/Test saves described in [TEST-WORLDS](TEST-WORLDS.md). Keep the pack enabled last in the save;
  never reuse a pack-dependent Test save in Dev or rewrite an existing noise world's generator.

- **Never run `runClient` from an agent.** It opens a visible Minecraft window. GameTests
  (`./gradlew runGameTestServer`) are the headless check; the owner verifies client behaviour.
- **A mixin can apply and still fail JVM verification only on the client.** DRT 0.2.0 injected at
  JEI's RETURN while JEI had already reused its argument slots, so Mixin found every injection point
  but emitted a call with `MenuType` where `AbstractContainerMenu` was required. For client mixins,
  descriptor/source inspection is not a sufficient gate: apply the real Mixin transformer to the
  exact pinned dependency classes and run ASM bytecode verification headlessly. DRT's
  `ClientMixinVerificationTest` is the current pilot; template-level reuse is tracked by
  `dk-22fbb612`.
- **The first build is slow.** It downloads Minecraft, Forge and a Java 17 toolchain; expect minutes.
  A first ModDevGradle build (`createMinecraftArtifacts`) decompiles and recompiles 1.21.1: about 17 minutes.
- **Release jars are reobfuscated on Forge only** (`reobfJar`, wired via `jar.finalizedBy`). The `-dev` or
  unobfuscated Forge outputs must never be shipped. NeoForge 1.21.1 (ModDevGradle) runs on official names:
  its `jar` output is final and the build profile makes `verifyReleaseJar` depend on it instead.
- **1.21 data paths are singular.** `structure/`, `tags/item/`, `function/`, `tags/function/`; the 1.20.1
  plural directories are ignored silently. Profile-aware sync installs the 1.21.1 test datapack and
  removes only the profile's listed superseded files; never hand-copy the Forge datapack into a port.
- **NeoForge throws on unnegotiated payloads.** Sending a payload to a peer that did not negotiate it
  raises `UnsupportedOperationException`; optional payloads must check `hasChannel` before sending.
- **1.21 items have components, recipes have holders.** Item identity is `isSameItemSameComponents`,
  not an NBT tag; a recipe id comes from its `RecipeHolder`, not the recipe. Ports must carry both.
- **NeoForge GameTest worlds enable `mod_data`, not per-mod packs.** Ordinary mods' data is served by
  one combined pack; `mod:<id>` names are Forge-only.
- **Mixins into other mods' classes use `remap = false`**, so no refmap is generated for them. That
  is expected, not a build problem.
- **`fg.deobf` resolves the dependency's POM transitively**, even with `transitive = false`. A
  repository `content { includeGroup ... }` filter must also admit those transitive groups, or the
  whole deobf step fails with "Could not find ..._mapped_official_1.20.1". JEI 15.62 needs
  `net.mezzdev.config` from maven.blamejared.com.
- **Dependencies on other mods come from CurseMaven** (`curse.maven:<slug>-<projectId>:<fileId>`)
  when the mod is not on a real Maven; pin the exact file id, never a range.
- **"Gradle build daemon has been stopped: stop command received"** means something else on the
  machine ran `gradle --stop` and killed the forked single-use daemon mid-build. Nothing is wrong
  with the build; rerun it.
- **A first GameTest run takes several minutes** (Forge sets up the dev server). Two FIRST runs at
  once contend for the same Gradle caches while Forge sets up; let a mod's first run finish alone.
  Once a mod is set up, GameTest servers for different mods can run in parallel (about 4-5 GB RAM
  each; the dev box has 32 GB). Never run two in the same mod directory.
- **Generated resources are source; the datagen cache is not.** Mods with datagen (Roundwood) check
  in `src/generated/resources/` and package it. Its `.cache/` folder is ignored by the shared
  `.gitignore` and excluded from the jar in `build.gradle`; regenerate with `./gradlew runData`
  and commit the result with the code that produced it.
- **Worktree agents isolate the session's CURRENT repo.** A `developer-*` agent dispatched with
  worktree isolation while the session sits at the workspace root gets a worktree of the ROOT repo
  (no `mods/`); it then cannot touch `mods/<Mod>` and works in a throwaway clone that is deleted
  with the worktree. Before dispatching mod work, make the mod directory the session's working
  directory (2026-10-22: Roundwood Phase 2 survived only because build-host held its pushed ref).
- **Long suites run on build-host, not locally.** `tools/build-host-test.ps1` pushes a committed ref (uncommitted
  changes are not tested) to a bare repo on build-host over SSH and runs `G:\mods-ci\run-suite.ps1` there:
  one job at a time (queued), BelowNormal priority, Temurin 17 + Node 22, results in
  `G:\mods-ci\logs\<id>.result`. build-host also runs the owner's Plex server and the command-deck runner:
  never touch `E:\`, `G:\Work`, `G:\ci`, `C:\ProgramData\CommandDeckCI\`, the Plex task or the
  `cd-ci` account, and never change the machine PATH or Defender exclusions. The ssh login is an
  elevated admin token; remote PowerShell is 5.1, so send scripts with `-EncodedCommand`/`scp`, not
  inline quoting. Jobs started inside an SSH session die on disconnect unless launched through
  `Win32_Process.Create` (what `run-suite.ps1 -Detach` does). Layout and details:
  `tools/build-host/README.md` (mirrors `G:\mods-ci\README.md`).

- Private fork sync selects alexsmobs/alexscaves/iceandfire, NeoForge 1.21.1 and
  publishing=false. Run -Check against explicit worktree paths; root worktrees
  have no nested mods. Other mods still use their existing common/profile files.
