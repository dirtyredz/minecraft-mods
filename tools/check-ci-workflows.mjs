import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const usage = 'Usage: node tools/check-ci-workflows.mjs [--online] [--yaml <installed-yaml-module-file>]\nChecks tools/mod-template; a workflow directory is not an argument. No modules are downloaded.';

export function parseArgs(args) {
  const options = {online: false, yaml: 'yaml', help: false};
  let suppliedYaml = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--online') options.online = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else {
      const module = arg === '--yaml' ? args[++i] : arg;
      if (!module || module.startsWith('-') || suppliedYaml) throw Error(usage);
      if (fs.existsSync(module) && fs.statSync(module).isDirectory()) {
        throw Error('Expected the yaml module entry FILE, not a directory: ' + module + '\n' + usage);
      }
      options.yaml = module;
      suppliedYaml = true;
    }
  }
  return options;
}

export function resolveCommit(repo, sha) {
  return execFileSync('gh', ['api', 'repos/' + repo + '/commits/' + sha, '--jq', '.sha'],
    {encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe']}).trim();
}

export function verifyPins(pins, resolver = resolveCommit) {
  const checked = new Set();
  for (const pin of pins) {
    assert.match(pin, /^[\w-]+\/[\w/.-]+@[0-9a-f]{40}$/);
    const [action, sha] = pin.split('@');
    const repo = action.split('/').slice(0, 2).join('/');
    const key = repo + '@' + sha;
    if (checked.has(key)) continue;
    try {
      assert.equal(resolver(repo, sha), sha, 'Resolved commit does not match pin');
    } catch (error) {
      throw Error('Cannot verify pinned commit ' + key + ': ' + (error.stderr?.toString().trim() || error.message));
    }
    checked.add(key);
  }
  return checked.size;
}

export function verifyWiring(ci, release) {
  for (const job of [ci.jobs.build, release.jobs.verify, release.jobs.gametest, release.jobs.build]) {
    const checkout = job.steps.find(step => step.uses?.startsWith('actions/checkout@'));
    const setup = job.steps.find(step => step.uses === './.github/actions/setup-mod-build');
    assert(checkout, 'Missing checkout action');
    assert(setup, 'Missing setup-mod-build action');
    assert.equal(checkout.with['persist-credentials'], false);
    assert(job.steps.indexOf(checkout) < job.steps.indexOf(setup), 'Checkout must precede local setup');
  }
  // Release jobs must refuse a branch other than the build profile's release branch.
  for (const job of [release.jobs.verify, release.jobs.gametest, release.jobs.build]) {
    const setup = job.steps.find(step => step.uses === './.github/actions/setup-mod-build');
    assert.equal(setup.with?.release, 'true', 'Release jobs must check the profile release branch');
  }
  for (const job of [ci.jobs.build, release.jobs.verify]) {
    assert(job.steps.some(step => step.run === 'node .ci/scripts/verify.mjs'));
  }
  assert.deepEqual(release.jobs.publish.needs, ['verify', 'gametest', 'build']);
  const download = release.jobs.publish.steps.find(step => step.uses?.startsWith('actions/download-artifact@'));
  const upload = release.jobs.build.steps.find(step => step.id === 'upload');
  assert(download, 'Missing release artifact download');
  assert(upload, 'Missing release artifact upload');
  assert.match(upload.uses, /^actions\/upload-artifact@/);
  assert.equal(download.with['artifact-ids'], '${{ needs.build.outputs.artifact-id }}');
  assert.equal(download.with.path, 'build/ci');
  assert.equal(upload.with.path.trim(), 'build/ci/release.json\nbuild/ci/release/*');
}

export function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  if (options.help) { console.log(usage); return; }
  let yaml;
  try {
    yaml = createRequire(import.meta.url)(options.yaml);
    assert.equal(typeof yaml.parse, 'function');
  } catch (error) { throw Error('Cannot load yaml parser: ' + error.message + '\n' + usage); }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'mod-template');
  const read = rel => yaml.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
  const ci = read('.github/workflows/ci.yml'), release = read('.github/workflows/release.yml');
  const setup = read('.github/actions/setup-mod-build/action.yml');
  const pins = [];
  function inspect(value) {
    if (!value || typeof value !== 'object') return;
    if (typeof value.uses === 'string') {
      if (value.uses.startsWith('./')) assert(fs.existsSync(path.join(root, value.uses, 'action.yml')));
      else { assert.match(value.uses, /^[\w-]+\/[\w/.-]+@[0-9a-f]{40}$/); pins.push(value.uses); }
    }
    for (const child of Object.values(value)) inspect(child);
  }
  for (const doc of [ci, release, setup]) inspect(doc);
  verifyWiring(ci, release);
  assert.equal(setup.runs.using, 'composite');
  console.log(`PASS workflow YAML, ${pins.length} full-SHA pins, setup/verify wiring and exact artifact handoff`);

  if (options.online) console.log(`PASS online resolution of ${verifyPins(pins)} unique pinned commits`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
