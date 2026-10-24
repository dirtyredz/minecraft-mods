[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Roundwood','HerbalWitch')][string]$Mod,
    [Parameter(Mandatory)][ValidateSet('Dev','Test','Both')][string]$Profile
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Offline-Forge.ps1')
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$artifactRoot = Join-Path $repo '.test-world-artifacts'
$multiMC = '~/MultiMC'
$gradle = '~/.gradle'
$java = Join-Path $gradle 'jdks/eclipse_adoptium-17-amd64-windows.2/bin/java.exe'
$runtime = Join-Path $artifactRoot 'runtime'
$display = if ($Mod -eq 'HerbalWitch') { 'Herbal Witch' } else { 'Roundwood' }
$profiles = if ($Profile -eq 'Both') { @('Dev','Test') } else { @($Profile) }

function Test-InstanceClosed([string]$Instance) {
    $normal=$Instance.Replace('/','\').ToLowerInvariant()
    $busy=@(Get-CimInstance Win32_Process | Where-Object {
        $_.Name -match '^MultiMC(\.exe)?$' -or
        ($_.Name -match '^javaw?\.exe$' -and $_.CommandLine -and
            $_.CommandLine.Replace('/','\').ToLowerInvariant().Contains($normal))
    })
    return $busy.Count -eq 0
}

function Get-TreeHashes([string]$Root) {
    $result=[ordered]@{}
    if (Test-Path -LiteralPath $Root) {
        foreach ($f in Get-ChildItem -LiteralPath $Root -Recurse -File | Sort-Object FullName) {
            if ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Refusing linked input: $($f.FullName)" }
            $result[$f.FullName.Substring($Root.Length).TrimStart('\','/').Replace('\','/')]=(Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
        }
    }
    return $result
}

function Assert-NoLinks([string]$Path) {
    $p=[IO.Path]::GetFullPath($Path)
    while ($p) {
        if ((Test-Path -LiteralPath $p) -and ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Refusing reparse point: $p" }
        $p=[IO.Path]::GetDirectoryName($p)
    }
}

function Invoke-Scan([string]$World, [int]$Count, [string]$Receipt) {
    $result=& node (Join-Path $PSScriptRoot 'validate.mjs') scan $World $Count
    if ($LASTEXITCODE -ne 0) { throw "World validation failed: $World" }
    Write-Text $Receipt ($result -join "`n")
    return ($result -join "`n" | ConvertFrom-Json)
}

function Get-ModPackIds($Archive) {
    if ($Archive.GetEntry('META-INF/mods.toml')) {
        $toml=Read-ZipText $Archive 'META-INF/mods.toml'
        foreach ($block in [regex]::Matches($toml,'(?ms)^\s*\[\[mods\]\](.*?)(?=^\s*\[|\z)')) {
            if ($block.Groups[1].Value -match '(?m)^\s*modId\s*=\s*["'']([^"'']+)') { 'mod:'+$Matches[1] }
        }
    }
    foreach ($entry in $Archive.Entries) {
        if ($entry.FullName.StartsWith('META-INF/jarjar/') -and $entry.FullName.EndsWith('.jar')) {
            $memory=[IO.MemoryStream]::new(); $stream=$entry.Open()
            try { $stream.CopyTo($memory) } finally { $stream.Dispose() }
            $memory.Position=0; $nested=[IO.Compression.ZipArchive]::new($memory,[IO.Compression.ZipArchiveMode]::Read)
            try { Get-ModPackIds $nested } finally { $nested.Dispose(); $memory.Dispose() }
        }
    }
}

# Serialize all invocations of this tool across worktrees, without files in another checkout.
$mutex=[Threading.Mutex]::new($false,'Local\MinecraftModsFlatTestWorld')
if (!$mutex.WaitOne(0)) { $mutex.Dispose(); throw 'Another Flat Test world generator is running.' }
try {
    foreach ($selected in $profiles) {
        $instance=Join-Path $multiMC "instances/$display $selected"
        $minecraft=Join-Path $instance '.minecraft'
        $saves=Join-Path $minecraft 'saves'
        Assert-NoLinks $saves
        if (!(Test-Path -LiteralPath (Join-Path $minecraft 'mods'))) { throw "Missing owned instance: $instance" }
        if (!(Test-InstanceClosed $instance)) { Write-Warning "SKIPPED (MultiMC or instance running): $instance"; continue }
        if (!(Test-Path -LiteralPath (Join-Path $runtime 'provision.json'))) { Initialize-OfflineForge $runtime $java $multiMC $gradle }
        $job=Join-Path $artifactRoot ("$Mod-$selected-"+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8))
        $server=Join-Path $job 'server'
        [IO.Directory]::CreateDirectory($server) | Out-Null
        $inputs=[ordered]@{}
        foreach ($dir in @('mods','config','defaultconfigs','kubejs')) {
            $source=Join-Path $minecraft $dir
            $inputs[$dir]=Get-TreeHashes $source
            if (Test-Path -LiteralPath $source) { Copy-Item -LiteralPath $source -Destination (Join-Path $server $dir) -Recurse }
        }
        # Explicit, reviewed client-only exclusions. Never infer exclusions from arbitrary crashes.
        $exclusions=@()
        $clientOnly=Get-Content (Join-Path $PSScriptRoot 'client-only.json') -Raw | ConvertFrom-Json
        foreach ($entry in $clientOnly) {
            foreach ($jar in Get-ChildItem -LiteralPath (Join-Path $server 'mods') -Filter $entry.pattern -File) {
                $excluded=Join-Path $job 'excluded-client-mods'
                [IO.Directory]::CreateDirectory($excluded) | Out-Null
                $exclusions+=@{name=$jar.Name;sha256=(Get-FileHash -LiteralPath $jar.FullName -Algorithm SHA256).Hash;reason=$entry.reason}
                Move-Item -LiteralPath $jar.FullName -Destination (Join-Path $excluded $jar.Name)
            }
        }
        Write-Text (Join-Path $job 'profile-inputs.json') ($inputs | ConvertTo-Json -Depth 10)
        Write-Text (Join-Path $job 'client-only-exclusions.json') (ConvertTo-Json -InputObject @($exclusions) -Depth 5)
        $world=Join-Path $server 'world'
        $packs=Join-Path $world 'datapacks'
        [IO.Directory]::CreateDirectory($packs) | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'datapack') -Destination (Join-Path $packs 'mod-test-world') -Recurse
        $dimension=Get-Content (Join-Path $PSScriptRoot 'datapack/data/minecraft/dimension/overworld.json') -Raw | ConvertFrom-Json
        $settings=$dimension.generator.settings | ConvertTo-Json -Depth 10 -Compress
        $modPacks=@('mod:forge')+@(foreach ($jar in Get-ChildItem -LiteralPath (Join-Path $server 'mods') -Filter '*.jar') {
            $archive=[IO.Compression.ZipFile]::OpenRead($jar.FullName)
            try { Get-ModPackIds $archive } finally { $archive.Dispose() }
        })
        $enabledPacks=(@('vanilla')+@($modPacks | Sort-Object -Unique)+@('file/mod-test-world')) -join ','
        Write-Text (Join-Path $server 'eula.txt') "eula=true`n"
        Write-Text (Join-Path $server 'server.properties') @"
level-name=world
level-seed=0
level-type=minecraft:flat
generator-settings=$settings
initial-enabled-packs=$enabledPacks
generate-structures=false
gamemode=creative
difficulty=normal
spawn-monsters=false
spawn-animals=false
spawn-npcs=false
online-mode=false
server-ip=127.0.0.1
server-port=0
enable-query=false
enable-rcon=false
enable-status=false
view-distance=2
simulation-distance=2
max-tick-time=180000
allow-flight=true
"@
        $scans=@()
        foreach ($stage in @(1,2)) {
            Wait-BuildSlot
            & node (Join-Path $PSScriptRoot 'run-server.mjs') $java $runtime $server $stage
            if ($LASTEXITCODE -ne 0) { throw "Server stage $stage failed: $server" }
            & node (Join-Path $PSScriptRoot 'validate.mjs') sanitize $world 'Flat Test'
            if ($LASTEXITCODE -ne 0) { throw 'Template sanitization failed' }
            $scans+=Invoke-Scan $world $stage (Join-Path $job "scan-$stage.json")
        }
        # Drift during generation invalidates the template; no registry data crosses profiles.
        foreach ($dir in $inputs.Keys) {
            if ((Get-TreeHashes (Join-Path $minecraft $dir) | ConvertTo-Json -Compress) -cne ($inputs[$dir] | ConvertTo-Json -Compress)) { throw "Profile changed during generation: $dir" }
        }
        if (!(Test-InstanceClosed $instance)) { Write-Warning "SKIPPED install (instance opened): $instance; validated template: $world"; continue }
        Assert-NoLinks $saves
        [IO.Directory]::CreateDirectory($saves) | Out-Null
        $base='Flat Test '+(Get-Date -Format 'yyyy-MM-dd'); $name=$base; $n=0
        while (Test-Path -LiteralPath (Join-Path $saves $name)) { $n++; $name=$base+' '+$n.ToString('000') }
        $destination=Join-Path $saves $name
        & node (Join-Path $PSScriptRoot 'validate.mjs') sanitize $world $name
        if ($LASTEXITCODE -ne 0) { throw 'Final sanitization failed' }
        # A nested staging world is not exposed as a playable save until validation succeeds.
        $staging=Join-Path $saves ('.flat-test-install-'+[guid]::NewGuid().ToString('N'))
        $stagedWorld=Join-Path $staging 'world'
        New-Item -ItemType Directory -Path $stagedWorld -ErrorAction Stop | Out-Null
        Get-ChildItem -LiteralPath $world -Force | Copy-Item -Destination $stagedWorld -Recurse -ErrorAction Stop
        if ((Get-TreeHashes $world | ConvertTo-Json -Compress) -cne (Get-TreeHashes $stagedWorld | ConvertTo-Json -Compress)) { throw "Installed world hash mismatch: $stagedWorld" }
        $null=Invoke-Scan $stagedWorld 2 (Join-Path $job 'staged-scan.json')
        if (!(Test-InstanceClosed $instance)) { throw "Instance opened during staging; not published: $stagedWorld" }
        # Directory.Move fails if the destination exists; it never merges another save.
        [IO.Directory]::Move($stagedWorld,$destination)
        Remove-Item -LiteralPath $staging
        $installed=Invoke-Scan $destination 2 (Join-Path $job 'installed-scan.json')
        $receipt=@{instance=$instance;save=$destination;minecraft='1.20.1';forge='47.4.10';inputs=$inputs;
            excludedClientMods=$exclusions;datapack=Get-TreeHashes (Join-Path $PSScriptRoot 'datapack');
            scans=$scans;installedScan=$installed;worldHashes=Get-TreeHashes $destination;playerPresentCheck='not run: owner acceptance'}
        Write-Text (Join-Path $job 'receipt.json') ($receipt | ConvertTo-Json -Depth 20)
        Write-Host "INSTALLED AND VALIDATED: $destination (receipt: $job/receipt.json)"
    }
} finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
