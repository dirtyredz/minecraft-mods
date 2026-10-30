import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { compareIds, writeReport } from './id-engine.mjs';

const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const allowanceKey = (registry, id) => registry + '|' + id;

function resolveAllowances(baseline, policy) {
  const rules = policy.allowancePolicy ?? {};
  const resolved = new Map();
  const rulings = [];
  const labels = new Set();
  for (const source of policy.allowances ?? []) {
    const { label, document } = source;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(label ?? '')) throw Error('Invalid allowance label: ' + label);
    if (labels.has(label)) throw Error('Duplicate allowance label: ' + label);
    labels.add(label);
    if (!document?.ruling?.trim()) throw Error('Missing owner ruling for allowance: ' + label);
    const hasRegistries = document.registries && typeof document.registries === 'object';
    const hasEntries = Array.isArray(document.entries);
    if (hasRegistries === hasEntries) throw Error('Allowance must define exactly one of registries or entries: ' + label);
    rulings.push({ label, date: document.date ?? rules.date, text: document.ruling });

    if (hasRegistries) {
      if (rules.date && document.date !== rules.date) throw Error('Missing dated owner ruling for allowance: ' + label);
      for (const [registry, ids] of Object.entries(document.registries)) {
        if (!Array.isArray(ids)) throw Error('Allowance registry must contain an ID list: ' + registry);
        for (const id of ids) {
          if (rules.idPattern && !new RegExp(rules.idPattern).test(id))
            throw Error((rules.invalidIdMessage ?? 'Invalid allowed ID: ') + id);
          if (!baseline.registries[registry]?.includes(id)) throw Error('Allow-list ID absent from baseline: ' + id);
          const key = allowanceKey(registry, id);
          if (resolved.has(key)) throw Error('Duplicate allowance: ' + key);
          resolved.set(key, { label, row: { registry, id } });
        }
      }
    } else {
      for (const entry of document.entries) {
        const { registry, id, date, reason, evidence } = entry;
        if ((rules.date && date !== rules.date) || !reason?.trim() || !evidence?.trim())
          throw Error('Missing dated allowance evidence: ' + id);
        if ((rules.forbiddenMigrationRegistries ?? []).includes(registry))
          throw Error((rules.forbiddenRegistryMessage ?? 'Registry cannot be waived: ') + id);
        if (!baseline.registries[registry]?.includes(id)) throw Error('Allow-list ID absent from baseline: ' + id);
        const key = allowanceKey(registry, id);
        if (resolved.has(key)) throw Error('Duplicate allowance: ' + key);
        resolved.set(key, { label, row: entry });
      }
    }
  }
  return { resolved, rulings };
}

export function compareRuntimeInventories(baseline, candidate, policy) {
  if (baseline.schemaVersion !== 1 || candidate.schemaVersion !== 1) throw Error('Unsupported runtime dump schema');
  if (!Object.keys(baseline.registries ?? {}).length || !Object.keys(candidate.registries ?? {}).length)
    throw Error('Empty runtime registry inventory');
  if (!policy?.modId?.trim()) throw Error('Missing runtime audit mod ID');
  const { resolved: allowances, rulings: allowanceRulings } = resolveAllowances(baseline, policy);
  const aliases = candidate.aliases ?? [];
  const badAliases = aliases.filter(a => a.verified !== true || !candidate.registries[a.registry]?.includes(a.to));
  const registries = {}, missing = [], allowedAbsences = [], aliased = [];
  let present = 0;
  for (const [registry, ids] of Object.entries(baseline.registries)) {
    if (!Array.isArray(ids) || ids.some(id => !id.startsWith(policy.modId + ':'))) throw Error('Invalid baseline namespace: ' + registry);
    const after = candidate.registries[registry] ?? [];
    const resolution = compareIds(registry, new Set(ids), new Set(after),
      aliases.filter(a => a.verified).map(a => ({ kind: a.registry, from: a.from, to: a.to })),
      [...allowances.values()].map(a => ({ kind: a.row.registry, id: a.row.id })));
    const rows = [];
    for (const id of ids) {
      const row = { registry, id };
      if (after.includes(id)) { present++; rows.push({ id, status: 'present' }); }
      else {
        const alias = resolution.remapped.find(a => a.from === id);
        const allowance = allowances.get(allowanceKey(registry, id));
        if (alias) { aliased.push({ ...row, to: alias.to }); rows.push({ id, status: 'aliased', to: alias.to }); }
        else if (allowance && resolution.allowed.some(a => a.id === id)) {
          allowedAbsences.push(allowance.row);
          rows.push({ ...allowance.row, status: 'owner-allowed-' + allowance.label });
        }
        else if (resolution.missing.includes(id)) { missing.push(row); rows.push({ id, status: 'missing' }); }
      }
    }
    registries[registry] = rows;
  }
  return { result: missing.length || badAliases.length ? 'FAIL' : 'PASS',
    method: 'Full live registry-key comparison and alias resolution; explicit configured allowances only.',
    allowanceRulings,
    counts: { present, aliased: aliased.length, allowedAbsences: allowedAbsences.length, missing: missing.length },
    aliases: aliased, allowedAbsences, missing, badAliases, registries };
}

export function runRuntimeAudit(policy, baselineDirectory, candidateDirectory, reportPath) {
  if (!policy?.baselineSha1) throw Error('Missing hash-pinned runtime baseline');
  const beforePath = join(baselineDirectory, 'registry-dump.json'), afterPath = join(candidateDirectory, 'registry-dump.json');
  const beforeManifest = read(join(baselineDirectory, 'input-jars.json'));
  const baselineJar = beforeManifest.find(j => createHash('sha1').update(readFileSync(join(baselineDirectory, 'mods', j.file))).digest('hex') === policy.baselineSha1);
  if (!baselineJar) throw Error('Runtime baseline does not contain the hash-pinned original jar');
  for (const directory of [baselineDirectory, candidateDirectory]) {
    const boot = read(join(directory, 'result.json'));
    if (boot.result !== 'PASS' || !boot.loaded || !boot.runtimeDump || boot.exitCode !== 0 || boot.timedOut)
      throw Error('Incomplete or failed runtime boot: ' + directory);
    for (const jar of read(join(directory, 'input-jars.json')))
      if (sha256(join(directory, 'mods', jar.file)) !== jar.sha256) throw Error('Runtime jar hash changed: ' + jar.file);
  }
  const report = compareRuntimeInventories(read(beforePath), read(afterPath), policy);
  report.evidence = { baselineSha1: policy.baselineSha1, baselineDumpSha256: sha256(beforePath), candidateDumpSha256: sha256(afterPath),
    baselineJars: beforeManifest, candidateJars: read(join(candidateDirectory, 'input-jars.json')) };
  writeReport(reportPath, report);
  console.log(report.result + ': ' + JSON.stringify(report.counts));
  for (const row of report.missing) console.log('MISSING ' + row.registry + ' ' + row.id);
  return report;
}
