import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkGradleProperties, checkReleaseBranch, ciOutputs, loadProfiles, releaseIdentity, resolveProfile }
  from '../mod-template/.ci/scripts/build-profile.mjs';

const table = loadProfiles();
const forgeProperties = 'minecraft_version=1.20.1\nforge_version=47.4.10\n';
const neoProperties = 'minecraft_version=1.21.1\nneo_version=21.1.265\n';

test('absent profile keeps every Forge 1.20.1 default: Java 17, reobfJar, mods.toml, mod:forge packs, legacy v<version>', () => {
  const forge = resolveProfile({modId: 'roundwood'}, table);
  assert.equal(forge.name, 'forge-1.20.1');
  assert.deepEqual([forge.java, forge.archiveTask, forge.metadata, forge.testDatapack, forge.releaseBranch],
    [17, 'reobfJar', 'META-INF/mods.toml', 'tools/test-world/datapack', 'main']);
  assert.deepEqual(forge.modDataPacks, ['mod:forge', 'mod:{modId}']);
  assert.deepEqual(forge.supersededDatapackFiles, []);
  assert.deepEqual(releaseIdentity(forge, 'roundwood', '0.13.3'), {tag: 'v0.13.3', jarFilename: 'roundwood-1.20.1-0.13.3.jar'});
  assert.deepEqual(ciOutputs(forge, 'main'), {profile: 'forge-1.20.1', java: '17', 'release-branch': 'main', 'cache-write': 'true'});
  assert.equal(ciOutputs(forge, 'feature/x')['cache-write'], 'false');
  checkGradleProperties(forge, forgeProperties);
});

test('NeoForge 1.21.1 uses Java 21, the plain jar, neoforge.mods.toml and loader-qualified identities', () => {
  const neo = resolveProfile({profile: 'neoforge-1.21.1', releaseBranch: 'neoforge-1.21.1'}, table);
  assert.deepEqual([neo.java, neo.archiveTask, neo.metadata], [21, 'jar', 'META-INF/neoforge.mods.toml']);
  // NeoForge 21.1 serves non-pack mods' data through one combined "mod_data" pack (ResourcePackLoader.MOD_DATA_ID).
  assert.deepEqual(neo.modDataPacks, ['mod_data']);
  assert.deepEqual(neo.forbiddenMetadata, ['META-INF/mods.toml']);
  assert.equal(neo.repositoryLatest, false); // released from a non-main branch
  assert.deepEqual(releaseIdentity(neo, 'dank_recipe_transfer', '0.2.0'),
    {tag: 'neoforge-1.21.1-v0.2.0', jarFilename: 'dank_recipe_transfer-1.21.1-neoforge-0.2.0.jar'});
  assert.deepEqual(ciOutputs(neo, 'neoforge-1.21.1'), {profile: 'neoforge-1.21.1', java: '21',
    'release-branch': 'neoforge-1.21.1', 'cache-write': 'true'});
  checkGradleProperties(neo, neoProperties);
});

test('NeoForge as the main line (post-cutover) is the repository latest and releases from main', () => {
  const main = resolveProfile({profile: 'neoforge-1.21.1', releaseBranch: 'main'}, table);
  assert.equal(main.repositoryLatest, true);
  assert.equal(main.identity, 'qualified');
  assert.deepEqual(ciOutputs(main, 'main'), {profile: 'neoforge-1.21.1', java: '21', 'release-branch': 'main', 'cache-write': 'true'});
  checkReleaseBranch(main, 'main');
  assert.throws(() => checkReleaseBranch(main, 'forge-1.20.1'), /only from main/);
  // The frozen Forge line keeps its historical v<version> tags when released from its own branch.
  const frozen = resolveProfile({releaseBranch: 'forge-1.20.1'}, table);
  assert.equal(releaseIdentity(frozen, 'roundwood', '0.13.3').tag, 'v0.13.3');
  assert.equal(frozen.repositoryLatest, false);
  // An unmigrated mod (default Forge profile on main) stays the repository's latest.
  assert.equal(resolveProfile({}, table).repositoryLatest, true);
  assert.equal(ciOutputs(frozen, 'forge-1.20.1')['cache-write'], 'true');
});

