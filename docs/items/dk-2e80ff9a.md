---
id: dk-2e80ff9a
type: idea
created: 2026-10-29
status: todo
since: 2026-10-29
area: tools
priority: P2
rank: zw
parent:
fixes: []
blocked_by: []
relates: []
---
# test-world datapacks: shared content plus per-profile overlay instead of full copies per loader

Abstraction review of neoforge-tooling (2026-10-29): overworld.json is duplicated between datapack/ and datapacks/1.21.1/; only the function paths and pack.mcmeta differ. The supersededDatapackFiles list and the REMOVE/STALE logic in sync-mod-files.ps1 exist only because the layouts are copied.
