---
id: dk-f5d5af17
type: feature
created: 2026-10-24
status: dropped
since: 2026-12-10
area:
priority: P2
rank: n
parent:
fixes: []
blocked_by: []
relates: []
---
# CorgiKubeJSCompat: stop the KubeJS/CorgiLib registry race at startup


Requested by the owner on 2026-10-24 from the evil-eye-pack session. That pack's tracking item is evil-eye-pack `dk-e9c3d82d`.

**Problem.** About 1 boot in 10, the Evil Eye pack fails to load KubeJS 2001.6.5-build.26 with a `ConcurrentModificationException` at `ScriptManager.load` (`ScriptManager.java:192`). There KubeJS iterates a live view of the root registry's key set (`BuiltInRegistries.REGISTRY`) while Forge constructs mods in parallel. At the same time CorgiLib 4.0.3.5's constructor path (`CorgiLibForge.<init>` → `CorgiLib.init` → `CorgiLibRegistry.<clinit>` → `ForgePlatform.createSimpleBuiltin`) unfreezes the root and adds 3 registries. Forge dependency ordering, KubeJS config and startup scripts can't fix it.

**Fix (from the stage-3 spec).** A tiny mod `mods/CorgiKubeJSCompat/`:
- A `KubeJSPlugin` (listed in `kubejs.plugins.txt`, both sides) that overrides `registerTypeWrappers(ScriptType, TypeWrappers)`. KubeJS calls that at `ScriptManager.java:185`, before the loop at line 192.
- In the hook, read and require non-null `CorgiLibRegistry.CONDITION`. That forces or waits for the class's static initializer, which does all 3 root writes, through JVM class-init synchronisation.
- Do NOT call `CorgiLib.init()` / `CorgiLibRegistry.init()`. Keep the plugin constructor inert and don't swallow init failures. A key-set copy is not a fix, because the copy still races.
- `mods.toml`: mandatory dependencies on KubeJS and CorgiLib on both sides, pinned to the inspected versions.

**Verification.** Use deterministic latched tests rather than 1-in-10 luck:
- an unpatched control that must throw the CME
- writer-first and reader-first fixed orders
- a trace of every root mutation, requiring zero writes during KubeJS enumeration and exactly 3 CorgiLib keys
- then paired unpatched startups, with a target of ≤1 s median overhead against default parallel loading

**Delivery.** Release a jar with a stable download URL. The pack then adds `mods/corgi-kubejs-compat.pw.toml` (`side = "both"`, URL + SHA-256). The fallback in the pack is `config/fml.toml maxThreads = 1` (measured +4.6 s per server launch).

**Evidence.** Full spec: `~/projects/artifacts/evil-eye-pack/jobs/2026-10-24-kubejs-cme/stage3-spec.md`. Bytecode and timing evidence are in the same folder (`static-findings.md`, `bytecode/`, `timing-summary.json`).
