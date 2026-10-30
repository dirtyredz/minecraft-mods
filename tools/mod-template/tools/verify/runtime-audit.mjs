import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import { compareIds, writeReport } from './id-engine.mjs';
const config = JSON.parse(readFileSync('.ci/verify.json', 'utf8'));
export const baselineSha1 = JSON.parse(readFileSync('.ci/port-provenance.json', 'utf8')).packBaseline.sha1;
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));

export function compare(baseline, candidate, allowance, migration = { entries: [] }) {
  if (baseline.schemaVersion !== 1 || candidate.schemaVersion !== 1) throw Error('Unsupported runtime dump schema');
  if (!Object.keys(baseline.registries ?? {}).length || !Object.keys(candidate.registries ?? {}).length)
    throw Error('Empty runtime registry inventory');
  if (allowance.date !== config.allowancePolicy.date || !allowance.ruling) throw Error('Missing owner ruling');
  const allowed = new Set();
  for (const [registry, ids] of Object.entries(allowance.registries)) for (const id of ids) {
    if (!new RegExp(config.allowancePolicy.idPattern).test(id)) throw Error(config.allowancePolicy.invalidIdMessage + id);
    if (!baseline.registries[registry]?.includes(id)) throw Error('Allow-list ID absent from baseline: ' + id);
    allowed.add(registry + '|' + id);
  }
  const migrationAllowed = new Map();
  for (const entry of migration.entries) {
    const { registry, id, date, reason, evidence } = entry;
    if (date !== config.allowancePolicy.date || !reason?.trim() || !evidence?.trim() || !migration.ruling)
      throw Error('Missing dated migration evidence: ' + id);
    if (config.allowancePolicy.forbiddenMigrationRegistries.includes(registry)) throw Error('Structure IDs cannot be waived: ' + id);
    if (!baseline.registries[registry]?.includes(id)) throw Error('Allow-list ID absent from baseline: ' + id);
    const key = registry + '|' + id;
    if (allowed.has(key) || migrationAllowed.has(key)) throw Error('Duplicate allowance: ' + key);
    migrationAllowed.set(key, entry);
  }
  const aliases = candidate.aliases ?? [];
  const badAliases = aliases.filter(a => a.verified !== true || !candidate.registries[a.registry]?.includes(a.to));
  const registries = {}, missing = [], allowedAbsences = [], aliased = [];
  let present = 0;
  for (const [registry, ids] of Object.entries(baseline.registries)) {
    if (!Array.isArray(ids) || ids.some(id => !id.startsWith(config.modId + ':'))) throw Error('Invalid baseline namespace: ' + registry);
    const after = candidate.registries[registry] ?? [];
    const resolution = compareIds(registry, new Set(ids), new Set(after),
      aliases.filter(a => a.verified).map(a => ({ kind: a.registry, from: a.from, to: a.to })),
      [...allowed].map(key => { const [kind, id] = key.split('|'); return { kind, id }; })
        .concat([...migrationAllowed.values()].map(a => ({ kind: a.registry, id: a.id }))));
    const rows = [];
    for (const id of ids) {
      const row = { registry, id };
      if (after.includes(id)) { present++; rows.push({ id, status: 'present' }); }
      else {
        const alias = resolution.remapped.find(a => a.from === id);
        if (alias) { aliased.push({ ...row, to: alias.to }); rows.push({ id, status: 'aliased', to: alias.to }); }
        else if (resolution.allowed.some(a => a.id === id) && allowed.has(registry + '|' + id)) { allowedAbsences.push(row); rows.push({ id, status: 'owner-allowed-myrmex' }); }
        else if (resolution.allowed.some(a => a.id === id) && migrationAllowed.has(registry + '|' + id)) {
          const entry = migrationAllowed.get(registry + '|' + id);
          allowedAbsences.push(entry); rows.push({ ...entry, status: 'owner-allowed-migration' });
        }
        else if (resolution.missing.includes(id)) { missing.push(row); rows.push({ id, status: 'missing' }); }
      }
    }
    registries[registry] = rows;
  }
  return { result: missing.length || badAliases.length ? 'FAIL' : 'PASS',
    method: 'Full live registry-key comparison and alias resolution; explicit dated Myrmex and evidence-backed migration allowances only.',
    ownerRuling: { date: allowance.date, text: allowance.ruling },
    migrationRuling: migration.ruling,
    counts: { present, aliased: aliased.length, allowedAbsences: allowedAbsences.length, missing: missing.length },
    aliases: aliased, allowedAbsences, missing, badAliases, registries };
}

export function audit(baselineDirectory, candidateDirectory, reportPath, allowPath = '.ci/myrmex-allowlist.json') {
  const beforePath = join(baselineDirectory, 'registry-dump.json'), afterPath = join(candidateDirectory, 'registry-dump.json');
  const beforeManifest = read(join(baselineDirectory, 'input-jars.json'));
  const baselineJar = beforeManifest.find(j => createHash('sha1').update(readFileSync(join(baselineDirectory, 'mods', j.file))).digest('hex') === baselineSha1);
  if (!baselineJar) throw Error('Runtime baseline does not contain the hash-pinned original jar');
  for (const directory of [baselineDirectory, candidateDirectory]) {
    const boot = read(join(directory, 'result.json'));
    if (boot.result !== 'PASS' || !boot.loaded || !boot.runtimeDump || boot.exitCode !== 0 || boot.timedOut)
      throw Error('Incomplete or failed runtime boot: ' + directory);
    for (const jar of read(join(directory, 'input-jars.json')))
      if (sha256(join(directory, 'mods', jar.file)) !== jar.sha256) throw Error('Runtime jar hash changed: ' + jar.file);
  }
  const report = compare(read(beforePath), read(afterPath), read(allowPath), read('.ci/migration-allowlist.json'));
  report.evidence = { baselineSha1, baselineDumpSha256: sha256(beforePath), candidateDumpSha256: sha256(afterPath),
    baselineJars: beforeManifest, candidateJars: read(join(candidateDirectory, 'input-jars.json')) };
  writeReport(reportPath, report);
  console.log(report.result + ': ' + JSON.stringify(report.counts));
  for (const row of report.missing) console.log('MISSING ' + row.registry + ' ' + row.id);
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [baseline, candidate, report, allowance] = process.argv.slice(2);
  if (!report) throw Error('Usage: node tools/mod-verify/verify-id-compatibility.mjs BASELINE_SERVER CANDIDATE_SERVER REPORT [ALLOWLIST]');
  if (audit(baseline, candidate, report, allowance).result !== 'PASS') process.exitCode = 1;
}
