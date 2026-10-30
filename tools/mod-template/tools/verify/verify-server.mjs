import { runServer } from './server-process.mjs';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { classifyErrors } from './server-errors.mjs';

const config = JSON.parse(readFileSync('.ci/verify.json', 'utf8')).server;
// Release-jar smoke test only. Never point this at an existing world/instance.
const [java, loaderBase, candidate, dependencies, output, mode] = process.argv.slice(2);
if (!output) throw Error('Usage: node tools/verify/verify-server.mjs JAVA LOADER_BASE CANDIDATE DEPENDENCY_DIR NEW_OUTPUT_DIR');
const sha256 = p => createHash('sha256').update(readFileSync(p)).digest('hex');
function requireIdleMachine() {
  const count = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    "@(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(java|javaw|UnrealEditor.*)\\.exe$' }).Count"],
  { encoding: 'utf8', windowsHide: true }).trim();
  if (count !== '0') throw Error(`Another Java/editor process is running (${count}); wait before booting`);
}
requireIdleMachine();
const dir = resolve(output);
if (existsSync(dir)) throw Error('Server output directory must be new');
mkdirSync(join(dir, 'mods'), { recursive: true });
mkdirSync(join(dir, 'config'), { recursive: true });
writeFileSync(join(dir, 'config/fml.toml'), 'versionCheck=false\n');
cpSync(join(loaderBase, 'libraries'), join(dir, 'libraries'), { recursive: true });
if (config.dependencySha256 && sha256(dependencies) !== config.dependencySha256) throw Error('Dependency does not match pack lock');
if (mode && mode !== '--baseline') throw Error('Unknown server mode: ' + mode);
if (mode === '--baseline' && !config.baselineLoader) throw Error('Baseline boot not configured');
const jars = [candidate, ...(config.dependencyMode === 'directory'
  ? (mode === '--baseline' ? config.baselineJars : config.jars).map(f => join(dependencies, f)) : [dependencies])];
const manifest = jars.map(path => ({ file: basename(path), sha256: sha256(path) }));
if (new Set(manifest.map(j => j.file)).size !== jars.length) throw Error('Duplicate jar filenames');
for (const path of jars) cpSync(path, join(dir, 'mods', basename(path)));
writeFileSync(join(dir, 'input-jars.json'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(join(dir, 'eula.txt'), 'eula=true\n');
writeFileSync(join(dir, 'server.properties'), 'online-mode=false\nserver-ip=127.0.0.1\nserver-port=' + config.port + '\nview-distance=2\nsimulation-distance=2\nmax-players=1\nlevel-seed=12345\n' +
  (mode === '--baseline' ? 'level-type=minecraft\\:flat\ngenerate-structures=false\n' +
    'generator-settings={"layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:dirt","height":2},{"block":"minecraft:grass_block","height":1}],"biome":"minecraft:plains","features":false,"lakes":false}\n' : ''));
if (mode === '--baseline') {
  mkdirSync(join(dir, 'kubejs/server_scripts'), { recursive: true });
  cpSync(resolve(config.baselineScript), join(dir, 'kubejs/server_scripts/registry-dump.js'));
}
requireIdleMachine();
const loaderArgs = mode === '--baseline' ? config.baselineLoader : config.loader;
const { log, loaded, timedOut, code } = await runServer(java,
  ['-Xms1G', '-Xmx4G', '-Dfml.disableVersionCheck=true', ...config.jvmArgs, `@libraries/${loaderArgs}/win_args.txt`, 'nogui'], dir);
writeFileSync(join(dir, 'boot.log'), log);
const { errors, firstBootConfigCreation } = classifyErrors(log, dir, undefined, config.configFiles);
let runtimeDump = false;
try {
  const dump = JSON.parse(readFileSync(join(dir, 'registry-dump.json'), 'utf8'));
  runtimeDump = dump.schemaVersion === 1 && Object.keys(dump.registries).length > 0;
} catch { /* A requested but absent/invalid dump fails closed. */ }
const result = { result: loaded && code === 0 && !timedOut && !errors.length && (!config.runtimeDump || runtimeDump) ? 'PASS' : 'FAIL', loaded,
  exitCode: code, timedOut, errors, firstBootConfigCreation, runtimeDump, jars: manifest,
  scope: 'Fresh-world boot and runtime dump; does not validate original save compatibility.' };
writeFileSync(join(dir, 'result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
if (result.result !== 'PASS') process.exitCode = 1;
