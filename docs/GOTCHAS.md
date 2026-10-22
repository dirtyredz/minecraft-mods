# Gotchas

- **Never run `runClient` from an agent.** It opens a visible Minecraft window. GameTests
  (`./gradlew runGameTestServer`) are the headless check; the owner verifies client behaviour.
- **The first build is slow.** It downloads Minecraft, Forge and a Java 17 toolchain; expect minutes.
- **Release jars are reobfuscated** (`reobfJar`, wired via `jar.finalizedBy`). The `-dev` or
  unobfuscated outputs must never be shipped.
- **Mixins into other mods' classes use `remap = false`**, so no refmap is generated for them. That
  is expected, not a build problem.
- **`fg.deobf` resolves the dependency's POM transitively**, even with `transitive = false`. A
  repository `content { includeGroup ... }` filter must also admit those transitive groups, or the
  whole deobf step fails with "Could not find ..._mapped_official_1.20.1". JEI 15.62 needs
  `net.mezzdev.config` from maven.blamejared.com.
- **Dependencies on other mods come from CurseMaven** (`curse.maven:<slug>-<projectId>:<fileId>`)
  when the mod is not on a real Maven; pin the exact file id, never a range.
- **"Gradle build daemon has been stopped: stop command received"** means something else on the
  machine ran `gradle --stop` and killed the forked single-use daemon mid-build. Nothing is wrong
  with the build; rerun it.
- **A first GameTest run takes several minutes** (Forge sets up the dev server). Two FIRST runs at
  once contend for the same Gradle caches while Forge sets up; let a mod's first run finish alone.
  Once a mod is set up, GameTest servers for different mods can run in parallel (about 4-5 GB RAM
  each; the dev box has 32 GB). Never run two in the same mod directory.
- **Generated resources are source; the datagen cache is not.** Mods with datagen (Roundwood) check
  in `src/generated/resources/` and package it. Its `.cache/` folder is ignored by the shared
  `.gitignore` and excluded from the jar in `build.gradle`; regenerate with `./gradlew runData`
  and commit the result with the code that produced it.
