import test from 'node:test';
import assert from 'node:assert/strict';
import { runServer } from './server-process.mjs';
import { classifyErrors } from './server-errors.mjs';
test('drains final stderr after readiness and clean stop', async () => {
  const script = `console.log('Done (1.0s)! For help, type "help"'); process.stdin.once("data", () => { process.stderr.write("[main/ERROR] trailing failure\\n"); process.stdin.destroy(); });`;
  const result = await runServer(process.execPath, ['-e', script], process.cwd(), 5000);
  assert.equal(result.loaded, true); assert.equal(result.code, 0);
  assert.equal(classifyErrors(result.log, '.').errors.length, 1);
});
test('times out and cleans up a stalled process', async () => {
  const result = await runServer(process.execPath, ['-e', 'setInterval(()=>{},1000)'], process.cwd(), 100);
  assert.equal(result.timedOut, true); assert.equal(result.loaded, false);
});
test('spawn failures reject and remove signal listeners', async () => {
  const count = process.listenerCount('SIGTERM');
  await assert.rejects(runServer('nonexistent-verification-executable', [], process.cwd(), 100));
  assert.equal(process.listenerCount('SIGTERM'), count);
});
