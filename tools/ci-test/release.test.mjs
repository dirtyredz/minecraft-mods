import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepareAssets, releasePolicy, publishRelease, validateManifest } from '../mod-template/.ci/scripts/release.mjs';
import { verifyGameTest } from '../mod-template/.ci/scripts/verify-gametest.mjs';

const manifest = { modId: 'roundwood', name: 'Roundwood', version: '0.13.3', tag: 'v0.13.3',
  side: 'both', jarFilename: 'roundwood-1.20.1-0.13.3.jar', prerelease: true };
test('GameTest completion must be positive with no required failures', () => {
  for (const log of ['', 'BUILD SUCCESSFUL', 'All 0 required tests passed',
    'All 12 required tests passed\nAll 0 required tests passed', '0 required tests failed',
    'All 12 required tests passed\n1 required tests failed']) assert.throws(() => verifyGameTest(log));
  assert.equal(verifyGameTest('All 12 required tests passed').tests, 12);
  assert.equal(verifyGameTest('All 12 required tests passed\n1 optional tests failed').tests, 12);
});
test('GameTest command fails closed for missing logs and incomplete runs', () => {
  const script = fileURLToPath(new URL('../mod-template/.ci/scripts/verify-gametest.mjs', import.meta.url));
  const root = fs.mkdtempSync(path.resolve('.ci-fixture-'));
  try {
    const log = path.join(root, 'gametest.log');
    assert.equal(spawnSync(process.execPath, [script, log]).status, 1);
    fs.writeFileSync(log, 'BUILD SUCCESSFUL');
    assert.equal(spawnSync(process.execPath, [script, log]).status, 1);
    fs.writeFileSync(log, 'All 42 required tests passed');
    const result = spawnSync(process.execPath, [script, log], {encoding:'utf8'});
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), {tests:42, requiredFailures:0});
  } finally { fs.rmSync(root, {recursive:true, force:true}); }
});
test('reject unresolved or unsafe manifests', () => {
  for (const change of [{version:'${mod_version}'}, {tag:'v0.13.2'}, {prerelease:false},
    {side:'unknown'}, {jarFilename:'../other.jar'}, {modId:'../other'}, {name:''}]) {
    assert.throws(() => validateManifest({...manifest, ...change}));
  }
});
test('refuse unverified drafts/tags; numeric stable ordering never moves backward', () => {
  assert.throws(() => releasePolicy(manifest, [{tag_name: manifest.tag, draft:true}], []), /without matching tag/);
  assert.throws(() => releasePolicy(manifest, [], [{ref: 'refs/tags/' + manifest.tag}]), /built commit/);
  assert.equal(releasePolicy(manifest, [], []).latest, false);
  const stable = {...manifest, version:'1.10.0', tag:'v1.10.0', prerelease:false};
  const release = tag_name => ({tag_name, draft:false, prerelease:false});
  assert.equal(releasePolicy(stable, [release('v1.9.0')], []).latest, true);
  assert.equal(releasePolicy(stable, [release('v2.0.0')], []).latest, false);
  assert.throws(() => releasePolicy(stable, [release('unknown')], []), /Cannot order/);
  assert.equal(releasePolicy(stable, [{...release('unknown'), draft:true}], [{ref:'refs/tags/v1.10.0-extra'}]).latest, true);
  assert.equal(releasePolicy({...manifest, version:'2.0.0-rc.1', tag:'v2.0.0-rc.1'}, [], []).latest, false);
});
test('assets and publication readback fail closed before publish', () => {
  const root = fs.mkdtempSync(path.resolve('.ci-fixture-'));
  try {
    fs.mkdirSync(path.join(root, 'docs/releases'), {recursive:true});
    fs.writeFileSync(path.join(root, 'docs/releases/0.13.3.md'), 'Release notes');
    const dir = path.join(root, 'assets'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, manifest.jarFilename), 'jar bytes');
    prepareAssets(manifest, dir, root, 'https://github.com', 'owner/repo');
    assert.match(fs.readFileSync(path.join(dir, 'roundwood.pw.toml'), 'utf8'), /hash-format = "sha256"/);
    for (const scenario of ['corrupt', 'unexpected-assets', 'public-release', 'download-error', 'success']) {
      const calls = []; let lists = 0;
      const gh = (...args) => {
        calls.push(args);
        if (args.includes('--slurp')) return JSON.stringify(lists++ === 0 ? [[]] : [[{
          tag_name:manifest.tag, draft:scenario !== 'public-release', id:42,
          assets:(scenario === 'unexpected-assets' ? ['unexpected.jar'] : fs.readdirSync(dir)).map(name => ({name}))}]]);
        if (args.some(v => v.includes('matching-refs'))) return '[]';
        if (args[0] === 'release' && args[1] === 'download') {
          if (scenario === 'download-error') throw Error('Download failed');
          const dest = args[args.indexOf('--dir') + 1];
          for (const name of fs.readdirSync(dir)) fs.copyFileSync(path.join(dir,name), path.join(dest,name));
          if (scenario === 'corrupt') fs.writeFileSync(path.join(dest,manifest.jarFilename), 'changed');
        }
        return '';
      };
      const run = () => publishRelease(manifest, dir, root, 'owner/repo', 'a'.repeat(40), gh);
      const expectedErrors = {corrupt:/SHA-256 mismatch/, 'unexpected-assets':/asset set/,
        'public-release':/private draft/, 'download-error':/Download failed/};
      if (scenario === 'success') run(); else assert.throws(run, expectedErrors[scenario]);
      assert.equal(calls.some(args => args.includes('PATCH')), scenario === 'success');
      assert(!fs.readdirSync(root).some(name => name.startsWith('.release-readback-')), 'Readback scratch was not cleaned');
    }
    assert.throws(() => publishRelease(manifest, dir, root, 'owner/repo', 'a'.repeat(40), () => { throw Error('API failed'); }), /API failed/);
    fs.writeFileSync(path.join(root, 'docs/releases/0.13.3.md'), '');
    assert.throws(() => prepareAssets(manifest, dir, root, 'https://github.com', 'owner/repo'), /notes must be non-empty/);
  } finally { fs.rmSync(root, {recursive:true, force:true}); }
});

