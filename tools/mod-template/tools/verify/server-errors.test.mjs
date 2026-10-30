import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyErrors as classify } from './server-errors.mjs';

const line = '[00:00:00] [worker/ERROR] [co.ia.ju.Jupiter/]: Failed to load config: ./config/jupiter.json';
const missing = `${line}\njava.nio.file.NoSuchFileException: ./config/jupiter.json\n`;
test('accepts only exact missing config followed by successful creation', () => {
  assert.deepEqual(classifyErrors(missing, '.', () => '{"version":1}'), { errors: [], firstBootConfigCreation: [line] });
  const windows = `${line}\njava.nio.file.NoSuchFileException: .\\config\\jupiter.json\n`;
  assert.deepEqual(classifyErrors(windows, '.', () => '{"version":1}').errors, []);
  for (const content of ['{}', 'null', '[]', 'broken'])
    assert.deepEqual(classifyErrors(missing, '.', () => content).errors, [line]);
  assert.deepEqual(classifyErrors(missing, '.', () => { throw Error('missing'); }).errors, [line]);
});
test('does not mask parse errors, other exceptions, paths or unrelated errors', () => {
  assert.deepEqual(classifyErrors(missing.replace('NoSuchFileException', 'AccessDeniedException'), '.', () => '{"v":1}').errors, [line]);
  const other = missing.replaceAll('config/jupiter.json', 'config/other.json');
  assert.equal(classifyErrors(other, '.', () => '{"v":1}').errors.length, 1);
  const recipe = '[main/ERROR] Parsing error loading recipe iceandfire:delight/ghost_cream';
  assert.deepEqual(classifyErrors(missing + recipe, '.', () => '{"v":1}').errors, [recipe]);
});

function classifyErrors(log, dir, read) { return classify(log, dir, read, ['config/jupiter.json', 'config/iceandfire/iaf-common.json']); }