test('inconsistent Minecraft, loader and branch declarations are rejected', () => {
  const neo = resolveProfile({profile: 'neoforge-1.21.1', releaseBranch: 'neoforge-1.21.1'}, table);
  const forge = resolveProfile({}, table);
  assert.throws(() => checkGradleProperties(neo, forgeProperties), /does not match/);
  assert.throws(() => checkGradleProperties(forge, neoProperties), /does not match/);
  assert.throws(() => checkGradleProperties(neo, 'minecraft_version=1.21.1\n'), /requires neo_version/);
  assert.throws(() => checkGradleProperties(neo, neoProperties + 'forge_version=47.4.10\n'), /conflicts/);
  assert.throws(() => resolveProfile({profile: 'fabric-1.21.1'}, table), /Unknown build profile/);
  assert.throws(() => resolveProfile({profile: 42}, table), /Unknown build profile/);
  assert.throws(() => resolveProfile({profile: 'neoforge-1.21.1'}, table), /own releaseBranch/);
  assert.throws(() => resolveProfile({releaseBranch: '../main'}, table), /Invalid releaseBranch/);
  checkReleaseBranch(neo, 'neoforge-1.21.1');
  checkReleaseBranch(forge, 'main');
  assert.throws(() => checkReleaseBranch(neo, 'main'), /only from neoforge-1.21.1/);
  assert.throws(() => checkReleaseBranch(forge, 'neoforge-1.21.1'), /only from main/);
  assert.throws(() => checkReleaseBranch(forge, undefined), /\(none\)/);
});

test('profile table rejects mismatched names, loaders and final archive tasks', () => {
  const root = fs.mkdtempSync(path.resolve('.ci-fixture-'));
  try {
    const write = (mutate) => {
      const copy = structuredClone(table); mutate(copy);
      const file = path.join(root, 'profiles.json'); fs.writeFileSync(file, JSON.stringify(copy)); return file;
    };
    assert.throws(() => loadProfiles(write(t => { t.profiles['neoforge-1.21.1'].archiveTask = 'reobfJar'; })), /archive/);
    assert.throws(() => loadProfiles(write(t => { t.profiles['forge-1.20.1'].minecraft = '1.21.1'; })), /<loader>-<minecraft>/);
    assert.throws(() => loadProfiles(write(t => { t.profiles['forge-1.20.1'].modDataPacks = []; })), /datapack/);
    assert.throws(() => loadProfiles(write(t => { t.default = 'missing'; })), /Invalid build profile table/);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('each profile datapack exists with the loader-appropriate function directories', () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  for (const profile of Object.values(table.profiles)) {
    const pack = path.join(repo, profile.testDatapack);
    const format = JSON.parse(fs.readFileSync(path.join(pack, 'pack.mcmeta'), 'utf8')).pack.pack_format;
    const singular = profile.minecraft !== '1.20.1';
    assert.equal(format, singular ? 48 : 15, profile.testDatapack);
    assert(fs.existsSync(path.join(pack, singular ? 'data/minecraft/tags/function/load.json' : 'data/minecraft/tags/functions/load.json')));
    assert(fs.existsSync(path.join(pack, singular ? 'data/mod_test_world/function/quiet.mcfunction' : 'data/mod_test_world/functions/quiet.mcfunction')));
    for (const superseded of profile.supersededDatapackFiles) assert(!fs.existsSync(path.join(pack, superseded)), superseded);
  }
});

test('the profile CLI validates the mod and writes GitHub outputs', () => {
  const script = fileURLToPath(new URL('../mod-template/.ci/scripts/build-profile.mjs', import.meta.url));
  const root = fs.mkdtempSync(path.resolve('.ci-fixture-'));
  try {
    fs.mkdirSync(path.join(root, '.ci'));
    fs.writeFileSync(path.join(root, '.ci/mod.json'), JSON.stringify({modId: 'fixture', profile: 'neoforge-1.21.1', releaseBranch: 'neoforge-1.21.1'}));
    fs.writeFileSync(path.join(root, 'gradle.properties'), neoProperties + 'mod_version=1.2.3\n');
    const output = path.join(root, 'github-output');
    const run = (args, ref) => spawnSync(process.execPath, [script, ...args],
      {cwd: root, encoding: 'utf8', env: {...process.env, GITHUB_REF_NAME: ref, GITHUB_OUTPUT: output}});
    assert.equal(run(['outputs'], 'feature').status, 0);
    assert.match(fs.readFileSync(output, 'utf8'), /^java=21$/m);
    assert.match(fs.readFileSync(output, 'utf8'), /^cache-write=false$/m);
    assert.equal(run(['check-release-branch'], 'neoforge-1.21.1').status, 0);
    assert.equal(run(['check-release-branch'], 'main').status, 1);
    const resolved = run(['resolve', root], 'feature');
    assert.equal(resolved.status, 0, resolved.stderr);
    assert.deepEqual(JSON.parse(resolved.stdout), {
      profile: resolveProfile({profile: 'neoforge-1.21.1', releaseBranch: 'neoforge-1.21.1'}, table),
      identity: {tag: 'neoforge-1.21.1-v1.2.3', jarFilename: 'fixture-1.21.1-neoforge-1.2.3.jar'}
    });
    fs.writeFileSync(path.join(root, 'gradle.properties'), forgeProperties);
    assert.equal(run(['outputs'], 'neoforge-1.21.1').status, 1);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});