test('publish retries visibility and resumes only an identical private draft at the built commit', () => {
  const root = fs.mkdtempSync(path.resolve('.ci-fixture-'));
  const sha = 'a'.repeat(40);
  try {
    fs.mkdirSync(path.join(root, 'docs/releases'), {recursive:true});
    fs.writeFileSync(path.join(root, 'docs/releases/0.13.3.md'), 'Release notes');
    const dir = path.join(root, 'assets'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, manifest.jarFilename), 'jar bytes');
    prepareAssets(manifest, dir, root, 'https://github.com', 'owner/repo');
    const names = fs.readdirSync(dir);
    for (const scenario of ['delayed', 'timeout', 'resume', 'tag-only', 'wrong-sha',
      'public', 'duplicates', 'extra-asset', 'missing-asset', 'jar-mismatch', 'checksum-mismatch',
      'packwiz-mismatch', 'orphan-draft', 'annotated']) {
      const calls = [], sleeps = [];
      let lists = 0, created = false;
      const existingTag = !['delayed', 'timeout', 'orphan-draft'].includes(scenario);
      const release = {tag_name:manifest.tag, draft:scenario !== 'public', id:42,
        assets: names.map(name => ({name}))};
      if (scenario === 'extra-asset') release.assets.push({name:'extra.jar'});
      if (scenario === 'missing-asset') release.assets.pop();
      const gh = (...args) => {
        calls.push(args);
        if (args.includes('--slurp')) {
          lists++;
          if (scenario === 'timeout' || (scenario === 'delayed' && lists <= 4)
            || (scenario === 'tag-only' && !created)) return '[[]]';
          return JSON.stringify([scenario === 'duplicates' ? [release, {...release, id:43}] : [release]]);
        }
        if (args.some(v => v.includes('matching-refs'))) return JSON.stringify(existingTag
          ? [{ref:'refs/tags/' + manifest.tag, object:{type:scenario === 'annotated' ? 'tag' : 'commit',
            sha:scenario === 'wrong-sha' ? 'b'.repeat(40) : sha}}] : []);
        if (args.some(v => v.includes('/git/tags/'))) return JSON.stringify({object:{type:'commit', sha}});
        if (args[0] === 'release' && args[1] === 'create') created = true;
        if (args[0] === 'release' && args[1] === 'download') {
          const dest = args[args.indexOf('--dir') + 1];
          for (const name of names) fs.copyFileSync(path.join(dir, name), path.join(dest, name));
          const corrupt = {'jar-mismatch':manifest.jarFilename, 'checksum-mismatch':manifest.jarFilename + '.sha256',
            'packwiz-mismatch':'roundwood.pw.toml'}[scenario];
          if (corrupt) fs.writeFileSync(path.join(dest, corrupt), 'different bytes');
        }
        return '';
      };
      const run = () => publishRelease(manifest, dir, root, 'owner/repo', sha, gh, ms => sleeps.push(ms));
      const succeeds = ['delayed', 'resume', 'tag-only', 'annotated'].includes(scenario);
      const errors = {timeout:/private draft/, 'wrong-sha':/built commit/, public:/private draft/,
        duplicates:/private draft/, 'extra-asset':/asset set/, 'missing-asset':/asset set/,
        'jar-mismatch':/SHA-256 mismatch/, 'checksum-mismatch':/SHA-256 mismatch/,
        'packwiz-mismatch':/SHA-256 mismatch/, 'orphan-draft':/without.*tag/};
      if (succeeds) run(); else assert.throws(run, errors[scenario], scenario);
      assert.equal(calls.some(args => args.includes('PATCH')), succeeds, scenario);
      assert.equal(calls.some(args => args.includes('POST')), ['delayed', 'timeout'].includes(scenario), scenario);
      assert.equal(created, ['delayed', 'timeout', 'tag-only'].includes(scenario), scenario);
      assert.equal(sleeps.length, scenario === 'delayed' ? 3 : scenario === 'timeout' ? 9 : 0, scenario);
      assert(sleeps.every(ms => ms === 3000));
      assert(!fs.readdirSync(root).some(name => name.startsWith('.release-readback-')));
    }
  } finally { fs.rmSync(root, {recursive:true, force:true}); }
});
