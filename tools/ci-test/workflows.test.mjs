import test from 'node:test';
import assert from 'node:assert/strict';
import {parseArgs, verifyPins, verifyWiring} from '../check-ci-workflows.mjs';

const sha = 'a'.repeat(40);

function wiringFixture() {
  const job = () => ({steps: [
    {uses: `actions/checkout@${sha}`, with: {'persist-credentials': false}},
    {uses: './.github/actions/setup-mod-build'}, {run: 'node .ci/scripts/verify.mjs'}
  ]});
  const ci = {jobs: {build: job()}};
  const releaseJob = () => { const j = job(); j.steps[1].with = {release: 'true'}; return j; };
  const release = {jobs: {verify: releaseJob(), gametest: releaseJob(), build: releaseJob(), publish: {
    needs: ['verify', 'gametest', 'build'], steps: [
      {uses: `actions/checkout@${sha}`},
      {uses: `actions/download-artifact@${sha}`, with: {
        'artifact-ids': '${{ needs.build.outputs.artifact-id }}', path: 'build/ci'}}
    ]
  }}};
  release.jobs.build.steps.push({id: 'upload', uses: `actions/upload-artifact@${sha}`,
    with: {path: 'build/ci/release.json\nbuild/ci/release/*'}});
  return [ci, release];
}

test('workflow wiring tolerates unrelated steps around required actions', () => {
  const [ci, release] = wiringFixture();
  for (const job of [ci.jobs.build, ...Object.values(release.jobs)]) {
    job.steps.unshift({run: 'echo preparing'});
    job.steps.push({run: 'echo finished'});
  }
  verifyWiring(ci, release);
});

test('workflow wiring rejects missing setup and incorrect artifact handoff', () => {
  const [ci, release] = wiringFixture();
  verifyWiring(ci, release);
  ci.jobs.build.steps.splice(1, 1);
  assert.throws(() => verifyWiring(ci, release));
  const [otherCi, otherRelease] = wiringFixture();
  otherRelease.jobs.publish.steps[1].with['artifact-ids'] = 'latest';
  assert.throws(() => verifyWiring(otherCi, otherRelease));
});

test('release jobs must enable the profile release-branch check', () => {
  for (const name of ['verify', 'gametest', 'build']) {
    const [ci, release] = wiringFixture();
    delete release.jobs[name].steps[1].with;
    assert.throws(() => verifyWiring(ci, release), /release branch/);
  }
});

test('online guard rejects the nonexistent full-SHA pin that offline syntax accepts', () => {
  assert.throws(() => verifyPins([`actions/setup-java@${sha}`], () => {
    throw Error('HTTP 404: Not Found');
  }), /actions\/setup-java@a{40}: HTTP 404: Not Found/);
});

test('online guard resolves repository commits once, including action subpaths', () => {
  const calls = [];
  assert.equal(verifyPins([`gradle/actions/setup-gradle@${sha}`, `gradle/actions/setup-gradle@${sha}`],
    (repo, pin) => { calls.push([repo, pin]); return pin; }), 1);
  assert.deepEqual(calls, [['gradle/actions', sha]]);
});

test('online guard fails closed on a different commit and API failures', () => {
  assert.throws(() => verifyPins([`actions/checkout@${sha}`], () => 'b'.repeat(40)), /does not match/);
  assert.throws(() => verifyPins([`actions/checkout@${sha}`], () => { throw Error('authentication failed'); }), /authentication failed/);
  assert.throws(() => verifyPins(['actions/checkout@v7'], () => sha));
});

test('CLI explains directory misuse and supports explicit and legacy module arguments', () => {
  assert.throws(() => parseArgs(['tools/mod-template']), /FILE, not a directory.*\nUsage:/);
  assert.deepEqual(parseArgs(['--online', '--yaml', 'yaml']), {online: true, yaml: 'yaml', help: false});
  assert.equal(parseArgs(['yaml', '--online']).online, true);
  assert.equal(parseArgs(['--help']).help, true);
  for (const args of [['--yaml'], ['--unknown'], ['yaml', 'extra']]) {
    assert.throws(() => parseArgs(args), /Usage:/);
  }
});
