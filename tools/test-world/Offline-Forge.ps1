# Offline-only Forge 47.4.10 provisioning. Never invoke the installer's downloader.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Read-ZipText($Zip, [string]$Name) {
    $entry = $Zip.GetEntry($Name)
    if (!$entry) { throw "Archive entry missing: $Name" }
    $reader = [IO.StreamReader]::new($entry.Open())
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Write-Text([string]$Path, [string]$Text) {
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Path)) | Out-Null
    [IO.File]::WriteAllText($Path, $Text, [Text.UTF8Encoding]::new($false))
}

function Expand-Entry($Zip, [string]$Name, [string]$Target) {
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Target)) | Out-Null
    [IO.Compression.ZipFileExtensions]::ExtractToFile($Zip.GetEntry($Name), $Target, $true)
}

function Wait-BuildSlot {
    $deadline=[DateTime]::UtcNow.AddMinutes(45)
    while ($true) {
        $busy = @(Get-CimInstance Win32_Process | Where-Object {
            $_.Name -match '^(javaw?|UnrealEditor.*)\.exe$' -and
            # Persistent build daemons outlive their work; active wrappers/workers still block.
            ($_.Name -like 'UnrealEditor*' -or $_.CommandLine -notmatch 'org\.gradle\.launcher\.daemon\.bootstrap\.GradleDaemon|org\.jetbrains\.kotlin\.daemon\.KotlinCompileDaemon')
        })
        if (!$busy.Count) { return }
        $remaining=($deadline-[DateTime]::UtcNow).TotalSeconds
        if ($remaining -le 0) { throw "Build/server slot busy after 45 minutes: $($busy.ProcessId -join ', ')" }
        Write-Host "Waiting for build/server processes $($busy.ProcessId -join ', '); rechecking in one minute."
        Start-Sleep -Seconds ([Math]::Min(60,[Math]::Ceiling($remaining)))
    }
}

