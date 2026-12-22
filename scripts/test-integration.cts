const fs: typeof import('node:fs/promises') = require('node:fs/promises');
const path: typeof import('node:path') = require('node:path');
const { spawn, spawnSync }: typeof import('node:child_process') = require('node:child_process');
const { tidyList, sweep }: import('../tests/tidy.cts').Exports = require('../tests/tidy.cts');
const root = path.resolve(__dirname, '..');
// GUI suites drive real windows; a few are sensitive to focus and timing on a
// busy machine. A failed suite is retried once: passing on the retry is
// reported as FLAKY (and recorded), failing twice is a real FAIL.
// Set LIVERY_NO_RETRY=1 to disable the retry.
// One suite's run, as written to integration-results.json.
interface SuiteResult {
  file: string;
  status: number | null;
  signal: NodeJS.Signals | null;
  output: string;
  flaky?: boolean;
  firstOutput?: string;
}
function runSuite(file: string) {
  return new Promise<SuiteResult>(resolve => {
    const child = spawn(process.execPath, [path.join(root, 'tests', file)], {
      cwd: root,
      // Test windows open off the screen and out of the taskbar (LIVERY_SHOW_TESTS=1 shows them).
      env: {
        ...process.env,
        ...(process.env.LIVERY_SHOW_TESTS ? {} : { LIVERY_TEST_OFFSCREEN: '1' }),
        LIVERY_TIDY_LIST: tidyList
      },
      windowsHide: true
    });
    let output = '';
    child.stdout.on('data', chunk => (output += chunk));
    child.stderr.on('data', chunk => (output += chunk));
    const timer = setTimeout(() => {
      output += '\nTest exceeded 120 seconds.';
      // Livery's own window is a child of the suite and would hold its folder.
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
      else child.kill();
    }, 120000);
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      // A suite removes its own folders; this catches one that was stopped or crashed.
      sweep();
      resolve({ file, status, signal, output });
    });
  });
}
// Ctrl+C stops the run; what the stopped suite left goes too.
process.on('SIGINT', () => process.exit(130));
process.on('exit', sweep);
(async () => {
  await fs.mkdir(path.join(root, 'test-output'), { recursive: true });
  const only = process.argv.slice(2);
  const files = (await fs.readdir(path.join(root, 'tests'))).filter(
    n =>
      n.endsWith('.cts') &&
      !n.endsWith('.test.cts') &&
      !['inspector-helpers.cts', 'tidy.cts', 'pinch-performance.cts'].includes(n) &&
      (!only.length || only.some(o => n.startsWith(o)))
  );
  const results: SuiteResult[] = [];
  for (const file of files) {
    let result = await runSuite(file);
    if (result.status !== 0 && !process.env.LIVERY_NO_RETRY) {
      const retry = await runSuite(file);
      result =
        retry.status === 0
          ? { ...retry, flaky: true, firstOutput: result.output }
          : { ...retry, firstOutput: result.output };
    }
    results.push(result);
    console.log(`${result.status === 0 ? (result.flaky ? 'FLAKY' : 'PASS') : 'FAIL'} ${file}`);
    if (result.status !== 0) console.log(result.output);
  }
  await fs.writeFile(path.join(root, 'test-output', 'integration-results.json'), JSON.stringify(results, null, 2));
  const flaky = results.filter(r => r.flaky).map(r => r.file);
  console.log(
    `${results.filter(r => r.status === 0).length}/${results.length} integration suites passed.` +
      (flaky.length ? ` Passed on retry (flaky): ${flaky.join(', ')}.` : '')
  );
  if (results.some(r => r.status !== 0)) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
