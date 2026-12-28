// Every save window starts in the folder used last: all five exports share it, cancelling and a
// failed save leave it as it was, and it is still there after a restart.
const path: typeof import('node:path') = require('node:path'),
  fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
(async () => {
  const work = tidy(path.join(root, 'test-output', 'save-folder-' + Date.now())),
    folder = (name: string) => path.join(work, name),
    env = { ...process.env, PAINTSHOP_TEST_DATA: folder('profile') } as Record<string, string>;
  for (const k of ['ELECTRON_RUN_AS_NODE', 'PAINTSHOP_TEST_PDF', 'PAINTSHOP_TEST_CUT', 'PAINTSHOP_TEST_DECALS'])
    delete env[k];
  for (const name of ['profile', 'one', 'two']) await fs.mkdir(folder(name), { recursive: true });
  let app: import('playwright').ElectronApplication, page: import('playwright').Page;
  const launch = async () => {
    app = await electron.launch({
      executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
      args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
      env
    });
    page = await app.firstWindow();
    await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  };
  // Answers the next save window with a folder (or cancels it) and returns the path it started with.
  type Kind = 'package' | 'decals' | 'cut' | 'png' | 'pdf';
  async function save(kind: Kind, target: string | null) {
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = (async (_w: unknown, options: Electron.SaveDialogOptions) => {
        const g = globalThis as unknown as { asked: string };
        g.asked = options.defaultPath as string;
        const name = g.asked.split(/[\\/]/).pop();
        return target ? { canceled: false, filePath: target + '/' + name } : { canceled: true, filePath: '' };
      }) as typeof dialog.showSaveDialog;
    }, target);
    const saved = await page.evaluate(async kind => {
      const d = window.desktop,
        name = 'My: car';
      try {
        if (kind === 'package') return await d.exportPackage({ name, data: { format: 'test' } } as never);
        if (kind === 'decals')
          return await d.exportDecals({ name, data: { format: 'slotforge-decals', version: 1, decals: [] } } as never);
        if (kind === 'cut') return await d.exportCutFile({ name, format: 'dxf', text: '0\r\nSECTION\r\n' } as never);
        if (kind === 'pdf') return await d.exportPDF({ name, html: '<p>Plan</p>' } as never);
        const c = document.createElement('canvas');
        c.width = c.height = 2;
        return await d.exportPNG({ name, dataURL: c.toDataURL() });
      } catch {
        return 'failed';
      }
    }, kind);
    return { saved, asked: await app.evaluate(() => (globalThis as unknown as { asked: string }).asked) };
  }
  try {
    await launch();
    const downloads = await app!.evaluate(({ app }) => app.getPath('downloads'));
    const first = await save('png', null);
    assert.deepEqual(first, { saved: false, asked: path.join(downloads, 'My- car.png') });
    assert.equal(
      (await save('png', folder('one'))).asked,
      path.join(downloads, 'My- car.png'),
      'cancelling keeps nothing'
    );
    // Each kind of export starts where the one before was saved.
    let last = 'one';
    for (const [kind, extension] of [
      ['package', 'sfpaint'],
      ['decals', 'sfdecal'],
      ['cut', 'dxf'],
      ['pdf', 'pdf'],
      ['png', 'png']
    ] as [Kind, string][]) {
      const next = last === 'one' ? 'two' : 'one',
        result = await save(kind, folder(next));
      assert.deepEqual(result, { saved: true, asked: path.join(folder(last), 'My- car.' + extension) }, kind);
      await fs.access(path.join(folder(next), 'My- car.' + extension));
      last = next;
    }
    // A save that fails does not move the folder.
    assert.equal((await save('png', folder('missing'))).saved, 'failed');
    assert.equal((await save('png', null)).asked, path.join(folder(last), 'My- car.png'));
    await app!.close();
    await launch();
    assert.equal((await save('pdf', null)).asked, path.join(folder(last), 'My- car.pdf'), 'kept after a restart');
    await fs.rm(folder(last), { recursive: true });
    assert.equal((await save('cut', null)).asked, path.join(downloads, 'My- car.dxf'), 'a folder that is gone');
    console.log('PASS: five kinds of export share the last folder, kept after a restart; cancelled, failed and gone.');
  } finally {
    await app!?.close().catch(() => {});
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
