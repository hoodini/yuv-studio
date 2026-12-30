// npm start: runs the studio, and stays outside it so the studio can be replaced while it is down. When the studio
// asks for an update or a way back (it exits with 75 after writing data/update/plan.json), this installs it, starts
// the studio again in the same window with the same environment, and returns to the version before if it does not come up.
// Any other exit ends this too, so stopping the studio works as it always did.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);
let child;
const start = () => (child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, STUDIO_SUPERVISED: '1' } }));
const ended = (c) => new Promise((r) => (c.once('exit', (code, signal) => r(code ?? (signal ? 1 : 0))), c.once('error', (e) => (console.error(e.message), r(1)))));

for (const s of ['SIGTERM', 'SIGHUP']) process.on(s, () => (child?.kill(s), process.exit(0)));
process.on('SIGINT', () => {}); // Ctrl+C reaches the studio too; this ends when it does

start();
for (;;) {
  const code = await ended(child);
  if (code !== 75) process.exit(code);
  // Loaded anew each time: after an update the next one is done by the new code.
  const { install } = await import(`./updater.mjs?${Date.now()}`);
  await install({ root: ROOT, start });
}
