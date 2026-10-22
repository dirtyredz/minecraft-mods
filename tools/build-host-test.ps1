<#
.SYNOPSIS
  Run a mod's long Gradle suite on the remote machine build-host (one job at a time, queued) instead of locally.
.EXAMPLE
  tools/build-host-test.ps1 -Mod Roundwood -Ref main -Tasks "test","runGameTestServer" -Wait
  tools/build-host-test.ps1 -Mod HerbalWitch -Ref my-branch -Tasks "test"        # prints the job id and returns
  tools/build-host-test.ps1 -Status Roundwood-main-20261022-101500               # check a job later
  tools/build-host-test.ps1 -Status <id> -TailLines 200
.NOTES
  Pushes the ref from the mod's local repo (or -Path, e.g. a worktree) to the bare repo on build-host over SSH
  (refs/ci/<ref>), then launches G:\mods-ci\run-suite.ps1 detached. Exit code: 0 PASS, 1 FAIL/error.
  Needs `ssh build-host` to work (key ~/.ssh/runner-box). See docs/GOTCHAS.md and G:\mods-ci\README.md on build-host.
#>
[CmdletBinding(DefaultParameterSetName = 'Run')]
param(
  [Parameter(ParameterSetName = 'Run', Mandatory)][ValidateSet('Roundwood', 'HerbalWitch')][string]$Mod,
  [Parameter(ParameterSetName = 'Run')][string]$Ref = 'HEAD',
  [Parameter(ParameterSetName = 'Run')][string[]]$Tasks = @('test'),
  [Parameter(ParameterSetName = 'Run')][string]$Path,
  [Parameter(ParameterSetName = 'Run')][switch]$Wait,
  [Parameter(ParameterSetName = 'Status', Mandatory)][string]$Status,
  [int]$PollSeconds = 20,
  [int]$TailLines = 60,
  [string]$SshHost = 'build-host'
)
$ErrorActionPreference = 'Stop'
$Ci = 'G:\mods-ci'

# Run PowerShell text on build-host. -EncodedCommand sidesteps every quoting layer (local PS, ssh, remote shell).
function Invoke-build-host([string]$Script) {
  $b64 = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Script))
  $out = & ssh -o BatchMode=yes -o ConnectTimeout=15 $SshHost "powershell -NoProfile -NonInteractive -EncodedCommand $b64" 2>$null
  if ($LASTEXITCODE -ne 0) { throw "ssh $SshHost failed (exit $LASTEXITCODE)" }
  $out
}

function Get-JobState([string]$Id) {
  if ($Id -notmatch '^[A-Za-z0-9_.-]+$') { throw "bad job id '$Id'" }
  $r = Invoke-build-host @"
`$f = '$Ci\logs\$Id'
if (Test-Path "`$f.result") { 'RESULT'; Get-Content "`$f.result" }
elseif (Test-Path "`$f.state") { 'STATE'; Get-Content "`$f.state" }
else { 'UNKNOWN' }
"@
  $r = @($r)
  [pscustomobject]@{ Kind = $r[0]; Lines = @($r | Select-Object -Skip 1) }
}

function Show-Job([string]$Id) {
  $s = Get-JobState $Id
  switch ($s.Kind) {
    'UNKNOWN' { Write-Host "job $Id : not found on build-host"; return 1 }
    'STATE'   { Write-Host "job $Id : $($s.Lines -join ' ')  (log: $Ci\logs\$Id.log)"; return 2 }
    'RESULT'  {
      Write-Host ($s.Lines -join "`n")
      Write-Host "---- last $TailLines log lines ($Ci\logs\$Id.log) ----"
      Invoke-build-host "Get-Content '$Ci\logs\$Id.log' -Tail $TailLines" | Write-Host
      return $(if ($s.Lines[0] -eq 'PASS') { 0 } else { 1 })
    }
  }
}

if ($PSCmdlet.ParameterSetName -eq 'Status') {
  $rc = Show-Job $Status
  exit $(if ($rc -eq 2) { 0 } else { $rc })
}

# ---- locate the local repo and resolve the ref ----
$repoRoot = Split-Path $PSScriptRoot -Parent
if (-not $Path) { $Path = Join-Path $repoRoot "mods\$Mod" }
if (-not (Test-Path $Path)) { throw "local repo/worktree not found: $Path" }
$sha = (& git -C $Path rev-parse --verify --quiet "$Ref^{commit}")
if ($LASTEXITCODE -ne 0 -or -not $sha) { throw "cannot resolve '$Ref' in $Path" }
$sha = "$sha".Trim()
$short = if ($Ref -eq 'HEAD') { $sha.Substring(0, 10) } else { $Ref }
$ciRef = ($short -replace '[^A-Za-z0-9_./-]', '-') -replace '\.\.', '-'
$dirty = (& git -C $Path status --porcelain)
if ($dirty) { Write-Warning "uncommitted changes in $Path are NOT tested; only commit $($sha.Substring(0,10)) is." }

# ---- push to the build-host bare repo over SSH ----
Write-Host "pushing $($sha.Substring(0,10)) ($Ref) -> build-host:$Mod.git refs/ci/$ciRef"
& git -C $Path push --quiet --force --no-verify --receive-pack="git receive-pack" "${SshHost}:G:/mods-ci/repos/$Mod.git" "${sha}:refs/ci/$ciRef"
if ($LASTEXITCODE -ne 0) { throw "git push to build-host failed (exit $LASTEXITCODE)" }

# ---- launch detached ----
$taskText = ($Tasks -join ' ') -replace "'", ''
$out = Invoke-build-host "& '$Ci\run-suite.ps1' -Repo '$Mod' -Ref '$ciRef' -Tasks '$taskText' -Detach"
$jobLine = @($out) | Where-Object { $_ -like 'JOB=*' } | Select-Object -First 1
if (-not $jobLine) { throw "launch failed: $($out -join ' | ')" }
$id = $jobLine.Substring(4).Trim()
Write-Host "job id : $id"
Write-Host "log    : $Ci\logs\$id.log   (on build-host)"
Write-Host "status : tools/build-host-test.ps1 -Status $id"
if (-not $Wait) { return }

# ---- poll until the .result appears ----
$t0 = Get-Date; $last = ''
while ($true) {
  $s = Get-JobState $id
  if ($s.Kind -eq 'RESULT') { break }
  $line = "{0:mm\:ss} {1}" -f ((Get-Date) - $t0), ($s.Lines -join ' ')
  if ($line.Substring(6) -ne $last) { Write-Host $line; $last = $line.Substring(6) }
  Start-Sleep -Seconds $PollSeconds
}
$rc = Show-Job $id
exit $rc


