# sync-mod-files.ps1
#
# Keeps the shared mod files byte-identical across every mod under ..\mods\.
# The canonical copies live in tools\mod-template\. A directory under mods\ counts as a mod when it
# contains a build.gradle.
#
#   .\sync-mod-files.ps1           copy canonical files over each mod (prints SYNC <mod>/<path>)
#   .\sync-mod-files.ps1 -Check    report drift only (prints DRIFT <mod>/<path>); exit 1 on drift
param([switch]$Check)

$ErrorActionPreference = 'Stop'

$templateRoot = Join-Path $PSScriptRoot 'mod-template'
$modsRoot     = Join-Path $PSScriptRoot '..\mods'

$canonical = @(
    'gradlew',
    'gradlew.bat',
    'gradle/wrapper/gradle-wrapper.jar',
    'gradle/wrapper/gradle-wrapper.properties',
    '.gitattributes',
    '.gitignore'
)

$mods = @()
if (Test-Path $modsRoot) {
    $mods = @(Get-ChildItem -Path $modsRoot -Directory |
        Where-Object { Test-Path (Join-Path $_.FullName 'build.gradle') })
}

$drift = 0
foreach ($mod in $mods) {
    foreach ($rel in $canonical) {
        $src = Join-Path $templateRoot $rel
        $dst = Join-Path $mod.FullName $rel
        if (-not (Test-Path $src)) { throw "Canonical file missing: $src" }

        $same = $false
        if (Test-Path $dst) {
            $same = (Get-FileHash $src -Algorithm SHA256).Hash -eq (Get-FileHash $dst -Algorithm SHA256).Hash
        }
        if ($same) { continue }

        if ($Check) {
            Write-Host "DRIFT $($mod.Name)/$rel"
            $drift++
        } else {
            $dir = Split-Path $dst -Parent
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            Copy-Item -Path $src -Destination $dst -Force
            Write-Host "SYNC $($mod.Name)/$rel"
        }
    }
}

if ($Check) {
    if ($drift -gt 0) { exit 1 }
    Write-Host "OK $($mods.Count) mods in sync"
    exit 0
}
