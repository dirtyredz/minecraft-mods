# CLAUDE.md - working in the minecraft-mods workspace

How to work in this repo. Orientation lives in the doc set: [README.md](README.md) (mod index),
[STRUCTURE.md](STRUCTURE.md) (where things live), [docs/DECISIONS.md](docs/DECISIONS.md),
[docs/GOTCHAS.md](docs/GOTCHAS.md).

## This is a multi-repo workspace

The **root** is its own git repo (docs, shared tooling, mod index). Each `mods/<Name>/` is a
**separate standalone git repo**. The one you are working on is the **innermost repo** of the files
being edited:

- Editing root docs or `tools/` -> the root repo is active.
- "Work on <Mod>" -> `mods/<Mod>` is the active repo; honor its gate and baseline.

Scope every sweep with `git ls-files --cached --others --exclude-standard`; it respects `.gitignore`
and never lists a nested repo's internals.

## Conventions

- **Commit identity:** `dirtyredz <7119499+dirtyredz@users.noreply.github.com>`.
- **Build:** in the mod directory, `./gradlew test build`; add `./gradlew runGameTestServer` for mods
  that have GameTests.
- **Long suites run on build-host:** `tools/build-host-test.ps1 -Mod <Mod> -Ref <ref> -Tasks test,runGameTestServer [-Wait]`
  (one job at a time, queued). Local runs keep only the fast gate.
- **Headless only:** never launch a visible Minecraft client (`runClient`) from an agent. The owner
  verifies client behaviour in game.
- **Mod layout:** Java under `src/main/java/io/github/dirtyredz/<shortname>/` in responsibility
  packages. GameTests live in a separate `src/gameTest/` source set that never reaches the release
  jar. Pure unit tests live in `src/test/`.
- **Shared files** (Gradle wrapper, `.gitattributes`, `.gitignore`) are kept byte-identical across
  mods by `tools/sync-mod-files.ps1`; edit the canonical copy in `tools/mod-template/`, then sync.
- **RedzCore rule:** only code used by two or more mods moves into RedzCore, and a mod depends on it
  only once it actually uses it.
- **Versioning:** `mod_version` in the mod's `gradle.properties` only.
- **CI releases:** pushes run hosted checks only. After green main CI, the agent dispatches
  `release.yml`: verify, GameTests, build, draft, SHA-256 readback, publish. Commit versioned notes;
  the pack consumes `.pw.toml`. Ordinary release dispatch needs no owner ask (global rules); never publish by hand.
- Never commit `build/`, `run/` or jars.
- **Job artifacts** (dispatch prompts, plans, previews, logs, owner screenshots) go in
  `~/.local-state/minecraft-mods/artifacts/jobs/<YYYY-MM-DD-task>/` (never in this repo or `projects/`).
  Older jobs remain under `~/projects/artifacts/minecraft-mods/jobs/` and `artifacts/evil-eye-pack/jobs/`; do not add new ones there.

## Owner preferences (workspace-wide)

Mod development happens here; this file and each mod's CLAUDE.md/docs are where lessons and
preferences are recorded, not the Evil Eye pack repo (which only consumes jars).

- **Logs are the agent's job.** Never ask the owner to check or send logs. After a reported in-game
  issue, read the trial instance's logs (`<instance>/.minecraft/logs/latest.log`, crash reports)
  before guessing or dispatching.
- **Instances belong to the Evil Eye pack session.** It manages the MultiMC instances (the
  `Evil Eye Trial *` ones included) and what goes in them; this workspace never installs into,
  points the owner at, or tests on those. Mod testing happens on a dedicated mod-test instance
  holding only a copy of the Evil Eye pack plus the mod build under test (owner ruling 2026-10-22).
  This session owns its test instances (e.g. `MultiMC/instances/Roundwood Test`): make one by
  copying the latest Evil Eye instance read-only (skip saves, backups, logs, old mod folders) and
  clear its packwiz `PreLaunchCommand` so it never syncs; never write into an Evil Eye instance.
  Each mod-test instance uses that mod's own logo as its MultiMC icon (put the PNG in
  `MultiMC/icons/`, set `iconKey` in the instance's `instance.cfg` while MultiMC is closed), not the
  Evil Eye icon (owner ruling 2026-10-24).
  Each mod also has a lean `<Mod> Dev` instance (same Forge, only the mod + JEI) for fast
  iteration; the full-pack `<Mod> Test` is the pre-release compatibility check. Install every new
  build into both (owner ruling 2026-10-24). In MultiMC each mod gets its own group named after
  the mod, holding its Dev and Test instances (`instances/instgroups.json`; edit only while
  MultiMC is closed, it rewrites the file). Evil Eye instances are not ours to group.
- **The owner verifies in game; agents verify headless.** Hand over with a short list of what to
  look at, and read their feedback screenshots carefully: each one is a concrete defect.
- **No sneak-click mechanics for placement.** Prefer Hammer-style targeting: an overlay on the aimed
  face shows where the block will land, and the preview always matches the result (shared,
  unit-tested math for overlay and placement).
- **Consistent detail.** Every state of a block gets the same level of detail as its showcase
  state (e.g. every herb growth stage is cube-built 3D like the mature plant, not a flat sprite).
  Not every piece wants 3D: the owner prefers dried/hung herb bundles as flat 2D sprites. Ask
  rather than converting a flat look to cubes.
- **The owner edits one-off models by hand.** Single designed pieces (furniture, kettle, pot) are
  headed for Blockbench sources so the owner can make subtle adjustments; don't bury their shape
  in generator code. Each such piece owns its own textures (no shared house materials), so
  painting one piece never changes another (owner ruling 2026-10-21).
- **One material palette per set.** A furniture set shares one wood (Herbal Witch: the armchair's
  dark wood); don't mix in light or orange woods.
- **Fixes come with a guard.** A visual regression (z-fighting, lost blockstate, texture bleed) gets
  a cheap automated check so it cannot return.
- **Time is never a factor** in recommendations; pick the better result, not the faster one.
- **Proportionate verification** (owner ruling 2026-10-24, after a ~100-line compat mod spent
  hours booting the full pack): a small mod gets its build, unit tests and a jar check, plus at
  most ONE full-pack boot (~9 min each). Never plan repeated full-pack boots, timing samples or
  multi-scenario runtime proofs; the pack and the owner's play are the integration test. Cut an
  over-sized verification plan from another session rather than passing it through.
- Sole dev, no pull requests: merge straight to `main`. Claude owns the push (reviews go through Skippy/the owner per the global rules); no per-push owner ask.