function Invoke-OfflineJava([string]$Java, [string]$Root, [string[]]$Arguments, [string]$Label) {
    Wait-BuildSlot
    # Arguments go in a JVM argfile: paths are quoted as data, never shell code.
    $argFile = Join-Path $Root "$Label.args"
    Write-Text $argFile (($Arguments | ForEach-Object { '"' + $_.Replace('\','/').Replace('"','\"') + '"' }) -join "`n")
    $start=[Diagnostics.ProcessStartInfo]::new($Java, ('"@' + $argFile + '"'))
    $start.WorkingDirectory=$Root; $start.UseShellExecute=$false; $start.CreateNoWindow=$true
    $start.WindowStyle='Hidden'; $start.RedirectStandardOutput=$true; $start.RedirectStandardError=$true
    $p=[Diagnostics.Process]::new(); $p.StartInfo=$start
    $p.Start() | Out-Null
    $stdout=$p.StandardOutput.ReadToEndAsync(); $stderr=$p.StandardError.ReadToEndAsync()
    try {
        if (!$p.HasExited) { $p.PriorityClass = 'BelowNormal' }
        if (!$p.WaitForExit(300000)) { throw "$Label exceeded five minutes" }
        Write-Text (Join-Path $Root "$Label.stdout.log") $stdout.GetAwaiter().GetResult()
        Write-Text (Join-Path $Root "$Label.stderr.log") $stderr.GetAwaiter().GetResult()
        if ($p.ExitCode -ne 0) { throw "$Label failed (exit $($p.ExitCode)); see $Root/$Label.stderr.log" }
    } finally {
        if (!$p.HasExited) { $p.Kill(); $p.WaitForExit() }
        $p.Dispose()
    }
}

function Initialize-OfflineForge([string]$Root, [string]$Java, [string]$MultiMC, [string]$Gradle) {
    [IO.Directory]::CreateDirectory($Root) | Out-Null
    $installer = Join-Path $MultiMC 'libraries/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-installer.jar'
    $zip = [IO.Compression.ZipFile]::OpenRead($installer)
    try {
        $profile = Read-ZipText $zip 'install_profile.json' | ConvertFrom-Json
        $version = Read-ZipText $zip 'version.json' | ConvertFrom-Json
        $lib = Join-Path $Root 'libraries'
        $index = @{}
        foreach ($base in @((Join-Path $MultiMC 'libraries'), (Join-Path $Gradle 'caches'))) {
            foreach ($file in (& rg --files --hidden --no-ignore -g '*.jar' -g '*.zip' $base)) {
                $name = [IO.Path]::GetFileName($file)
                if (!$index.ContainsKey($name)) { $index[$name] = [Collections.Generic.List[string]]::new() }
                $index[$name].Add($file)
            }
            if ($LASTEXITCODE -ne 0) { throw "Could not index local dependencies: $base" }
        }
        $missing = @()
        foreach ($item in @($profile.libraries) + @($version.libraries)) {
            $a = $item.downloads.artifact
            $target = Join-Path $lib $a.path
            if ((Test-Path -LiteralPath $target) -and (Get-FileHash -LiteralPath $target -Algorithm SHA1).Hash -eq $a.sha1) { continue }
            $source = $null
            $name = [IO.Path]::GetFileName($a.path)
            if ($index.ContainsKey($name)) {
                foreach ($candidate in $index[$name]) {
                    if ((Get-FileHash -LiteralPath $candidate -Algorithm SHA1).Hash -eq $a.sha1) { $source = $candidate; break }
                }
            }
            if (!$source) { $missing += "$($item.name) (SHA1 $($a.sha1))"; continue }
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
            Copy-Item -LiteralPath $source -Destination $target
        }
        if ($missing.Count) { throw "Offline Forge dependencies missing:`n$($missing -join "`n")" }
        foreach ($entry in $zip.Entries) {
            if ($entry.FullName.StartsWith('maven/') -and $entry.FullName.EndsWith('.jar')) {
                Expand-Entry $zip $entry.FullName (Join-Path $lib $entry.FullName.Substring(6))
            }
        }
        Expand-Entry $zip 'data/win_args.txt' (Join-Path $Root 'win_args.txt')
        Expand-Entry $zip 'data/server.lzma' (Join-Path $Root 'server.lzma')
        $server = Join-Path $Gradle 'caches/forge_gradle/mcp_repo/de/oceanlabs/mcp/mcp_config/1.20.1-20230612.114412/joined/downloadServer/server.jar'
        $maps = Join-Path $Gradle 'caches/forge_gradle/minecraft_repo/versions/1.20.1/server_mappings.txt'
        $mcVersion = Get-Content (Join-Path $Gradle 'caches/forge_gradle/minecraft_repo/versions/1.20.1/version.json') -Raw | ConvertFrom-Json
        foreach ($pair in @(@($server,$mcVersion.downloads.server.sha1), @($maps,$mcVersion.downloads.server_mappings.sha1))) {
            if (!(Test-Path -LiteralPath $pair[0]) -or (Get-FileHash -LiteralPath $pair[0] -Algorithm SHA1).Hash -ne $pair[1]) {
                throw "Missing or mismatched offline vanilla input: $($pair[0]) (SHA1 $($pair[1]))"
            }
        }
        $vars = @{ ROOT=$Root; LIBRARY_DIR=$lib; INSTALLER=$installer; MINECRAFT_JAR=$server; SIDE='server'; MINECRAFT_VERSION='1.20.1' }
        function Maven-Path([string]$coordinate) {
            $parts = $coordinate.Split('@'); $ext = if ($parts.Count -gt 1) {$parts[1]} else {'jar'}
            $c = $parts[0].Split(':'); $classifier = if ($c.Count -gt 3) {'-'+$c[3]} else {''}
            return Join-Path $lib ($c[0].Replace('.','/')+'/'+$c[1]+'/'+$c[2]+'/'+$c[1]+'-'+$c[2]+$classifier+'.'+$ext)
        }
        foreach ($property in $profile.data.PSObject.Properties) {
            $v = $property.Value.server
            $vars[$property.Name] = if ($v.StartsWith('[')) { Maven-Path $v.Trim('[',']') } elseif ($v.StartsWith("'")) { $v.Trim("'") } elseif ($v -eq '/data/server.lzma') { Join-Path $Root 'server.lzma' } else { $v }
        }
        function Resolve-Value([string]$v) {
            if ($v.StartsWith('[')) { return Maven-Path $v.Trim('[',']') }
            foreach ($key in $vars.Keys) { $v = $v.Replace('{'+$key+'}', $vars[$key]) }
            if ($v -match '\{.+\}') { throw "Unresolved Forge variable: $v" }
            return $v
        }
        # Extract the server bundle ourselves; the installer download step is never executed.
        $bundle = [IO.Compression.ZipFile]::OpenRead($server)
        try {
            foreach ($line in ((Read-ZipText $bundle 'META-INF/libraries.list') -split "`n")) {
                if (!$line.Trim()) { continue }; $parts=$line.Trim().Split("`t")
                $target=Join-Path $lib $parts[2]; Expand-Entry $bundle ('META-INF/libraries/'+$parts[2]) $target
                if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $parts[0]) { throw "Vanilla bundle hash mismatch: $target" }
            }
            $parts=((Read-ZipText $bundle 'META-INF/versions.list').Trim()).Split("`t")
            Expand-Entry $bundle ('META-INF/versions/'+$parts[2]) $vars.MC_UNPACKED
        } finally { $bundle.Dispose() }
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($vars.MOJMAPS)) | Out-Null
        Copy-Item -LiteralPath $maps -Destination $vars.MOJMAPS
        $n=0
        foreach ($processor in $profile.processors) {
            if ($processor.PSObject.Properties.Name -contains 'sides' -and $processor.sides -notcontains 'server') { continue }
            if ($processor.args -contains 'EXTRACT_FILES' -or $processor.args -contains 'BUNDLER_EXTRACT' -or $processor.args -contains 'DOWNLOAD_MOJMAPS') { continue }
            $n++; $jar=Maven-Path $processor.jar
            $tool=[IO.Compression.ZipFile]::OpenRead($jar)
            try { $manifest=Read-ZipText $tool 'META-INF/MANIFEST.MF' } finally { $tool.Dispose() }
            if ($manifest -notmatch '(?m)^Main-Class: (.+)\r?$') { throw "Missing Main-Class: $jar" }
            $main=$Matches[1].Trim()
            $cp=@($jar)+@($processor.classpath | ForEach-Object { Maven-Path $_ })
            $arguments=@('-Xmx2G','-XX:ActiveProcessorCount=4','-cp',($cp -join ';'),$main)+@($processor.args | ForEach-Object { Resolve-Value $_ })
            Write-Host "Offline Forge processor $n : $($processor.jar)"
            Invoke-OfflineJava $Java $Root $arguments "processor-$n"
            if ($processor.PSObject.Properties.Name -contains 'outputs') {
                foreach ($output in $processor.outputs.PSObject.Properties) {
                    $file=Resolve-Value $output.Name; $expected=Resolve-Value $output.Value
                    if ((Get-FileHash -LiteralPath $file -Algorithm SHA1).Hash -ne $expected) { throw "Forge output hash mismatch: $file" }
                }
            }
        }
        foreach ($match in [regex]::Matches((Get-Content (Join-Path $Root 'win_args.txt') -Raw),'libraries/[^;\s]+\.jar')) {
            if (!(Test-Path -LiteralPath (Join-Path $Root $match.Value))) { throw "Offline runtime missing: $($match.Value)" }
        }
        Write-Text (Join-Path $Root 'provision.json') ((@{ minecraft='1.20.1'; forge='47.4.10';
            installerSHA256=(Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash;
            serverSHA256=(Get-FileHash -LiteralPath $server -Algorithm SHA256).Hash;
            patchedSHA1=(Get-FileHash -LiteralPath $vars.PATCHED -Algorithm SHA1).Hash }) | ConvertTo-Json)
    } finally { $zip.Dispose() }
}
