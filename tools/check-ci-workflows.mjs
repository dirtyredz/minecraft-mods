import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Supply an already-installed yaml module path when it is not on Node's module path. No downloads.
const yaml = createRequire(import.meta.url)(process.argv[2] || 'yaml');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'mod-template');
const read = rel => yaml.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const ci = read('.github/workflows/ci.yml'), release = read('.github/workflows/release.yml');
const setup = read('.github/actions/setup-mod-build/action.yml');
let pins = 0;
function inspect(value) {
  if (!value || typeof value !== 'object') return;
  if (typeof value.uses === 'string') {
    if (value.uses.startsWith('./')) assert(fs.existsSync(path.join(root, value.uses, 'action.yml')));
    else { assert.match(value.uses, /^[\w-]+\/[\w/.-]+@[0-9a-f]{40}$/); pins++; }
  }
  for (const child of Object.values(value)) inspect(child);
}
for (const doc of [ci, release, setup]) inspect(doc);
for (const job of [ci.jobs.build, release.jobs.verify, release.jobs.gametest, release.jobs.build]) {
  assert.match(job.steps[0].uses, /^actions\/checkout@/);
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.equal(job.steps[1].uses, './.github/actions/setup-mod-build');
}
for (const job of [ci.jobs.build, release.jobs.verify]) {
  assert(job.steps.some(step => step.run === 'node .ci/scripts/verify.mjs'));
}
assert.deepEqual(release.jobs.publish.needs, ['verify', 'gametest', 'build']);
assert.equal(release.jobs.publish.steps[1].with['artifact-ids'], '${{ needs.build.outputs.artifact-id }}');
assert.equal(release.jobs.publish.steps[1].with.path, 'build/ci');
assert.equal(release.jobs.build.steps.at(-1).with.path.trim(), 'build/ci/release.json\nbuild/ci/release/*');
assert.equal(setup.runs.using, 'composite');
console.log(`PASS workflow YAML, ${pins} full-SHA pins, setup/verify wiring and exact artifact handoff`);
