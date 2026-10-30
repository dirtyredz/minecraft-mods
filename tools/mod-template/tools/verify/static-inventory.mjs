import { execFileSync } from 'node:child_process';
import { readJar } from './jar-utils.mjs';
import { dataId } from './data-paths.mjs';

export function bytecodeFor(output, name) {
  return output.split(/(?=^Classfile )/m).find(code => code.includes(`class ${name} `) ||
    code.includes(`class ${name}\r\n`) || code.includes(`class ${name}\n`));
}

export function inventory(path, config, registrations) {
  const { classes, prefix, emptyCategories } = config;
  const entries = readJar(path);
  const ids = new Map();
  const add = (kind, id) => {
    if (!ids.has(kind)) ids.set(kind, new Set());
    ids.get(kind).add(id);
  };
  for (const name of entries.keys()) {
    const id = dataId(name);
    if (id) {
      add(id.kind, id.id);
      if (name.endsWith('.json')) JSON.parse(entries.get(name)().toString('utf8'));
    }
  }
  const bytecodes = execFileSync('javap', ['-classpath', path, '-c', '-p', '-v', ...Object.values(classes).map(cls => prefix + cls)],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  for (const [category, cls] of Object.entries(classes)) {
    const name = prefix + cls;
    if (!entries.has(name.replaceAll('.', '/') + '.class')) throw Error(`Missing registration class ${name}`);
    const bytecode = bytecodeFor(bytecodes, name);
    if (!bytecode) throw Error(`Missing bytecode for ${name}`);
    for (const [kind, values] of registrations(bytecode, category)) for (const id of values) add(kind, id);
  }
  // Explicit empty categories distinguish absent registries from forgotten coverage.
  for (const kind of emptyCategories) if (!ids.has(kind)) ids.set(kind, new Set());
  return { entries, ids };
}
