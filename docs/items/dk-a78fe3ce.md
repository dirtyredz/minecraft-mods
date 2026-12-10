---
id: dk-a78fe3ce
type: feature
created: 2026-10-24
status: dropped
since: 2026-12-10
area:
priority: P1
rank: n
parent:
fixes: []
blocked_by: []
relates: []
---
# FlatWorldFix: selected world type wins over datapack overworld overrides (Terralith)

Owner request 2026-10-24. Terralith ships data/minecraft/dimension/overworld.json; WorldDimensions.bake prefers datapack dimensions over the selected preset, so Superflat (and other non-default world types) silently become Terralith noise terrain, in the client and on dedicated servers. Evidence: ~/projects/artifacts/minecraft-mods/jobs/2026-10-24-flat-world/flat-world-findings.md. Fix: a tiny Forge 1.20.1 mod (mods/FlatWorldFix) that keeps the selected overworld when the player/server chose a non-default world type, leaving default worlds to Terralith. Release jar goes to the Evil Eye pack via the pack session.
