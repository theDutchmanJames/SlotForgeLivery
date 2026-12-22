const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  profile = tidy(path.join(root, 'test-output', 'startup-recovery-' + Date.now()));
let app!: import('playwright').ElectronApplication;
// Where the main process keeps the recovery message the test replaced the dialog with.
type RecoveryGlobal = typeof globalThis & { recoveryMessage?: import('electron').MessageBoxOptions };
(async () => {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
    args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env
  });
  const page = await app.firstWindow();
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await page.evaluate(() => flushSave());
  const before = await fs.readFile(path.join(profile, 'paintshop-library.sqlite'), 'utf8');
  // Replace only the native dialog response; cause a real renderer failure.
  await app.evaluate(({ BrowserWindow, dialog }) => {
    dialog.showMessageBox = (async (_: unknown, options: import('electron').MessageBoxOptions) => {
      (global as RecoveryGlobal).recoveryMessage = options;
      return new Promise(() => {});
    }) as typeof dialog.showMessageBox;
    BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer();
  });
  const started = Date.now();
  let message: import('electron').MessageBoxOptions | undefined;
  while (Date.now() - started < 5000) {
    message = await app.evaluate(() => (global as RecoveryGlobal).recoveryMessage);
    if (message) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(message, 'the recovery message was shown');
  assert.equal(message.title, 'Livery could not load');
  assert.deepEqual(message.buttons, ['Restart Livery', 'Close']);
  assert.match(await fs.readFile(path.join(profile, 'startup-errors.log'), 'utf8'), /Renderer exited:/);
  assert.equal(await fs.readFile(path.join(profile, 'paintshop-library.sqlite'), 'utf8'), before);
  await app.close();
  app = null!;
  console.log(
    'PASS: renderer failure surfaces native recovery controls, writes diagnostics, preserves saved library and can close.'
  );
})().catch(async e => {
  console.error(e);
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
