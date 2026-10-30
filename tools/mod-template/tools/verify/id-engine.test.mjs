import test from 'node:test';
import assert from 'node:assert/strict';
import { compareInventories } from './id-engine.mjs';
test('aliases and allowances are exact registry pairs and require a real destination', () => {
  const before = new Map([['item', new Set(['mod:a','mod:b','mod:c'])], ['block', new Set(['mod:b'])]]);
  const after = new Map([['item', new Set(['mod:new'])]]);
  const aliases = [{kind:'item',from:'mod:a',to:'mod:new'}, {kind:'item',from:'mod:c',to:'mod:absent'}];
  const result = compareInventories(before, after, aliases, [{kind:'item',id:'mod:b'}]);
  assert.deepEqual(result.item.missing, ['mod:c']);
  assert.deepEqual(result.block.missing, ['mod:b']);
  assert.equal(result.item.remapped.length, 1);
});
test('new registry categories are retained in the report', () => {
  const result = compareInventories(new Map(), new Map([['new',new Set(['mod:b','mod:a'])]]));
  assert.deepEqual(result.new.candidate, ['mod:a','mod:b']);
});
