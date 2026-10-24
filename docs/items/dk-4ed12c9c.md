---
id: dk-4ed12c9c
type: bug
created: 2026-10-24
status: wip
since: 2026-10-24
area:
priority: P1
rank: t
parent:
fixes: []
blocked_by: []
relates: []
---
# Provide validated flat test saves despite Terralith dimension override

Implement the canonical world-local overworld datapack and offline profile-specific generator/installer described in docs/TEST-WORLDS.md.

Acceptance: generate and reopen independent Roundwood Dev/Test and Herbal Witch Dev/Test templates with Forge 47.4.10; scan both untouched 16x16-chunk areas; install unique Flat Test saves into only the four owned instances after process checks. Preserve all existing saves, record hashes and client-only exclusions, and keep GameTest Gradle helpers unchanged.
