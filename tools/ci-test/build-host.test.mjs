import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('build-host calls the shared verifier and converts false success into a failed result', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const dir = fs.mkdtempSync(path.join(root, '.ci-fixture-'));
  try {
    const source = fs.readFileSync(path.join(root, 'tools/build-host/run-suite.ps1'), 'utf8');
    // Execute the production result adapter without starting build-host's checkout/Gradle/queue machinery.
    const adapter = source.slice(source.indexOf("  $gt = ''"), source.indexOf('  $dur ='));
    assert(adapter.includes('verify-gametest.mjs'));
    fs.copyFileSync(path.join(root, 'tools/mod-template/.ci/scripts/verify-gametest.mjs'), path.join(dir, 'verify-gametest.mjs'));
    const quote = text => "'" + text.replaceAll("'", "''") + "'";
    const script = path.join(dir, 'adapter.ps1');
    fs.writeFileSync(script, `param([string]$Tasks, [int]$InitialExit = 0)
$ErrorActionPreference = 'Stop'
$Node = ${quote(path.dirname(process.execPath))}
$LogFile = Join-Path $PSScriptRoot 'gametest.log'
$exit = $InitialExit; $reason = ''
${adapter}
@{exit=$exit; gametest=$gt; reason=$reason} | ConvertTo-Json -Compress
`);
    for (const [log, tasks, initial, expected] of [
      ['All 9 required tests passed', 'test runGameTestServer', 0, 0],
      ['BUILD SUCCESSFUL', 'runGameTestServer', 0, 126],
      ['All 0 required tests passed', ':runGameTestServer', 0, 126],
      ['All 9 required tests passed\n1 required tests failed', 'runGameTestServer', 0, 126],
      ['All 9 required tests passed\n1 optional tests failed', 'runGameTestServer', 0, 0],
      ['', 'test build', 0, 0], ['', 'runGameTestServer', 124, 124],
    ]) {
      fs.writeFileSync(path.join(dir, 'gametest.log'), log);
      const result = spawnSync('powershell', ['-NoProfile', '-File', script, '-Tasks', tasks, '-InitialExit', String(initial)], {encoding:'utf8'});
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout).exit, expected, result.stdout);
    }
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
});

test('build-host rejects dot-segment and separator repo names and guards the world delete by canonical path', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const source = fs.readFileSync(path.join(root, 'tools/build-host/run-suite.ps1'), 'utf8');
  const check = source.split(/\r?\n/).find(line => line.includes('-notmatch') && line.includes('bad repo name'));
  assert(check, 'repo-name validation line missing');
  const modsDir = path.join(root, 'mods'); // absent in a linked worktree (mods are separate repos)
  const modNames = fs.existsSync(modsDir) ? fs.readdirSync(modsDir, {withFileTypes: true}).filter(e => e.isDirectory()).map(e => e.name)
    : ['CorgiKubeJSCompat', 'DankRecipeTransfer', 'FlatWorldFix', 'HerbalWitch', 'RedzCore', 'Roundwood'];
  const cases = [['..', false], ['.', false], ['a\..\..', false], ['a/b', false], ['a\b', false], ['a.b', false], ['', false], ['-x', false], ['Good_Mod-1', true],
    ...modNames.map(name => [name, true])];
  const quote = text => "'" + text.replaceAll("'", "''") + "'";
  const script = `$ErrorActionPreference = 'Stop'
$out = @()
foreach ($Repo in @(${cases.map(([name]) => quote(name)).join(',')})) {
  try { ${check}; $out += 'ok' } catch { $out += 'rejected' }
}
$out -join ','
`;
  const result = spawnSync('powershell', ['-NoProfile', '-Command', script], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(','), cases.map(([, ok]) => ok ? 'ok' : 'rejected'));
  assert(source.includes(String.raw`[System.IO.Path]::GetFullPath("$work\run\gametest\world")`));
  assert(source.includes('StartsWith($workRoot, [StringComparison]::OrdinalIgnoreCase)'));
});
