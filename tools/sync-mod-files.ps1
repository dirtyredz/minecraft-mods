# sync-mod-files.ps1
#
# Keeps the shared mod files byte-identical across every mod under ..\mods\.
# The canonical copies live in tools\mod-template\. A directory under mods\ counts as a mod when it
# contains a build.gradle.
#
#   .\sync-mod-files.ps1           copy canonical files over each mod (prints SYNC <mod>/<path>)
#   .\sync-mod-files.ps1 -Check    report drift only (prints DRIFT <mod>/<path>); exit 1 on drift
# -Mod accepts an array of standalone mod paths, e.g. -Mod C:\work\Roundwood,C:\work\OtherMod.
param([switch]$Check, [string[]]$Mod)

$ErrorActionPreference = 'Stop'

$modsRoot     = Join-Path $PSScriptRoot '..\mods'

$canonical = @(
    @{ rel = 'gradlew'; src = Join-Path $PSScriptRoot 'mod-template/gradlew' }
    @{ rel = 'gradlew.bat'; src = Join-Path $PSScriptRoot 'mod-template/gradlew.bat' }
    @{ rel = 'gradle/wrapper/gradle-wrapper.jar'; src = Join-Path $PSScriptRoot 'mod-template/gradle/wrapper/gradle-wrapper.jar' }
    @{ rel = 'gradle/wrapper/gradle-wrapper.properties'; src = Join-Path $PSScriptRoot 'mod-template/gradle/wrapper/gradle-wrapper.properties' }
    @{ rel = '.gitattributes'; src = Join-Path $PSScriptRoot 'mod-template/.gitattributes' }
    @{ rel = '.gitignore'; src = Join-Path $PSScriptRoot 'mod-template/.gitignore' }
    @{ rel = '.github/workflows/ci.yml'; src = Join-Path $PSScriptRoot 'mod-template/.github/workflows/ci.yml' }
    @{ rel = '.github/workflows/release.yml'; src = Join-Path $PSScriptRoot 'mod-template/.github/workflows/release.yml' }
    @{ rel = 'gradle/verify-release-jar.gradle'; src = Join-Path $PSScriptRoot 'mod-template/gradle/verify-release-jar.gradle' }
    @{ rel = 'tools/test-world/datapack/pack.mcmeta'; src = Join-Path $PSScriptRoot '../tools/test-world/datapack/pack.mcmeta' }
    @{ rel = 'tools/test-world/datapack/data/minecraft/dimension/overworld.json'; src = Join-Path $PSScriptRoot '../tools/test-world/datapack/data/minecraft/dimension/overworld.json' }
    @{ rel = 'tools/test-world/datapack/data/minecraft/tags/functions/load.json'; src = Join-Path $PSScriptRoot '../tools/test-world/datapack/data/minecraft/tags/functions/load.json' }
    @{ rel = 'tools/test-world/datapack/data/mod_test_world/functions/quiet.mcfunction'; src = Join-Path $PSScriptRoot '../tools/test-world/datapack/data/mod_test_world/functions/quiet.mcfunction' }
    @{ rel = 'gradle/test-world.gradle'; src = Join-Path $PSScriptRoot 'mod-template/gradle/test-world.gradle' }
    @{ rel = 'gradle/gametest-world.gradle'; src = Join-Path $PSScriptRoot 'mod-template/gradle/gametest-world.gradle' }
    @{ rel = '.ci/scripts/release.mjs'; src = Join-Path $PSScriptRoot 'mod-template/.ci/scripts/release.mjs' }
    @{ rel = '.ci/scripts/verify.mjs'; src = Join-Path $PSScriptRoot 'mod-template/.ci/scripts/verify.mjs' }
    @{ rel = '.ci/scripts/verify-gametest.mjs'; src = Join-Path $PSScriptRoot 'mod-template/.ci/scripts/verify-gametest.mjs' }
    @{ rel = '.github/actions/setup-mod-build/action.yml'; src = Join-Path $PSScriptRoot 'mod-template/.github/actions/setup-mod-build/action.yml' }
)

$mods = @()
if ($Mod) {
    $mods = @($Mod | ForEach-Object {
        $target = Get-Item -LiteralPath $_
        if (-not $target.PSIsContainer -or -not (Test-Path (Join-Path $target.FullName 'build.gradle'))) {
            throw "Not a mod directory: $_"
        }
        $target
    } | Sort-Object FullName -Unique)
} elseif (Test-Path $modsRoot) {
    $mods = @(Get-ChildItem -Path $modsRoot -Directory |
        Where-Object { Test-Path (Join-Path $_.FullName 'build.gradle') })
}

$drift = 0
foreach ($targetMod in $mods) {
    foreach ($entry in $canonical) {
        $rel = $entry.rel
        $src = $entry.src
        $dst = Join-Path $targetMod.FullName $rel
        if (-not (Test-Path $src)) { throw "Canonical file missing: $src" }

        $same = $false
        if (Test-Path $dst) {
            $same = (Get-FileHash $src -Algorithm SHA256).Hash -eq (Get-FileHash $dst -Algorithm SHA256).Hash
        }
        if ($same) { continue }

        if ($Check) {
            Write-Host "DRIFT $($targetMod.Name)/$rel"
            $drift++
        } else {
            $dir = Split-Path $dst -Parent
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            Copy-Item -Path $src -Destination $dst -Force
            Write-Host "SYNC $($targetMod.Name)/$rel"
        }
    }
}

if ($Check) {
    if ($drift -gt 0) { exit 1 }
    Write-Host "OK $($mods.Count) mods in sync"
    exit 0
}
