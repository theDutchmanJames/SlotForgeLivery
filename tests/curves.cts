const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'curves-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
const click = (action: string) => clickAction(page, action);
async function launch() {
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: profile,
    PAINTSHOP_TEST_PDF: path.join(out, 'curves.pdf')
  } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).openPropertyFolders(page);
}
async function at(x: number, y: number) {
  return page.evaluate(
    ({ x, y }) => {
      const p = new DOMPoint(x, y).matrixTransform(
        document.querySelector<SVGGraphicsElement>('#artboard')!.getScreenCTM()!
      );
      return { x: p.x, y: p.y };
    },
    { x, y }
  );
}
async function point(x: number, y: number) {
  const p = await at(x, y);
  await page.mouse.click(p.x, p.y);
}
async function penDrag(x: number, y: number, xx: number, yy: number) {
  const a = await at(x, y),
    b = await at(xx, yy);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await page.evaluate(() => {
    const v = V.importSVG(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600"><rect width="1000" height="600" fill="white"/></svg>'
    );
    setProject(M.newProject({ id: M.uid(), name: 'Curve test', views: { left: v }, scale: '1:32' }));
    preparing = false;
    render();
  });
  await page.locator('[data-tool="polygon"]').click();
  await penDrag(300, 240, 360, 220);
  await penDrag(610, 270, 630, 330);
  await point(520, 440);
  await point(310, 390);
  assert.equal(await page.locator('.curve-handle').count(), 4);
  const start = await at(300, 240);
  await page.mouse.move(start.x + 8, start.y + 2);
  await page.waitForSelector('.close-snap');
  assert.equal(await page.locator('.close-snap').count(), 1);
  await page.screenshot({ path: path.join(out, '18-curves-close-snap.png') });
  await page.mouse.click(start.x + 8, start.y + 2);
  assert.deepEqual(
    await page.evaluate(() => ({
      layers: layers().length,
      points: selection()!.points!.length,
      draft: drawPoints.length,
      curved: selection()!.points![0].smooth
    })),
    { layers: 1, points: 4, draft: 0, curved: true }
  );
  assert(
    await page
      .locator('#artboard [data-layer] path')
      .first()
      .getAttribute('d')
      .then(d => d!.includes('C') && d!.endsWith('Z'))
  );
  assert.equal(await page.evaluate(() => store.assets.length), 0);
  await click('undo');
  assert.equal(await page.evaluate(() => layers().length), 0);
  await click('redo');
  await page.locator('[data-select-layer]').first().click();
  // Handles remain usable after rotation, and moving an anchor carries both handles.
  await page.locator('#rotation').fill('15');
  await page.locator('#rotation').dispatchEvent('change');
  await click('edit-curve');
  let before = await page.evaluate(() => M.clone(selection()!.points![0]));
  let anchor = await page.locator('[data-point="0"]').boundingBox();
  assert(anchor, 'the first anchor is on screen');
  await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
  await page.mouse.down();
  await page.mouse.move(anchor.x + anchor.width / 2 + 20, anchor.y + anchor.height / 2 + 10, { steps: 4 });
  await page.mouse.up();
  let after = await page.evaluate(() => selection()!.points![0]);
  assert(Math.abs(after.out!.x - after.x - (before.out!.x - before.x)) < 1e-9);
  assert(Math.abs(after.in!.y - after.y - (before.in!.y - before.y)) < 1e-9);
  const moveHandle = async (alt = false) => {
    const h = await page.locator('[data-curve-handle="0"][data-side="out"]').boundingBox();
    assert(h, 'the out handle is on screen');
    if (alt) await page.keyboard.down('Alt');
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2 + 25, h.y + h.height / 2 + 18, { steps: 4 });
    await page.mouse.up();
    if (alt) await page.keyboard.up('Alt');
  };
  await moveHandle();
  after = await page.evaluate(() => selection()!.points![0]);
  assert(Math.abs(after.in!.x + after.out!.x - 2 * after.x) < 1e-9);
  before = after;
  await moveHandle(true);
  after = await page.evaluate(() => selection()!.points![0]);
  assert.deepEqual(after.in, before.in);
  assert.equal(after.smooth, false);
  await click('corner-point');
  assert.equal(await page.evaluate(() => selection()!.points![0].out), undefined);
  await click('smooth-point');
  assert.equal(await page.evaluate(() => selection()!.points![0].smooth), true);
  await page.screenshot({ path: path.join(out, '19-edit-curve-handles.png') });
  // Snap uses screen distance, including when zoomed, panned, and grid snap is on.
  await page.evaluate(() => {
    viewBox = { x: 160, y: 100, w: 500, h: 300 };
    renderCanvas();
  });
  await page.locator('#snap').check();
  await page.locator('[data-tool="polygon"]').click();
  await point(300, 200);
  await point(490, 220);
  await point(420, 320);
  const close = await at(300, 200);
  await page.mouse.move(close.x + 9, close.y);
  await page.waitForSelector('.close-snap');
  assert.equal(await page.locator('.close-snap').count(), 1);
  await page.mouse.click(close.x + 9, close.y);
  assert.equal(await page.evaluate(() => selection()!.points!.length), 3);
  await page.locator('#snap').uncheck();
  await click('fit');
  // Escape cancels draft handles; Enter still closes a curve, without an extra endpoint.
  await page.locator('[data-tool="polygon"]').click();
  await penDrag(250, 180, 300, 180);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => drawPoints.length), 0);
  assert.equal(await page.evaluate(() => layers().length), 2);
  await page.locator('[data-tool="polygon"]').click();
  await penDrag(250, 180, 300, 180);
  await point(480, 210);
  await point(400, 350);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => selection()!.points!.length), 3);
  assert(await page.evaluate(() => selection()!.points![0].out));
  await click('delete');
  await click('prepare');
  await click('trace');
  await penDrag(260, 200, 310, 200);
  await point(520, 250);
  await point(430, 390);
  await page.keyboard.press('Enter');
  assert(await page.evaluate(() => activeView()!.regions.at(-1)!.markup.includes(' C ')));
  await click('undo');
  await click('prepare');
  await page.locator('[data-select-layer]').last().click();
  const expected = await page.evaluate(() => M.clone(selection()!.points!));
  await click('save-asset');
  await page.locator('#name-input').fill('Curved stripe');
  await page.locator('#name-save').click();
  const file = path.join(out, 'curved-stripe.sfpaint');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, file);
  await click('library');
  await page.locator('[data-library-tab="assets"]').click();
  await page.locator('[data-library-export]').first().click();
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Package exported.');
  await click('close-dialog');
  await page.locator('#package-file').setInputFiles(file);
  await arrived(page);
  assert.deepEqual(
    await page.evaluate(
      async () => (await libraryClient.hydrate(store, 'assets', store.assets.at(-1)!.id)).layer.points
    ),
    expected
  );
  await page.locator('[data-arrival-pick^="assets:"]').last().click();
  await page.locator('[data-arrival-use]').click();
  assert.deepEqual(await page.evaluate(() => selection()!.points!), expected);
  await click('pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  assert.equal((await fs.readFile(path.join(out, 'curves.pdf'))).subarray(0, 4).toString(), '%PDF');
  const saved = await page.evaluate(() => M.clone(project!.views));
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.deepEqual(await page.evaluate(() => project!.views), saved);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: click-drag curves, magnetic closure across zoom/grid, rotated anchor and handle editing, smooth/corner conversion, cancellation, undo, sharing, PDF and restart.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'curves-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
