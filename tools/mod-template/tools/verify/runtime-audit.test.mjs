import test from 'node:test';
import assert from 'node:assert/strict';

import { compareRuntimeInventories } from './runtime-audit.mjs';

const dump = registries => ({ schemaVersion: 1, registries });

test('runtime comparison needs no allowance configuration', () => {
  const policy = { modId: 'example' };
  const before = dump({ 'minecraft:item': ['example:kept'] });
  assert.equal(compareRuntimeInventories(before, before, policy).result, 'PASS');
  assert.deepEqual(compareRuntimeInventories(before, dump({ 'minecraft:item': [] }), policy).counts,
    { present: 0, aliased: 0, allowedAbsences: 0, missing: 1 });
});

test('configured labels identify allowance rows and rulings', () => {
  const before = dump({ 'minecraft:item': ['example:retired'] });
  const policy = {
    modId: 'example',
    allowancePolicy: {
      date: '2026-10-30',
      idPattern: '^example:retired$',
      invalidIdMessage: 'Unexpected allowance: ',
      forbiddenMigrationRegistries: [],
    },
    allowances: [{
      label: 'retired-content',
      document: {
        date: '2026-10-30',
        ruling: 'Retire this exact ID.',
        registries: { 'minecraft:item': ['example:retired'] },
      },
    }],
  };
  const report = compareRuntimeInventories(before, dump({ 'minecraft:item': [] }), policy);
  assert.equal(report.result, 'PASS');
  assert.equal(report.registries['minecraft:item'][0].status, 'owner-allowed-retired-content');
  assert.deepEqual(report.allowanceRulings, [{ label: 'retired-content', date: '2026-10-30', text: 'Retire this exact ID.' }]);
});
