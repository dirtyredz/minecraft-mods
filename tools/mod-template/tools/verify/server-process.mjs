import { spawn } from 'node:child_process';
// close waits for stdout/stderr to drain; exit can precede the final error lines.
export async function runServer(command, args, directory, timeoutMs = 15 * 60 * 1000) {
  const child = spawn(command, args,
    { cwd: directory, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let log = '', loaded = false, timedOut = false;
  const append = chunk => {
    const text = chunk.toString();
    log += text;
    process.stdout.write(text);
    if (!loaded && /Done \([\d.]+s\)! For help, type "help"/.test(log)) {
      loaded = true;
      child.stdin.write('stop\n', () => {});
    }
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
  const stop = () => child.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  let code;
  try {
    code = await new Promise((ok, fail) => { child.on('error', fail); child.on('close', ok); });
  } finally {
    clearTimeout(timer);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (child.exitCode === null && child.signalCode === null) child.kill();

  }

  return { log, loaded, timedOut, code };
}
