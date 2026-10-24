# Fast parser and safety checks; no server, instance writes or external test framework.
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
foreach ($file in Get-ChildItem -LiteralPath $root -Filter '*.ps1') {
    $tokens=$null; $errors=$null
    $ast=[Management.Automation.Language.Parser]::ParseFile($file.FullName,[ref]$tokens,[ref]$errors)
    if ($errors) { throw ($errors | Out-String) }
    if ($file.Name -eq 'New-TestWorld.ps1') { $installer=$ast }
}
# Import only the pure safety function; do not execute the generation entry point.
$definition=$installer.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Test-InstanceClosed'},$true)
Invoke-Expression $definition.Extent.Text
$script:processes=@()
function Get-CimInstance { param($ClassName) return $script:processes }
$target='~/MultiMC/instances/Roundwood Test'
if (!(Test-InstanceClosed $target)) { throw 'Closed instance rejected' }
$script:processes=@([pscustomobject]@{Name='MultiMC.exe';CommandLine='MultiMC.exe'})
if (Test-InstanceClosed $target) { throw 'Open launcher accepted' }
$script:processes=@([pscustomobject]@{Name='javaw.exe';CommandLine='javaw --gameDir ~\MultiMC\instances\Roundwood Test\.minecraft'})
if (Test-InstanceClosed $target) { throw 'Running target accepted' }
$script:processes=@([pscustomobject]@{Name='java.exe';CommandLine='java --gameDir ~/MultiMC/instances/Herbal Witch Dev/.minecraft'})
if (!(Test-InstanceClosed $target)) { throw 'Different instance falsely matched' }
$script:processes=@([pscustomobject]@{Name='java.exe';CommandLine=$null})
if (Test-InstanceClosed $target) { throw 'Unreadable game command line accepted' }
. (Join-Path $root 'Offline-Forge.ps1')
$script:processes=@([pscustomobject]@{ProcessId=123;Name='java.exe';CommandLine='java org.jetbrains.kotlin.daemon.KotlinCompileDaemon --daemon-autoshutdownIdleSeconds=7200'})
function Start-Sleep { param($Seconds) throw 'Idle compiler daemon blocked the build slot' }
Wait-BuildSlot
$script:processes+=@([pscustomobject]@{ProcessId=124;Name='java.exe';CommandLine='java org.gradle.wrapper.GradleWrapperMain assembleDebug'})
$blocked=$false
try { Wait-BuildSlot } catch { $blocked=$_.Exception.Message -eq 'Idle compiler daemon blocked the build slot' }
if (!$blocked) { throw 'Active build wrapper did not block the server slot' }
Write-Host 'PASS: PowerShell parse and launcher/instance safety checks'
