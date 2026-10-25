# Flat Test worlds

Use a **Flat Test** save for placement and behavior checks. Choosing Superflat in the full pack
is unreliable: Terralith supplies `data/minecraft/dimension/overworld.json`, and
`WorldDimensions.bake` prefers that resource over the selected preset. Turning off structures
does not prevent noise terrain, lakes or features.

## Generate and install

Close MultiMC and the target game, then run from the workspace root (Windows, Node 22, cached
Java 17):

```powershell
tools/test-world/New-TestWorld.ps1 -Mod Roundwood -Profile Both
tools/test-world/New-TestWorld.ps1 -Mod HerbalWitch -Profile Both
```

`-Profile Dev` or `Test` selects one profile. The only destinations are the `saves/` folders of
`Roundwood Dev`, `Roundwood Test`, `Herbal Witch Dev` and `Herbal Witch Test` under
`~/MultiMC/instances/`. A running MultiMC or matching game causes a skip. Existing
saves, including `New World`, are preserved. Reset by running again: a new `Flat Test YYYY-MM-DD`
save is created, adding a numeric suffix on collision.

Each profile gets separate dedicated-server generation and reopen using copies of its `mods`,
`config`, `defaultconfigs` and `kubejs`. Dev is the matching mod plus JEI. Test is the instance's
full pack, less the explicit client exclusions in `tools/test-world/client-only.json` and its
job receipt. Instance mods/configs never change. A crash fails the job; it never silently removes
arbitrary mods. Registry/worldgen data is preserved: a Test save must never be copied into Dev.

A discovery run identifies builtin/runtime packs. Its scratch world is retained separately;
the actual template is then created from scratch with the complete enabled list and the override
last. The driver verifies saved priority and generator before any reload or baseline commands.

The Forge installer is used as an archive of metadata and tools. Hash-checked libraries, vanilla
server bundle and mappings are read from MultiMC/Gradle caches. Only offline processors run;
the downloader and `DOWNLOAD_MOJMAPS` never run. Missing inputs fail with names/hashes. Minecraft
1.20.1 / Forge 47.4.10 are fixed. Servers run one at a time, headless at BelowNormal priority.
Active Java builds/games are checked before launch (one-minute recheck, 45-minute limit).
Persistent Gradle/Kotlin daemons are excluded from that process gate; active build wrappers,
workers, servers and games still block it.
Each server startup has a separate 45-minute limit; fatal Forge errors fail immediately.
Save/stop acknowledgements allow 15 minutes and console commands allow five minutes under
host contention. Timeouts fail the job and stop its server; they never authorize installation.
The server's tick watchdog is disabled only in scratch server properties: full-pack first-tick
initialization exceeded three minutes on this host. The driver's deadlines still bound the run.

Servers, templates, logs, exclusion lists, hashes and receipts live in ignored
`.test-world-artifacts/` job directories inside the active worktree, keeping generation writes
inside the dispatched worktree. Keep receipts with the handoff; they are not release assets.
Changing mods, configs, KubeJS, Forge or the canonical pack requires regeneration. The command
regenerates every time and rejects profile drift before installation.

## Fixture and acceptance

The canonical `tools/test-world/datapack/` overrides the **overworld dimension**. It stays in
`datapacks/mod-test-world/`, enabled last in `level.dat`; both are checked after installation.
Do not repair an old noise save by editing only its generator: old chunks/entities remain.

Seed 0, plains: bedrock at -64, dirt at -63/-62, grass at -61. Spawn/walking surface is `(0,-60,0)`.
Features, lakes and structures are separately disabled. Creative/cheats are enabled, difficulty
is normal, time is noon, weather clear. The load function disables ordinary mob, patrol, trader,
insomnia and raid spawning, and time/weather cycles. Random ticks stay at 3 for plant tests;
there is no repeating entity kill. Nether/End retain normal generators.

Reserved 16x16-chunk areas start at chunk `(64,64)` and `(256,256)`, each with 65,536 columns.
The second is generated after a clean stop and reopen. Each stage runs at least 1,200 game ticks.
The scanner decodes block-state indices, checks every cell in stored sections and requires every
reserved chunk: four layers, plains, air above, zero unexpected blocks/fluids, valid structure
starts, block entities or ambient entities. All fully generated overworld chunks are also checked,
along with datapack bytes, generator/settings and rules. Typed NBT sanitization removes personal
Player, playerdata, stats and advancements before packaging.

The owner opens each save and checks creative at y=-60, empty flat ground, no villages/trees/
water/mobs, noon/clear weather and mod block placement. A headless no-player baseline cannot
qualify player-proximity spawning or client-only events. Agents read logs after feedback.
Keep a separate ordinary-world compatibility test: this fixture suppresses worldgen/spawning.

## Fast gate and follow-up integration

```powershell
node --test tools/test-world/test/*.test.mjs
tools/test-world/test/powershell.test.ps1
node tools/test-world/validate.mjs scan '<installed save path>' 2
```

Scan every installed save; installation also compares every copied file hash. Root has no build,
lint or typecheck command. Parse PowerShell with
`System.Management.Automation.Language.Parser.ParseFile`; no mod build is needed here.

Roundwood uses the synced `gradle/gametest-world.gradle` helper and byte-identical standalone
pack. `gradle/test-world.gradle` defines pack name, paths and forbidden release-resource rules
for both staging and the final-jar guard. The helper derives `mod:<id>` from `mod_id`, enables
the pack last and preserves existing save data. `testGameTestWorld` checks alternate mod identity,
pack bytes and existing-save preservation without Forge startup. The ServerStartedEvent spawning
guard remains in place. The template is a drop-in for HerbalWitch's one-argument `gameTestWorld`
calls after syncing the helper, its definition and datapack; HerbalWitch rollout is deferred.
No runtime relative imports into another repo; preserve
restart/save-upgrade fixtures. Roundwood's existing `packModsDir` door profile is not a full-pack
worldgen test; this tool does not change that Gradle profile's meaning.

NBT/Anvil primitives are source copies of Herbal Witch's
`tools/qualification/save-upgrade/{nbt,anvil}.mjs`. Review and sync changes explicitly; there is
no runtime dependency on that checkout.

`tools/test-world/recipe.json` records the fixed recipe and canonical datapack SHA-256 hashes;
the unit gate checks these hashes. Per-job receipts add actual profile, exclusion and save hashes.

The [2026-10-24 qualification record](../tools/test-world/qualification-2026-10-24.json) lists only
completed installations, their actual scans, baseline ticks and receipt/world hashes. A profile
not listed there has not yet passed installation qualification. This is headless evidence;
player-present acceptance remains the owner's check.
