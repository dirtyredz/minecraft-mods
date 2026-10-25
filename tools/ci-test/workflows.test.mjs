import test from 'node:test';
import assert from 'node:assert/strict';
import {parseArgs, verifyPins} from '../check-ci-workflows.mjs';

const sha = 'a'.repeat(40);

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
