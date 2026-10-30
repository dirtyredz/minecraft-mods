# Architecture

## Private fork verification

The canonical `tools/mod-template/tools/verify/` modules are copied byte-identically
into AlexsMobs, AlexsCaves and IceAndFire NeoForge 1.21.1 forks. Sync selects their
mod IDs, profile and publishing=false metadata. These forks receive only these
verification files; other Forge and NeoForge mods keep the existing common/profile
sync contract. No verification tool imports the parent workspace.

Per-mod `.ci/verify.json` selects static jar/javap or runtime registry inventory,
registry classes, allowance files and report labels, allowance policy and server
settings. Mod adapters load those files; mods with no allowances omit the list.
Mod rules and packaging gates live in `tools/mod-verify/`. Shared exact-registry
comparison, alias and allowance resolution and JSON reports live in the template.
Server process completion waits for close so final log errors cannot escape classification.
