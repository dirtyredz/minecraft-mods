---
id: dk-0c6cdc92
type: task
created: 2026-10-29
status: todo
since: 2026-10-29
area: DankRecipeTransfer
priority: P2
rank: zzt
parent:
fixes: []
blocked_by: []
relates: []
---
# DRT neoforge: derive archivesName from the profile's releaseIdentity

Abstraction review 2026-10-29: build.gradle builds the jar name by hand, so it only matches releaseIdentity because verifyReleaseJar checks it.
