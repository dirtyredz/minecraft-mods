# Minecraft mods (dirtyredz)

Workspace for generic Minecraft mods by dirtyredz. Ported mods are NeoForge 1.21.1 on `main` with Forge 1.20.1 frozen on `forge-1.20.1`; unported mods are still Forge 1.20.1. The mods are not tied to any one
modpack; the Evil Eye pack consumes them, and other packs can too. The root repo holds docs, shared
tooling and the mod index; each mod is its own standalone repo under `mods/`.

## Mod index

| Mod | Mod id | Loader | Purpose | Status |
|---|---|---|---|---|
| `DankRecipeTransfer` | `dank_recipe_transfer` | NeoForge 1.21.1 (21.1.265) on `main`; Forge 1.20.1 frozen on `forge-1.20.1` | JEI/EMI "+" recipe transfer into vanilla crafting grids that also pulls from carried Dank Storage | NeoForge 0.2.1, released (`neoforge-1.21.1-v0.2.1`); Forge 0.1.0 frozen (GitHub `v0.1.0`, pinned by the Evil Eye pack) |
| `Roundwood` | `roundwood` | NeoForge 1.21.1 (21.1.265) on `main`; Forge 1.20.1 frozen on `forge-1.20.1` | One round 2x2 hobbit door (full-height boards, animated swing, block camouflage for the corners), one round pane window and one round 2x2 trim, restyled in the world with any planks, any of the 16 dyes, or (trims) radial brick; 0.4.0 worlds and items migrate | NeoForge 0.17.0, released (`neoforge-1.21.1-v0.17.0`) |
| `FlatWorldFix` | `flatworldfix` | NeoForge 1.21.1 on `main`; Forge 1.20.1 frozen on `forge-1.20.1` | Keeps explicitly selected world types (flat, single biome, amplified, presets) when a datapack such as Terralith overrides the overworld | NeoForge 1.0.0, released (`neoforge-1.21.1-v1.0.0`) |
| `HerbalWitch` | `herbalwitch` | Forge 1.20.1 (47.4.10) | Woodland herbal witchcraft with a coordinated cottage furniture catalogue; Milestone 1 is a five-piece furniture art spike in 18 finishes | 0.1.0-dev.1, private development (unreleased; no GitHub repo) |
| `EvilEyeTweaks` | `evileye_tweaks` | NeoForge 1.21.1 (21.1.265) on `main` | Evil Eye pack gameplay tweaks: forced-fuel furnace routing, paired doors/gates/trapdoors (replaces Fuel Goes Here, Double Doors, Collective) | 0.2.0, local pack pin (unreleased; private GitHub repo) |
| `RedzCore` | `redzcore` | Forge 1.20.1 | Shared base mod, deliberately near-empty; only code used by two or more mods lands here | 0.1.0, unreleased |

## Layout

Two layers of git:

- **Root repo** (this one): README, docs, `tools/`. It ignores `mods/`.
- **`mods/<Name>/`**: one standalone git repo per mod, with its own release process. Each builds when
  cloned alone.

## Building a mod

```
cd mods/<Name>
./gradlew test build          # bash
.\gradlew.bat test build      # PowerShell
```

The release jar is `build/libs/<mod_id>-1.20.1-<version>.jar`, reobfuscated. The Java 17 toolchain is
auto-provisioned by the foojay resolver; the first build downloads Minecraft, Forge and the JDK.

## Shared tooling

- `tools/mod-template/` holds the canonical shared files (Gradle wrapper, `.gitattributes`, `.gitignore`).
- `tools/sync-mod-files.ps1` copies them byte-identical into every mod; `-Check` fails on drift.

## Conventions

- Commit identity: `dirtyredz <7119499+dirtyredz@users.noreply.github.com>`.
- The version lives only in each mod's `gradle.properties` as `mod_version`.
- Never commit `build/`, `run/` or jars.
