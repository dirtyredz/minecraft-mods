<#
  run-suite.ps1 - run a Gradle suite for one mod on build-host, one job at a time.
  Usage:  run-suite.ps1 -Repo Roundwood -Ref <ref-or-sha> -Tasks "test runGameTestServer" [-Detach]
  -Detach  relaunch this script as a hidden background process, print JOB=<id>, return.
  Writes G:\mods-ci\logs\<id>.log, <id>.state (queued/running/done) and <id>.result (PASS/FAIL + details).
#>
param(
  [Parameter(Mandatory)][string]$Repo,
  [Parameter(Mandatory)][string]$Ref,
  [Parameter(Mandatory)][string]$Tasks,
  [string]$JobId,
  [int]$TimeoutMin = 180,
  [switch]$Detach
)
$ErrorActionPreference = 'Stop'
$Root   = 'G:\mods-ci'
$Logs   = "$Root\logs"
$Queue  = "$Root\queue"
$Lock   = "$Root\lock"
$Jdk    = 'C:\Tools\temurin-17'
$Node   = 'C:\ProgramData\CommandDeckCI\tools\node-22.20.0'   # read-only use
$Git    = 'C:\Program Files\Git\cmd\git.exe'

if ($Repo -notmatch '^[A-Za-z0-9][A-Za-z0-9_-]*\z') { throw "bad repo name '$Repo'" }
if (-not (Test-Path "$Root\repos\$Repo.git")) { throw "no bare repo $Root\repos\$Repo.git" }
New-Item -ItemType Directory -Force $Logs, $Queue | Out-Null

if (-not $JobId) {
  $safe = ($Ref -replace '[^A-Za-z0-9_.-]', '-'); if ($safe.Length -gt 24) { $safe = $safe.Substring(0, 24) }
  $JobId = "$Repo-$safe-$(Get-Date -Format 'yyyyMMdd-HHmmss')-$('{0:x3}' -f (Get-Random -Maximum 4096))"
}
$LogFile = "$Logs\$JobId.log"; $StateFile = "$Logs\$JobId.state"; $ResultFile = "$Logs\$JobId.result"

if ($Detach) {
  Set-Content $StateFile 'queued' -Encoding ascii
  # Win32_Process.Create starts the job outside the SSH session's job object, so it survives disconnect.
  $cl = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$Root\run-suite.ps1`" -Repo $Repo -Ref `"$Ref`" -Tasks `"$Tasks`" -JobId $JobId -TimeoutMin $TimeoutMin"
  $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cl; CurrentDirectory = $Root }
  if ($r.ReturnValue -ne 0) { throw "launch failed, Win32_Process.Create returned $($r.ReturnValue)" }
  "JOB=$JobId"; "LOG=$LogFile"; "RESULT=$ResultFile"; "PID=$($r.ProcessId)"
  return
}

function Log([string]$m) { Add-Content $LogFile ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }
function Alive([int]$p) { [bool](Get-Process -Id $p -ErrorAction SilentlyContinue) }

