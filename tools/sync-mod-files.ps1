# sync-mod-files.ps1
#
# Keeps the shared mod files byte-identical across every mod under ..\mods\.
# The canonical copies live in tools\mod-template\. A directory under mods\ counts as a mod when it
# contains a build.gradle.
#
#   .\sync-mod-files.ps1           copy canonical files over each mod (prints SYNC <mod>/<path>)
#   .\sync-mod-files.ps1 -Check    report drift only (prints DRIFT <mod>/<path>); exit 1 on drift
# -Mod accepts an array of standalone mod paths, e.g. -Mod C:\work\Roundwood,C:\work\OtherMod.
#
# Common files are identical for every mod. The test-world datapack is selected by the mod's build
# profile (.ci/mod.json "profile", default from tools\mod-template\.ci\build-profiles.json) and always
# lands in tools/test-world/datapack/. Datapack files the profile marks superseded (for example the
# plural 1.20.1 function paths after a NeoForge 1.21.1 conversion) are removed (REMOVE) or, with
# -Check, reported as drift (STALE). Nothing else is ever deleted.
param([switch]$Check, [string[]]$Mod)

$ErrorActionPreference = 'Stop'

$modsRoot     = Join-Path $PSScriptRoot '..\mods'
$template     = Join-Path $PSScriptRoot 'mod-template'
$packDestination = 'tools/test-world/datapack'

$common = @(
    'gradlew', 'gradlew.bat', 'gradle/wrapper/gradle-wrapper.jar', 'gradle/wrapper/gradle-wrapper.properties',
    '.gitattributes', '.gitignore', '.github/workflows/ci.yml', '.github/workflows/release.yml',
    'gradle/verify-release-jar.gradle', 'gradle/release-manifest.gradle', 'gradle/test-world.gradle', 'gradle/gametest-world.gradle',
    'gradle/build-profile.gradle', '.ci/build-profiles.json', '.ci/scripts/build-profile.mjs',
    '.ci/scripts/release.mjs', '.ci/scripts/verify.mjs', '.ci/scripts/verify-gametest.mjs',
    '.github/actions/setup-mod-build/action.yml'
) | ForEach-Object { @{ rel = $_; src = Join-Path $template $_ } }

# The JavaScript resolver owns profile defaults, validation and selection. PowerShell only consumes it.
function Get-ModProfile([string]$modDir) {
    $resolver = Join-Path $template '.ci/scripts/build-profile.mjs'
    $json = & node $resolver resolve $modDir
    if ($LASTEXITCODE -ne 0) { throw "Build profile resolution failed for $modDir" }
    ($json | Out-String | ConvertFrom-Json).profile
}

# Canonical datapack entries for a profile, enumerated from its source directory.
function Get-DatapackEntries($profile) {
    $source = Join-Path $PSScriptRoot "..\$($profile.testDatapack)"
    if (-not (Test-Path -LiteralPath (Join-Path $source 'pack.mcmeta'))) { throw "Datapack missing: $source" }
    $root = (Resolve-Path -LiteralPath $source).Path.TrimEnd('\', '/')
    Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object FullName | ForEach-Object {
        $relative = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
        @{ rel = "$packDestination/$relative"; src = $_.FullName }
    }
}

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
    $metadataPath = Join-Path $targetMod.FullName '.ci/mod.json'
    $metadata = if (Test-Path -LiteralPath $metadataPath) { Get-Content -Raw -LiteralPath $metadataPath | ConvertFrom-Json } else { $null }
    $fork = $metadata.modId -in @('alexsmobs', 'alexscaves', 'iceandfire') -and $metadata.profile -eq 'neoforge-1.21.1' -and $metadata.publishing -eq $false
    if ($fork) {
        # Private forks receive verification only, never publishing workflows or build replacements.
        $sourceRoot = Join-Path $template 'tools/verify'
        $canonical = @(Get-ChildItem -LiteralPath $sourceRoot -File | Sort-Object Name | ForEach-Object {
            @{ rel = "tools/verify/$($_.Name)"; src = $_.FullName }
        })
        $profile = $null
    } else {
        $profile = Get-ModProfile $targetMod.FullName
        $canonical = @($common) + @(Get-DatapackEntries $profile)
    }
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
    foreach ($superseded in @($profile.supersededDatapackFiles)) {
        $rel = "$packDestination/$superseded"
        $dst = Join-Path $targetMod.FullName $rel
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) { continue }
        if ($Check) {
            Write-Host "STALE $($targetMod.Name)/$rel"
            $drift++
        } else {
            Remove-Item -LiteralPath $dst -Force
            Write-Host "REMOVE $($targetMod.Name)/$rel"
        }
    }
}

if ($Check) {
    if ($drift -gt 0) { exit 1 }
    Write-Host "OK $($mods.Count) mods in sync"
    exit 0
}
