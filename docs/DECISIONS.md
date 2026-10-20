# Decisions

Newest first.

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
