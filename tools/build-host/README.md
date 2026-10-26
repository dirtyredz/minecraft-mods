# build-host mods CI (G:\mods-ci)

Remote home for the long Forge test suites of the minecraft-mods workspace. build-host (localhost,
`ssh build-host`, user maintainer, Windows 10, PowerShell 5.1, i7-4820K 4c/8t, 32 GB) also runs the owner's Plex
server and command-deck's GitHub runner, so: ONE Gradle suite at a time, at BelowNormal priority.
Client: `tools/build-host-test.ps1` in the minecraft-mods root repo.

## Installed

| What | Where | Notes |
|---|---|---|
| Temurin JDK 17 (portable zip) | `C:\Tools\temurin-17` | 17.0.20.1+1, `OpenJDK17U-jdk_x64_windows_hotspot_17.0.20.1_1.zip`, SHA-256 `e53a79c3c3d86865bd7e787903884331068e71321714ffd44f145785affc7cb0` (matches Adoptium's API and its `.sha256.txt`; verified before extraction). Zip kept in `downloads\jdk\jdk17.zip`. |
| Node 22.20.0 | `C:\ProgramData\CommandDeckCI\tools\node-22.20.0` | NOT ours. Read-only, only put on the per-command PATH (HerbalWitch art tools). |
| Git 2.28 | `C:\Program Files\Git` | pre-existing |
| Gradle | wrapper per repo | downloaded into `gradle-home` |

The machine PATH and Defender exclusions are untouched. `JAVA_HOME`, `PATH`, `GRADLE_USER_HOME`
are set per command inside `run-suite.ps1` (Java 8 javapath comes first on the machine PATH).

## Layout (`G:\mods-ci`, Defender-excluded)

- `repos\<Mod>.git` - bare repos (Roundwood, HerbalWitch) receiving pushes over SSH. The client
  pushes `refs/ci/<ref>`.
- `work\<Mod>` - the checkout a job builds in (ignored `build\`/`run\` are kept between runs for
  speed; tracked files are reset with `checkout --force` + `clean -fd`). The default GameTest world
  `run\gametest\world` is deleted at the start of every job, so it is always regenerated from the
  checkout's `server.properties` (a retained world keeps its old generator and structures setting).
- `logs\<id>.log | .state | .result` - id is `<Mod>-<ref>-<yyyyMMdd-HHmmss>-<3 hex>`. `.state` is
  queued/running/done; `.result` first line PASS or FAIL, then exit, duration_s (run time, queue
  excluded), junit test counts, the gametest summary line if found.
- `gradle-home` - `GRADLE_USER_HOME` (Forge/MC caches; shared by both mods).
- `queue\`, `lock\` - job queue tickets and the single-job lock. `downloads\` - installer leftovers.
- `run-suite.ps1` - the runner.
- `verify-gametest.mjs` - deploy from root
  `tools/mod-template/.ci/scripts/verify-gametest.mjs` beside the runner when updating it.
  There is one canonical source; do not maintain a runner-specific copy in this repo.
  Node 22 reads completion counts and required failures. Requested `runGameTestServer` tasks
  fail with exit 126 if their log is missing, incomplete, zero-test or has required failures.
  The runner-owned verifier also covers older/unmigrated mod refs. Missing verifier fails closed.
  Updating this mirror does not deploy to build-host; deploy both files together in an authorized session.

## How a job runs

`run-suite.ps1 -Repo R -Ref X -Tasks "t1 t2" -Detach` creates the job id, relaunches itself through
`Win32_Process.Create` (so it outlives the SSH session) and returns `JOB=<id>`. The detached copy:
sets itself BelowNormal (children inherit), takes a FIFO ticket and waits until it is first and it can
create the `lock\` dir (stale tickets/locks of dead PIDs are dropped; waiting never fails), fetches
`refs/ci/*` into `work\R` and checks the ref out, runs `gradlew.bat --console=plain <tasks>` with
a 180 min timeout (process tree killed on timeout, exit 124), always runs `gradlew --stop`, then
writes `.result` and releases the lock.

Poll with `tools/build-host-test.ps1 -Status <id>` or read the files directly.

## Protected - never touch

`E:\`, `G:\Work`, the "Plex Media Server (boot)" scheduled task, `C:\ProgramData\CommandDeckCI\`,
`G:\ci`, the `cd-ci` account. Do not change the machine PATH or add Defender exclusions. The ssh
login is an elevated admin token: act carefully.
