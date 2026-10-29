---
id: dk-c72aed84
type: task
created: 2026-10-29
status: todo
since: 2026-10-29
area: tools
priority: P2
rank: zt
parent:
fixes: []
blocked_by: []
relates: []
---
# verify-release-jar.gradle: pass ReleaseJarGuard.verify one spec map instead of 10 positional args

Abstraction review of neoforge-tooling (2026-10-29): the positional signature keeps growing (metadataSpec was inserted before jarSpec).
