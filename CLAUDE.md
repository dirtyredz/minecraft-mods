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
- Never commit `build/`, `run/` or jars.
