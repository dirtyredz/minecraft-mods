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

$templateRoot = Join-Path $PSScriptRoot 'mod-template'
$modsRoot     = Join-Path $PSScriptRoot '..\mods'

$canonical = @(
    'gradlew',
    'gradlew.bat',
    'gradle/wrapper/gradle-wrapper.jar',
    'gradle/wrapper/gradle-wrapper.properties',
    '.gitattributes',
    '.gitignore',
    '.github/workflows/ci.yml',
    '.github/workflows/release.yml',
    'gradle/verify-release-jar.gradle',
    'tools/test-world/datapack/pack.mcmeta',
    'tools/test-world/datapack/data/minecraft/dimension/overworld.json',
    'tools/test-world/datapack/data/minecraft/tags/functions/load.json',
    'tools/test-world/datapack/data/mod_test_world/functions/quiet.mcfunction'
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
    foreach ($rel in $canonical) {
        $src = Join-Path $templateRoot $rel
        if ($rel.StartsWith('tools/test-world/')) { $src = Join-Path (Split-Path $PSScriptRoot -Parent) $rel }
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
