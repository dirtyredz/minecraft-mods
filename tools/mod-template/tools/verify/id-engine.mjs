import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Both adapters compare exact registry/ID pairs, never IDs across registries.
export function compareIds(kind, oldIds, newIds, remaps = [], allowances = []) {
  const mapped = remaps.filter(r => r.kind === kind && oldIds.has(r.from) && newIds.has(r.to));
  const allowed = allowances.filter(r => r.kind === kind && oldIds.has(r.id));
  return { baseline: [...oldIds].sort(), candidate: [...newIds].sort(), remapped: mapped, allowed,
    missing: [...oldIds].filter(id => !newIds.has(id) && !mapped.some(r => r.from === id) && !allowed.some(r => r.id === id)).sort() };
}
export function compareInventories(before, after, remaps = [], allowances = []) {
  return Object.fromEntries([...new Set([...before.keys(), ...after.keys()])].map(kind =>
    [kind, compareIds(kind, before.get(kind) ?? new Set(), after.get(kind) ?? new Set(), remaps, allowances)]));
}
export function writeReport(reportPath, report) {
  mkdirSync(dirname(resolve(reportPath)), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
}
