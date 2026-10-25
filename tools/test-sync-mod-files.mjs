import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// Run from any directory; all disposable fixtures stay in this checkout.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(root, '.sync-fixture-'));
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const sync = path.join(root, 'tools/sync-mod-files.ps1');
function run(args, status) {
  const code = '& ' + quote(sync) + ' ' + args + '; exit $LASTEXITCODE';
  const result = spawnSync('powershell', ['-NoProfile', '-EncodedCommand',
    Buffer.from(code, 'utf16le').toString('base64')], { encoding: 'utf8' });
  assert.equal(result.status, status, result.stdout + result.stderr);
  return result.stdout;
}
try {
  const first = path.join(scratch, 'mod a'), second = path.join(scratch, 'mod b');
  for (const dir of [first, second]) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'build.gradle'), '// fixture\n');
  }
  run('-Mod ' + quote(first), 0);
  assert(!fs.existsSync(path.join(second, 'gradlew')), 'Unselected mod was changed');
  run('-Mod ' + quote(first) + ' -Check', 0);
  for (const rel of ['gradle/gametest-world.gradle', 'gradle/test-world.gradle',
    '.ci/scripts/release.mjs', '.ci/scripts/verify.mjs', '.ci/scripts/verify-gametest.mjs',
    '.github/actions/setup-mod-build/action.yml']) {
    assert.deepEqual(fs.readFileSync(path.join(first, rel)), fs.readFileSync(path.join(root, 'tools/mod-template', rel)));
  }
  const pack = 'tools/test-world/datapack/data/minecraft/dimension/overworld.json';
  assert.deepEqual(fs.readFileSync(path.join(first, pack)), fs.readFileSync(path.join(root, pack)));
  fs.appendFileSync(path.join(first, pack), '\n');
  assert(run('-Mod ' + quote(first) + ' -Check', 1).includes('DRIFT mod a/' + pack));
  run('-Mod ' + quote(first), 0);
  fs.appendFileSync(path.join(first, '.gitignore'), '# drift\n');
  assert(run('-Mod ' + quote(first) + ' -Check', 1).includes('DRIFT'));
  run('-Mod @(' + [first, second].map(quote).join(',') + ')', 0);
  run('-Mod @(' + [first, second].map(quote).join(',') + ') -Check', 0);
  assert.equal(fs.readFileSync(path.join(first, '.github/workflows/release.yml'), 'utf8'),
    fs.readFileSync(path.join(second, '.github/workflows/release.yml'), 'utf8'));
  run('-Mod ' + quote(scratch), 1);
  console.log('PASS sync: paths with spaces, selection isolation, explicit source roots, shared CI/world files, drift rejection, multi-target repair, invalid mod rejection');
} finally {
  assert.equal(path.dirname(path.resolve(scratch)), root);
  assert(path.basename(scratch).startsWith('.sync-fixture-'));
  fs.rmSync(scratch, { recursive: true, force: true });
}
