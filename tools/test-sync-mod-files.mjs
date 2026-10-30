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
    fs.mkdirSync(path.join(dir, '.ci'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'build.gradle'), '// fixture\n');
    fs.writeFileSync(path.join(dir, '.ci/mod.json'), JSON.stringify({modId: 'fixture'}));
    fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=1.20.1\nforge_version=47.4.10\nmod_version=1.0.0\n');
  }
  run('-Mod ' + quote(first), 0);
  assert(!fs.existsSync(path.join(second, 'gradlew')), 'Unselected mod was changed');
  run('-Mod ' + quote(first) + ' -Check', 0);
  for (const rel of ['gradle/gametest-world.gradle', 'gradle/test-world.gradle', 'gradle/release-manifest.gradle',
    '.ci/scripts/release.mjs', '.ci/scripts/verify.mjs', '.ci/scripts/verify-gametest.mjs',
    '.github/actions/setup-mod-build/action.yml', 'gradle/build-profile.gradle', '.ci/build-profiles.json',
    '.ci/scripts/build-profile.mjs']) {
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

  // A NeoForge 1.21.1 port: the profile selects the singular-path datapack and retires the plural Forge paths.
  const neo = path.join(scratch, 'neo mod'), forgePack = 'tools/test-world/datapack/';
  fs.mkdirSync(path.join(neo, '.ci'), {recursive: true});
  fs.writeFileSync(path.join(neo, 'build.gradle'), '// fixture\n');
  fs.writeFileSync(path.join(neo, '.ci/mod.json'), JSON.stringify({modId: 'fixture', profile: 'neoforge-1.21.1', releaseBranch: 'neoforge-1.21.1'}));
  fs.writeFileSync(path.join(neo, 'gradle.properties'), 'minecraft_version=1.21.1\nneo_version=21.1.265\nmod_version=1.0.0\n');
  const plural = ['data/minecraft/tags/functions/load.json', 'data/mod_test_world/functions/quiet.mcfunction'];
  const singular = ['data/minecraft/tags/function/load.json', 'data/mod_test_world/function/quiet.mcfunction',
    'pack.mcmeta', 'data/minecraft/dimension/overworld.json'];
  for (const rel of plural) {
    fs.mkdirSync(path.dirname(path.join(neo, forgePack, rel)), {recursive: true});
    fs.copyFileSync(path.join(root, forgePack, rel), path.join(neo, forgePack, rel));
  }
  const forgeBefore = fs.readFileSync(path.join(first, forgePack, 'pack.mcmeta'));
  const synced = run('-Mod ' + quote(neo), 0);
  for (const rel of plural) {
    assert(!fs.existsSync(path.join(neo, forgePack, rel)), 'Superseded Forge datapack file survived: ' + rel);
    assert(synced.includes('REMOVE neo mod/' + forgePack + rel));
  }
  for (const rel of singular) {
    assert.deepEqual(fs.readFileSync(path.join(neo, forgePack, rel)),
      fs.readFileSync(path.join(root, 'tools/test-world/datapacks/1.21.1', rel)), rel);
  }
  assert.match(fs.readFileSync(path.join(neo, forgePack, 'pack.mcmeta'), 'utf8'), /"pack_format":48/);
  assert.deepEqual(fs.readFileSync(path.join(neo, '.github/workflows/release.yml')),
    fs.readFileSync(path.join(first, '.github/workflows/release.yml')), 'Common files are profile-independent');
  run('-Mod ' + quote(neo) + ' -Check', 0);
  assert.deepEqual(fs.readFileSync(path.join(first, forgePack, 'pack.mcmeta')), forgeBefore, 'Forge datapack changed');
  for (const rel of plural) assert(fs.existsSync(path.join(first, forgePack, rel)), 'Forge plural path removed: ' + rel);
  run('-Mod ' + quote(first) + ' -Check', 0);
  fs.mkdirSync(path.dirname(path.join(neo, forgePack, plural[0])), {recursive: true});
  fs.writeFileSync(path.join(neo, forgePack, plural[0]), '{}');
  assert(run('-Mod ' + quote(neo) + ' -Check', 1).includes('STALE neo mod/' + forgePack + plural[0]));
  // Private forks receive verification only; ordinary Forge/NeoForge mods never do.
  assert(!fs.existsSync(path.join(first, 'tools/verify')));
  assert(!fs.existsSync(path.join(neo, 'tools/verify')));
  for (const modId of ['alexsmobs', 'alexscaves', 'iceandfire']) {
    const fork = path.join(scratch, modId);
    fs.mkdirSync(path.join(fork, '.ci'), { recursive: true });
    fs.writeFileSync(path.join(fork, 'build.gradle'), '// private build sentinel');
    fs.writeFileSync(path.join(fork, '.gitignore'), '# private ignore sentinel');
    fs.writeFileSync(path.join(fork, '.ci/mod.json'), JSON.stringify({ modId, profile: 'neoforge-1.21.1', publishing: false }));
    run('-Mod ' + quote(fork), 0);
    assert.equal(fs.readFileSync(path.join(fork, '.gitignore'), 'utf8'), '# private ignore sentinel');
    assert.equal(fs.readFileSync(path.join(fork, 'build.gradle'), 'utf8'), '// private build sentinel');
    assert(!fs.existsSync(path.join(fork, '.github')), 'Private fork received publishing workflows');
    for (const file of fs.readdirSync(path.join(root, 'tools/mod-template/tools/verify'))) {
      assert.deepEqual(fs.readFileSync(path.join(fork, 'tools/verify', file)), fs.readFileSync(path.join(root, 'tools/mod-template/tools/verify', file)));
    }
    run('-Mod ' + quote(fork) + ' -Check', 0);
    fs.appendFileSync(path.join(fork, 'tools/verify/id-engine.mjs'), '// drift');
    assert(run('-Mod ' + quote(fork) + ' -Check', 1).includes('DRIFT'));
    run('-Mod ' + quote(fork), 0);
    fs.unlinkSync(path.join(fork, 'tools/verify/jar-utils.mjs'));
    assert(run('-Mod ' + quote(fork) + ' -Check', 1).includes('DRIFT'));
  }
  fs.writeFileSync(path.join(neo, '.ci/mod.json'), JSON.stringify({profile: 'fabric-1.21.1'}));
  run('-Mod ' + quote(neo), 1);
  console.log('PASS sync: paths with spaces, selection isolation, explicit source roots, shared CI/world files, drift rejection, multi-target repair, invalid mod rejection, profile-selected datapacks, superseded-path removal, Forge datapack isolation, unknown profile rejection');
} finally {
  assert.equal(path.dirname(path.resolve(scratch)), root);
  assert(path.basename(scratch).startsWith('.sync-fixture-'));
  fs.rmSync(scratch, { recursive: true, force: true });
}
