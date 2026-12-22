const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  profile = tidy(path.join(root, 'test-output', 'recovery-ui-' + Date.now())),
  target = path.join(profile, 'paintshop-library.json');
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
    args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env
  });
  page = await app.firstWindow();
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
(async () => {
  await fs.mkdir(profile, { recursive: true });
  const malformed = {
    schema: 1,
    templates: [],
    liveries: [],
    assets: [],
    projects: [{ id: 'broken' }],
    current: 'broken'
  };
  await fs.writeFile(target, JSON.stringify(malformed));
  await launch();
  assert.equal(await page.evaluate(() => loadBlocked), true);
  assert.match(await page.locator('#save-status').innerText(), /saving paused/);
  await page.evaluate(async () => {
    closeDialog();
    const pkg = {
      format: 'slotforge-paintshop',
      version: 1,
      kind: 'library',
      data: {
        templates: [],
        liveries: [],
        projects: [],
        assets: [{ name: 'Recovered rectangle', type: 'shape', layer: M.layer('rect') }]
      }
    };
    await readPackage(new File([JSON.stringify(pkg)], 'recovery.sfpaint'));
  });
  // The saved handler is kept on the main process's global; _invokeHandlers is Electron's private handler map.
  type Handler = Parameters<import('electron').IpcMain['handle']>[1];
  await app.evaluate(({ ipcMain }) => {
    (global as unknown as { originalRestore: Handler }).originalRestore = (
      ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
    )._invokeHandlers.get('library:restore')!;
    ipcMain.removeHandler('library:restore');
    ipcMain.handle('library:restore', async () => {
      throw new Error('Simulated restore failure');
    });
  });
  await page.evaluate(() => importConfirmed());
  assert.equal(await page.evaluate(() => loadBlocked), true);
  assert.equal(await page.evaluate(() => store.assets.length), 0);
  assert.equal(await page.evaluate(() => !!pendingPackage), true);
  assert.deepEqual(JSON.parse(await fs.readFile(target, 'utf8')), malformed);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('library:restore');
    ipcMain.handle('library:restore', (global as unknown as { originalRestore: Handler }).originalRestore);
  });
  await page.evaluate(() => importConfirmed());
  assert.equal(await page.evaluate(() => loadBlocked), false);
  assert.equal((await page.evaluate(() => window.desktop.librarySnapshot())).assets[0].name, 'Recovered rectangle');
  assert.deepEqual(
    JSON.parse(await fs.readFile(target, 'utf8')),
    malformed,
    'Original JSON remains unchanged after recovery'
  );
  await app.close();
  await launch();
  assert.equal(await page.evaluate(() => store.assets[0].name), 'Recovered rectangle');
  assert.equal(await page.evaluate(() => loadBlocked), false);
  await app.close();
  app = null!;
  console.log(
    'PASS: malformed startup remains usable, failed restore keeps originals and paused state, retry persists, restart and native shutdown succeed.'
  );
})().catch(async error => {
  console.error(error);
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
