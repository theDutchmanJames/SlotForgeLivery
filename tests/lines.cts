const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'lines-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
async function launch() {
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: profile,
    PAINTSHOP_TEST_PDF: path.join(out, 'lines.pdf')
  } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).openPropertyFolders(page);
}
async function change(selector: string, value: string) {
  await page.locator(selector).evaluate((el: HTMLInputElement, value) => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
const click = (action: string) => clickAction(page, action);
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await page.evaluate(() => {
    const v = V.importSVG(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="900" height="500" fill="white"/></svg>'
    );
    setProject(M.newProject({ id: M.uid(), name: 'Line styles', views: { left: v }, scale: '1:32' }));
    preparing = false;
    render();
  });
  await page.locator('[data-tool="line"]').click();
  assert.equal(await page.locator('[data-line-preset]').count(), 5);
  await page.locator('[data-line-preset="pinstripe"]').click();
  await change('#line-gap', '6');
  await change('[data-line-colour="0"]', '#273442');
  await change('[data-line-colour="2"]', '#273442');
  const before = await page.evaluate(() => undo.length);
  await page.evaluate(() => {
    record();
    const l = M.lineFromEndpoints(
      { x: 220, y: 280 },
      { x: 780, y: 280 },
      { ...M.clone(lineSettings), id: M.uid(), fill: colour }
    );
    layers().push(l);
    chooseArtwork(l.id);
    changed();
    render();
  });
  assert.equal(await page.evaluate(() => layers().length), 1);
  assert.equal(await page.evaluate(() => tool), 'select');
  assert.equal(await page.evaluate(() => undo.length), before + 1);
  assert.deepEqual(await page.evaluate(() => M.lineStyle(selection()!).stripes.map(s => s.width)), [3, 16, 3]);
  assert(Math.abs((await page.evaluate(() => selection()!.w)) - 560) < 0.01);
  assert.equal(await page.evaluate(() => selection()!.h), 34);
  assert.equal(await page.evaluate(() => store.assets.length), 0);
  await change('#line-total', '68');
  assert.deepEqual(await page.evaluate(() => M.lineStyle(selection()!).stripes.map(s => s.width)), [6, 32, 6]);
  await change('#line-cap', 'round');
  assert.equal(await page.evaluate(() => selection()!.lineCap), 'round');
  await change('[data-line-width="1"]', '28');
  await change('#line-gap', '8');
  assert.equal(await page.evaluate(() => selection()!.h), 56);
  await change('#line-cap', 'butt');
  const px = await page.evaluate(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(V.standalone(project!, currentView));
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1000, 600);
    const l = selection()!;
    return [3, 10, 28, 46, 53].map(d => [...ctx.getImageData(500, Math.round(l.y + d), 1, 1).data]);
  });
  assert.deepEqual(px, [
    [39, 52, 66, 255],
    [255, 255, 255, 255],
    [242, 138, 53, 255],
    [255, 255, 255, 255],
    [39, 52, 66, 255]
  ]);
  await page.locator('[data-line-inherit="0"]').click();
  assert.equal(await page.evaluate(() => selection()!.lineStripes![0].colour), undefined);
  await page.locator('[data-fill-type="gradient"]').click();
  await change('[data-stop-colour="0"]', '#e5484d');
  await change('[data-stop-colour="1"]', '#f3d36a');
  assert(await page.evaluate(() => V.layerMarkup(selection()!).includes('linearGradient')));
  const id = await page.evaluate(() => selected);
  await click('save-asset');
  await page.locator('#name-input').fill('Editable racing stripes');
  await page.locator('#name-save').click();
  assert.equal(await page.evaluate(() => store.assets[0].layer!.kind), 'line');
  assert.equal(await page.evaluate(() => store.assets[0].layer!.lineStripes!.length), 3);
  const pkg = path.join(out, 'racing-stripes.sfpaint');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, pkg);
  await click('library');
  await page.locator('[data-library-tab="assets"]').click();
  await page.locator('[data-library-export]').first().click();
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Package exported.');
  await click('close-dialog');
  await page.locator('#package-file').setInputFiles(pkg);
  await arrived(page);
  assert.equal(await page.evaluate(() => store.assets.length), 2);
  await click('close-dialog');
  await page.evaluate(id => {
    chooseArtwork(id);
    render();
  }, id);
  await page.locator('.fit-controls summary').click();
  await page.locator('[data-fit-preset="bonnet-left"]').click();
  assert.equal(await page.evaluate(() => selection()!.skewX), -28);
  await click('duplicate');
  assert.equal(await page.evaluate(() => layers().length), 2);
  await click('undo');
  assert.equal(await page.evaluate(() => layers().length), 1);
  // Existing straight-line configurations remain editable alongside the new pen tool.
  await page.evaluate(id => {
    chooseArtwork(id);
    fit();
    render();
  }, id);
  await page.locator('[data-line-preset="double"]').click();
  assert.equal(await page.evaluate(() => selection()!.lineStripes!.length), 2);
  await page.locator('[data-line-add]').click();
  await page.locator('[data-line-add]').click();
  await page.locator('[data-line-add]').click();
  assert(await page.locator('[data-line-add]').isDisabled());
  await page.locator('[data-line-preset="pinstripe"]').click();
  await page.screenshot({ path: path.join(out, '23-line-stripes.png') });
  await page.locator('#stripe-width-1').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(out, '24-line-controls.png') });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find(w => w.isVisible())!
      .setSize(1050, 720)
  );
  await page.locator('#stripe-width-1').scrollIntoViewIfNeeded();
  assert(await page.locator('#stripe-width-1').isVisible());
  assert(
    await page.evaluate(() => document.querySelector('.line-stripe')!.getBoundingClientRect().right <= innerWidth)
  );
  assert(
    await page.evaluate(() => {
      const l = M.liveryFromProject(project!, 'Stripes'),
        applied = M.applyLivery(project!, validateLivery(l));
      return applied.views.left.every(a => a.kind === 'line' && a.lineStripes.length >= 1);
    })
  );
  await click('pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  assert.equal((await fs.readFile(path.join(out, 'lines.pdf'))).subarray(0, 4).toString(), '%PDF');
  const saved = await page.evaluate(() => M.clone(project));
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.deepEqual(await page.evaluate(() => project), saved);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: legacy straight-line compatibility, presets, per-stripe widths/colours/gaps/caps, gradient, undo, fit, library package, livery, PDF and restart.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'lines-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
