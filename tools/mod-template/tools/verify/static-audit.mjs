import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { inventory } from './static-inventory.mjs';
import { compareInventories, writeReport } from './id-engine.mjs';
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const hash = (p, algorithm = 'sha256') => createHash(algorithm).update(readFileSync(p)).digest('hex');
export function runStaticAudit(rules, baseline, candidate, reportPath, pack) {
  const config = read('.ci/verify.json');
  if (hash(baseline, 'sha1') !== read('.ci/port-provenance.json').packBaseline.sha1) throw Error('Baseline SHA-1 mismatch');
  const before = inventory(baseline, config, rules.registrations);
  const after = resolve(baseline) === resolve(candidate) ? before : inventory(candidate, config, rules.registrations);
  if (config.registryOwnerExclusions) {
    const covered = new Set(Object.values(config.classes).map(cls => (config.prefix + cls).replaceAll('.', '/') + '.class'));
    for (const [name, bytes] of before.entries) {
      if (name.endsWith('.class') && bytes().includes(Buffer.from('registries/DeferredRegister')) &&
          !covered.has(name) && !config.registryOwnerExclusions.includes(name)) throw Error('Unclassified baseline registry owner: ' + name);
    }
  }
  const categories = compareInventories(before.ids, after.ids, read('.ci/id-remaps.json'));
  const references = rules.packReferences(resolve(pack), after.ids);
  const result = { result: Object.values(categories).some(c => c.missing.length) || references.some(r => !r.present) ? 'FAIL' : 'PASS',
    baseline: { path: resolve(baseline), sha256: hash(baseline) }, candidate: { path: resolve(candidate), sha256: hash(candidate) },
    method: 'Packaged data and static javap registration adapter; packaging is a separate verify-jar gate.', categories, references };
  writeReport(reportPath, result);
  console.log(JSON.stringify({ result: result.result, categories: Object.keys(categories).length,
    missing: Object.values(categories).flatMap(c => c.missing), references: references.length, missingReferences: references.filter(r => !r.present) }));
  return result.result === 'PASS';
}
