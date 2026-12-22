const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'fitting-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
const click = (action: string) => clickAction(page, action);
const near = (a: Livery.Point, b: Livery.Point) => {
  assert(Math.abs(a.x - b.x) < 0.01, `x ${a.x} / ${b.x}`);
  assert(Math.abs(a.y - b.y) < 0.01, `y ${a.y} / ${b.y}`);
};
async function launch() {
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: profile,
    PAINTSHOP_TEST_PDF: path.join(out, 'fitting.pdf')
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
async function drag(a: Livery.Point, b: Livery.Point) {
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
    setProject(M.newProject({ id: M.uid(), name: 'Angled fitting', views: { angled: v }, scale: '1:32' }));
    preparing = false;
    addLayer(
      M.shapeFromPoints(
        [
          { x: 300, y: 260, out: { x: 340, y: 210 } },
          { x: 530, y: 240, in: { x: 480, y: 210 } },
          { x: 550, y: 390 },
          { x: 320, y: 380 }
        ],
        { fill: '#e5484d' }
      )
    );
  });
  const id = await page.evaluate(() => selected),
    original = await page.evaluate(() => M.clone(selection()!));
  await page.locator('.fit-controls summary').click();
  assert.equal(await page.locator('[data-fit-preset]').count(), 6);
  await page.locator('[data-fit-preset="bonnet-right"]').click();
  assert.deepEqual(await page.evaluate(() => M.fitValues(selection()!)), {
    skewX: 28,
    skewY: 0,
    scaleX: 1,
    scaleY: 0.55
  });
  const input = page.locator('input[type="number"][data-fit-key="skewY"]');
  await input.fill('-12');
  await input.dispatchEvent('change');
  assert.equal(await page.evaluate(() => selection()!.skewY), -12);
  // Live slider makes one undo step, then Reset returns to the original geometry.
  const undoCount = await page.evaluate(() => undo.length);
  await page.locator('#fit-scaleX').evaluate((el: HTMLInputElement) => {
    el.value = '80';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.value = '70';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.equal(await page.evaluate(() => undo.length), undoCount + 1);
  assert.equal(await page.evaluate(() => selection()!.scaleX), 0.7);
  await click('reset-fit');
  assert.deepEqual(
    await page.evaluate(() => M.layerCorners(selection()!)),
    await page.evaluate(l => M.layerCorners(l), original)
  );
  await click('undo');
  await page.locator(`[data-select-layer="${id}"]`).click();
  assert.equal(await page.evaluate(() => selection()!.scaleX), 0.7);
  // Bounds and curve handles track the skew; resize keeps the opposite corner fixed.
  const corners = await page.evaluate(() => M.layerCorners(selection()!));
  const handle = await page.locator('[data-handle="resize"]').boundingBox();
  assert(handle, 'the resize handle is on screen');
  await drag(
    { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
    await at(corners[2].x + 40, corners[2].y + 35)
  );
  near((await page.evaluate(() => M.layerCorners(selection()!)))[0], corners[0]);
  await click('edit-curve');
  const anchorBefore = await page.evaluate(() =>
    M.transformPoint(M.layerMatrix(selection()!), {
      x: selection()!.points![0].x * selection()!.w,
      y: selection()!.points![0].y * selection()!.h
    })
  );
  const a = await page.locator('[data-point="0"]').boundingBox();
  assert(a, 'the first anchor is on screen');
  await drag({ x: a.x + a.width / 2, y: a.y + a.height / 2 }, await at(anchorBefore.x + 15, anchorBefore.y + 10));
  const anchorAfter = await page.evaluate(() =>
    M.transformPoint(M.layerMatrix(selection()!), {
      x: selection()!.points![0].x * selection()!.w,
      y: selection()!.points![0].y * selection()!.h
    })
  );
  near(anchorAfter, { x: anchorBefore.x + 15, y: anchorBefore.y + 10 });
  // A group transforms positions as well as elements; its PNG and text stay separate.
  await page.evaluate(() => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
    layers().push(
      M.layer('image', { src: png, x: 570, y: 280, w: 50, h: 50 }),
      M.layer('text', { text: '27', font: 'Arial', x: 410, y: 280, w: 70, h: 50, fill: '#ffffff' })
    );
    const groupId = M.uid();
    layers().forEach(l => {
      l.groupId = groupId;
      l.groupName = 'Racing badge';
    });
    chooseArtwork('group:' + groupId);
    render();
  });
  const group = await page.evaluate(() => selected!.slice(6));
  const base = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  await page.locator('[data-fit-preset="side-left"]').click();
  assert(
    await page.evaluate(g => layers().every(l => l.groupId === g), group),
    'the preset fits the selected group as a whole'
  );
  assert.equal(
    await page.evaluate(() => layers().every(l => l.groupPose!.skewY === -18 && l.groupPose!.scaleX === 0.72)),
    true
  );
  const fitted = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  assert.notDeepEqual(fitted, base);
  await page.keyboard.press('ArrowRight');
  const moved = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  moved.forEach((points, i) => points.forEach((p, j) => near(p, { x: fitted[i][j].x + 1, y: fitted[i][j].y })));
  await page.screenshot({ path: path.join(out, '21-skew-presets.png') });
  await click('reset-fit');
  const reset = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  reset.forEach((points, i) => points.forEach((p, j) => near(p, { x: base[i][j].x + 1, y: base[i][j].y })));
  await page.locator('[data-fit-preset="bonnet-left"]').click();
  const beforeUngroup = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  await click('ungroup-artwork');
  const afterUngroup = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  afterUngroup.forEach((points, i) => points.forEach((p, j) => near(p, beforeUngroup[i][j])));
  await click('save-asset');
  await page.locator('#name-input').fill('Fitted badge');
  await page.locator('#name-save').click();
  assert.equal(await page.evaluate(() => store.assets[0].layers!.length), 3);
  assert.equal(await page.evaluate(() => store.assets[0].layers![1].kind), 'image');
  const file = path.join(out, 'fitted-badge.sfpaint');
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
  await page.locator('[data-arrival-pick^="assets:"]').last().click();
  await page.locator('[data-arrival-use]').click();
  assert.equal(await page.evaluate(() => artworkSelection().length), 3);
  assert.equal(await page.evaluate(() => artworkSelection().every(l => Array.isArray(l.affine))), true);
  await click('pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  assert.equal((await fs.readFile(path.join(out, 'fitting.pdf'))).subarray(0, 4).toString(), '%PDF');
  const saved = await page.evaluate(() => M.clone(project!.views));
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.deepEqual(await page.evaluate(() => project!.views), saved);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: skew/compression presets, live sliders/undo/reset, fitted bounds/resize/curve editing, coherent groups, PNG/text, ungroup, packages, PDF and restart.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'fitting-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
