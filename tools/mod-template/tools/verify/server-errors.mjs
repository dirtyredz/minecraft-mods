import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const errorPattern = /\/(ERROR|FATAL)\]|Parsing error|Failed to load registries|Unbound values|Couldn't (parse|load)|Missing.*tag/;

// Only a missing, subsequently created, valid first-boot Jupiter config is benign.
// Preserve the original lines in the result even when classified as expected.
export function classifyErrors(log, directory, read = path => readFileSync(path, 'utf8'), configFiles = []) {
  const errors = [], firstBootConfigCreation = [];
  const lines = log.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!errorPattern.test(line)) continue;
    const match = /\[co\.ia\.ju\.Jupiter\/\]: Failed to load config: \.\/(.+)$/.exec(line);
    let benign = false;
    if (match && configFiles.includes(match[1]) &&
        lines[i + 1]?.replaceAll('\\', '/') === `java.nio.file.NoSuchFileException: ./${match[1]}`) {
      try {
        const json = JSON.parse(read(join(directory, match[1])));
        benign = json !== null && !Array.isArray(json) && typeof json === 'object' && Object.keys(json).length > 0;
      } catch { /* Missing, malformed or empty configs must fail the gate. */ }
    }
    (benign ? firstBootConfigCreation : errors).push(line);
  }
  return { errors, firstBootConfigCreation };
}
