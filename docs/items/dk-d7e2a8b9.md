---
id: dk-d7e2a8b9
type: task
created: 2026-10-25
status: todo
since: 2026-10-25
area: structure
priority: P2
rank: y
parent:
fixes: []
blocked_by: []
relates: [dk-e29b5278]
---
# One neutral world recipe consumed by test-world orchestrator, server driver and validator

CI sign-off 2026-10-25 (Sol, non-blocking P1). tools/test-world/run-server.mjs:7 imports the validator only for 'areas', while the world recipe is also recorded in recipe.json and partly hard-coded elsewhere. Make one neutral JSON/module the consumed recipe for New-TestWorld.ps1, run-server.mjs, validate.mjs and tests; qualification records stay output data.