(Get-Process -Id $PID).PriorityClass = 'BelowNormal'   # children inherit
Set-Content $StateFile 'queued' -Encoding ascii
$started = Get-Date
$exit = -1; $reason = ''
$ticket = "$Queue\{0}_{1}.ticket" -f (Get-Date -Format 'yyyyMMddHHmmssfff'), $PID
Set-Content $ticket "$PID $JobId" -Encoding ascii
Log "queued as $JobId (ticket $(Split-Path $ticket -Leaf)) repo=$Repo ref=$Ref tasks=$Tasks"
$haveLock = $false
try {
  # ---- single-job lock + FIFO queue: wait for a free slot, never fail ----
  while ($true) {
    # drop tickets of dead jobs
    Get-ChildItem $Queue -Filter *.ticket | ForEach-Object {
      $tp = [int](((Get-Content $_.FullName -TotalCount 1) -split ' ')[0])
      if (-not (Alive $tp)) { Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue }
    }
    # free a stale lock
    if (Test-Path $Lock) {
      $lp = 0; if (Test-Path "$Lock\pid") { $lp = [int](Get-Content "$Lock\pid" -TotalCount 1) }
      if ($lp -eq 0 -or -not (Alive $lp)) { Log "removing stale lock (pid $lp)"; Remove-Item $Lock -Recurse -Force -ErrorAction SilentlyContinue }
    }
    $first = Get-ChildItem $Queue -Filter *.ticket | Sort-Object Name | Select-Object -First 1
    if ($first -and $first.FullName -eq $ticket) {
      try { New-Item -ItemType Directory $Lock -ErrorAction Stop | Out-Null; $haveLock = $true; break } catch { }
    }
    Start-Sleep -Seconds 5
  }
  Set-Content "$Lock\pid" $PID -Encoding ascii
  Set-Content "$Lock\job" $JobId -Encoding ascii
  Remove-Item $ticket -Force -ErrorAction SilentlyContinue
  Set-Content $StateFile 'running' -Encoding ascii
  $started = Get-Date    # duration counts run time, not queue time
  Log "lock acquired, running"

  # ---- checkout ----
  $work = "$Root\work\$Repo"
  # git writes progress/warnings to stderr; keep that from becoming a terminating error in PS 5.1
  function G { $ErrorActionPreference = 'Continue'; & $Git @args 2>&1 | ForEach-Object { Log "$_" }; if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed ($LASTEXITCODE)" } }
  if (-not (Test-Path "$work\.git")) {
    New-Item -ItemType Directory -Force $work | Out-Null
    Push-Location $work; try { G init --quiet; G remote add origin "$Root\repos\$Repo.git" } finally { Pop-Location }
  }
  Push-Location $work
  try {
    G fetch --quiet --force --tags origin '+refs/ci/*:refs/ci/*'
    $sha = $null
    foreach ($c in @("refs/ci/$Ref", $Ref)) {
      $ErrorActionPreference = 'Continue'
      $s = & $Git rev-parse --verify --quiet "$c^{commit}" 2>$null
      $ok = ($LASTEXITCODE -eq 0 -and $s); $ErrorActionPreference = 'Stop'
      if ($ok) { $sha = "$s".Trim(); break }
    }
    if (-not $sha) { throw "cannot resolve ref '$Ref' in $Repo" }
    G checkout --quiet --force --detach $sha
    G clean -fd --quiet   # keeps ignored build/ and run/ for speed
    Log "checked out $sha"
    Remove-Item "$work\build\test-results" -Recurse -Force -ErrorAction SilentlyContinue
    # A GameTest world is configured only when created (server.properties is read by a new world only), so a
    # world kept from an older checkout silently keeps its old generator/structures setting. Every job starts
    # with a fresh default GameTest world. Only this exact path inside work\<Repo> is removed.
    $gtWorld = [System.IO.Path]::GetFullPath("$work\run\gametest\world")
    $workRoot = [System.IO.Path]::GetFullPath("$Root\work\$Repo").TrimEnd('\') + '\'
    if ((Test-Path -LiteralPath $gtWorld) -and $gtWorld.StartsWith($workRoot, [StringComparison]::OrdinalIgnoreCase)) {
      Remove-Item -LiteralPath $gtWorld -Recurse -Force; Log "removed retained GameTest world $gtWorld"
    }

    # ---- run gradle ----
    $env:JAVA_HOME = $Jdk
    $env:GRADLE_USER_HOME = "$Root\gradle-home"
    $env:PATH = "$Jdk\bin;$Node;" + $env:PATH
    $env:CI = 'true'
    $cmd = "call gradlew.bat --console=plain $Tasks >> `"$LogFile`" 2>&1"
    Log "gradlew $Tasks"
    $p = Start-Process cmd.exe -ArgumentList '/c', $cmd -WorkingDirectory $work -WindowStyle Hidden -PassThru
    if (-not $p.WaitForExit($TimeoutMin * 60000)) {
      Log "TIMEOUT after $TimeoutMin min, killing process tree"
      & taskkill.exe /PID $p.Id /T /F 2>&1 | Out-Null
      $exit = 124; $reason = "timeout ${TimeoutMin}m"
    } else { $exit = $p.ExitCode }
    # ---- always stop daemons ----
    Log "gradlew --stop"
    & cmd.exe /c "call gradlew.bat --stop >> `"$LogFile`" 2>&1"
  } finally { Pop-Location }
} catch {
  $reason = "$_"; Log "ERROR: $reason"
  if ($exit -eq -1) { $exit = 125 }
} finally {
  # parse test counts
  $tests = 0; $fail = 0; $skip = 0; $files = 0
  Get-ChildItem "$Root\work\$Repo\build\test-results" -Recurse -Filter 'TEST-*.xml' -ErrorAction SilentlyContinue | ForEach-Object {
    $files++
    $h = Get-Content $_.FullName -TotalCount 3 | Out-String
    if ($h -match 'tests="(\d+)"')    { $tests += [int]$Matches[1] }
    if ($h -match 'failures="(\d+)"') { $fail  += [int]$Matches[1] }
    if ($h -match 'errors="(\d+)"')   { $fail  += [int]$Matches[1] }
    if ($h -match 'skipped="(\d+)"')  { $skip  += [int]$Matches[1] }
  }
  $gt = ''
  if ($Tasks -match '(?:^|\s)(?:\S*:)?runGameTestServer(?:\s|$)') {
    # Deploy the canonical .ci/scripts verifier beside this runner (see README).
    # It is runner-owned so old/unmigrated refs receive the same completion policy.
    try {
      $gt = (& "$Node\node.exe" "$PSScriptRoot\verify-gametest.mjs" $LogFile 2>&1 | Out-String).Trim()
      if ($LASTEXITCODE -ne 0) { throw $gt }
    } catch {
      $gt = "$_"
      if ($exit -eq 0) { $exit = 126; $reason = "Invalid GameTest run: $gt" }
    }
  }
  $dur = [int]((Get-Date) - $started).TotalSeconds
  $status = if ($exit -eq 0) { 'PASS' } else { 'FAIL' }
  $lines = @($status, "job=$JobId", "repo=$Repo", "ref=$Ref", "sha=$sha", "tasks=$Tasks", "exit=$exit",
             "duration_s=$dur", "junit_files=$files", "tests=$tests", "failures=$fail", "skipped=$skip", "gametest=$gt", "note=$reason")
  Set-Content $ResultFile $lines -Encoding ascii
  Set-Content $StateFile 'done' -Encoding ascii
  Log "result $status exit=$exit duration=${dur}s"
  Remove-Item $ticket -Force -ErrorAction SilentlyContinue
  if ($haveLock) { Remove-Item $Lock -Recurse -Force -ErrorAction SilentlyContinue }
}
