const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'pinch-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
async function launch() {
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: profile,
    PAINTSHOP_TEST_PDF: path.join(out, 'pinch.pdf')
  } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).openPropertyFolders(page);
}
const click = (action: string) => clickAction(page, action);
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
async function point(x: number, y: number, handle?: [number, number]) {
  const p = await at(x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  if (handle) {
    const h = await at(...handle);
    await page.mouse.move(h.x, h.y, { steps: 5 });
  }
  await page.mouse.up();
}
async function change(selector: string, value: string) {
  await page.locator(selector).evaluate((el: HTMLInputElement, value) => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
const near = (a: Livery.Point, b: Livery.Point) => {
  assert(Math.abs(a.x - b.x) < 0.02, `${a.x} / ${b.x}`);
  assert(Math.abs(a.y - b.y) < 0.02, `${a.y} / ${b.y}`);
};
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await page.evaluate(() => {
    const v = V.importSVG(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="600" fill="white"/></svg>'
    );
    setProject(M.newProject({ id: M.uid(), name: 'Curves and depth', views: { left: v }, scale: '1:32' }));
    preparing = false;
    render();
  });
  await page.locator('[data-tool="line"]').click();
  await page.locator('[data-line-preset="pinstripe"]').click();
  await change('[data-line-colour="0"]', '#273442');
  await change('[data-line-colour="2"]', '#273442');
  await point(250, 350, [310, 350]);
  await point(480, 220, [550, 220]);
  await point(760, 350);
  assert.equal(await page.evaluate(() => layers().length), 0);
  assert.equal(await page.evaluate(() => drawPoints.length), 3);
  assert(await page.evaluate(() => !!(drawPoints[1] as Livery.ShapePoint).out));
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => layers().length), 1);
  assert.equal(await page.evaluate(() => selection()!.kind), 'line');
  assert.equal(await page.evaluate(() => selection()!.points!.length), 3);
  assert(await page.evaluate(() => !V.layerMarkup(selection()!).includes(' Z')));
  const id = await page.evaluate(() => selected);
  await click('edit-curve');
  assert.equal(await page.locator('[data-point]').count(), 3);
  const h = await page.locator('[data-curve-handle="1"][data-side="out"]').boundingBox();
  assert(h, 'the out handle is on screen');
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + 20, h.y + h.height / 2 + 15);
  await page.mouse.up();
  const points = await page.evaluate(() => M.clone(selection()!.points!));
  assert.equal(await page.evaluate(() => selected), id, 'editing a curve handle keeps the line selected');
  await change('#line-total', '48');
  assert.deepEqual(await page.evaluate(() => selection()!.points!), points);
  assert.equal(Math.round(await page.evaluate(() => M.lineThickness(selection()!))), 48);
  await page.locator('.fit-controls summary').click();
  await page.locator('[data-pinch-preset="right"]').click();
  assert.equal(await page.evaluate(() => selection()!.pinchX), 0.35);
  assert.equal(await page.evaluate(() => M.layerMatrix(selection()!).length), 9);
  const matrix = await page.evaluate(() => M.layerMatrix(selection()!));
  assert(matrix.every(Number.isFinite));
  assert((await page.locator('#artboard use').count()) > 0);
  // Editing handles uses the inverse perspective map.
  const node = await page.locator('[data-point="1"]').boundingBox();
  assert(node, 'the second anchor is on screen');
  const anchor = () =>
    page.evaluate(() =>
      M.transformPoint(M.layerMatrix(selection()!), {
        x: selection()!.points![1].x * selection()!.w,
        y: selection()!.points![1].y * selection()!.h
      })
    );
  const before = await anchor();
  await page.mouse.move(node.x + node.width / 2, node.y + node.height / 2);
  await page.mouse.down();
  await page.mouse.move(node.x + node.width / 2 + 15, node.y + node.height / 2 + 8);
  await page.mouse.up();
  // The anchor follows the mouse through the pinch: where it was, plus how far
  // the mouse moved in artboard units.
  const shift = await page.evaluate(() => {
    const m = document.querySelector<SVGGraphicsElement>('#artboard')!.getScreenCTM()!;
    return { x: 15 / m.a, y: 8 / m.d };
  });
  const dragged = await anchor();
  assert(
    Math.abs(dragged.x - (before.x + shift.x)) < 0.5 && Math.abs(dragged.y - (before.y + shift.y)) < 0.5,
    `the dragged anchor is at ${JSON.stringify(dragged)}, not near ${JSON.stringify({ x: before.x + shift.x, y: before.y + shift.y })}`
  );
  assert.notDeepEqual(await page.evaluate(() => selection()!.points!), points);
  await page.screenshot({ path: path.join(out, '25-curved-line-pinch.png') });
  await click('reset-pinch');
  assert.equal(await page.evaluate(() => M.layerMatrix(selection()!).length), 6);
  await page.locator('[data-pinch-preset="left"]').click();
  const undoCount = await page.evaluate(() => undo.length);
  await page.locator('#fit-pinchX').evaluate((el: HTMLInputElement) => {
    el.value = '40';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.value = '60';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.equal(await page.evaluate(() => undo.length), undoCount + 1);
  assert.equal(await page.evaluate(() => selection()!.pinchX), 0.6);
  // Solid projective artwork fills its interior without triangular holes.
  const raster = await page.evaluate(async () => {
    const l = M.layer('rect', { x: 200, y: 150, w: 600, h: 300, fill: '#e5484d', pinchX: 0.65 }),
      img = new Image();
    img.src =
      'data:image/svg+xml;base64,' +
      btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600">' + V.layerMarkup(l) + '</svg>');
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1000, 600);
    let holes = 0;
    for (let y = 230; y < 370; y++)
      for (let x = 220; x < 650; x++) {
        const pixel = ctx.getImageData(x, y, 1, 1).data;
        if (pixel[3] < 250) holes++;
      }
    return holes;
  });
  assert.equal(raster, 0);
  // Group taper acts on the whole composition and survives ungrouping, sharing and moving.
  await page.evaluate(() => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
    layers().push(
      M.layer('image', { src: png, x: 400, y: 380, w: 100, h: 70 }),
      M.layer('text', { text: '27', font: 'Arial', x: 530, y: 350, w: 100, h: 80 })
    );
    const groupId = M.uid();
    layers().forEach(l => {
      l.groupId = groupId;
      l.groupName = 'Depth badge';
    });
    chooseArtwork('group:' + groupId);
    render();
  });
  await page.locator('[data-pinch-preset="top"]').click();
  await page.locator('[data-fit-preset="side-left"]').click();
  assert.equal(await page.evaluate(() => layers()[0].groupPose!.pinchY), -0.35);
  const fitted = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  await page.keyboard.press('ArrowRight');
  const moved = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  moved.forEach((corners, i) => corners.forEach((p, j) => near(p, { x: fitted[i][j].x + 1, y: fitted[i][j].y })));
  await click('ungroup-artwork');
  const after = await page.evaluate(() => layers().map(l => M.layerCorners(l)));
  after.forEach((corners, i) => corners.forEach((p, j) => near(p, moved[i][j])));
  assert(await page.evaluate(() => layers().every(l => l.projective?.length === 9)));
  await click('save-asset');
  await page.locator('#name-input').fill('Curved perspective badge');
  await page.locator('#name-save').click();
  assert.equal(await page.evaluate(() => store.assets[0].layers![0].points!.length), 3);
  const pkg = path.join(out, 'depth-badge.sfpaint');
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
  await page.locator('[data-arrival-pick^="assets:"]').last().click();
  await page.locator('[data-arrival-use]').click();
  assert.equal(await page.evaluate(() => artworkSelection().length), 3);
  assert(await page.evaluate(() => artworkSelection().every(l => l.projective?.length === 9)));
  // A line drawn near the first anchor stays open; cancel creates no layer.
  const count = await page.evaluate(() => layers().length);
  await page.locator('[data-tool="line"]').click();
  await point(200, 200);
  await point(300, 250);
  await point(201, 201);
  assert.equal(await page.evaluate(() => layers().length), count);
  assert.equal(await page.evaluate(() => drawPoints.length), 3);
  await click('cancel-draw');
  assert.equal(await page.evaluate(() => layers().length), count);
  // Right-click and Esc finish open curves without adding a closing anchor; each is undoable.
  for (const finish of ['right', 'Escape']) {
    await page.locator('[data-tool="line"]').click();
    await point(250, 250, [290, 230]);
    await point(500, 300);
    const draft = await page.evaluate(() => M.clone(drawPoints));
    if (finish === 'right') {
      const p = await at(600, 350);
      await page.mouse.click(p.x, p.y, { button: 'right' });
    } else await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => layers().length), count + 1);
    assert.equal(await page.evaluate(() => selection()!.points!.length), 2);
    const finished = await page.evaluate(() => {
      const l = selection()!,
        m = M.layerMatrix(l);
      return l.points!.map(p => M.transformPoint(m, { x: p.x * l.w, y: p.y * l.h }));
    });
    finished.forEach((p, i) =>
      assert(
        Math.abs(p.x - draft[i].x) < 0.05 && Math.abs(p.y - draft[i].y) < 0.05,
        `${finish}: point ${i} is ${JSON.stringify(p)}, drawn at ${JSON.stringify(draft[i])}`
      )
    );
    assert.equal(await page.evaluate(() => drawPoints.length), 0);
    assert(await page.evaluate(() => !M.pathData(selection()!.points!, false).endsWith('Z')));
    await click('undo');
    assert.equal(await page.evaluate(() => layers().length), count);
  }
  await page.locator('[data-tool="line"]').click();
  await point(220, 220);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => layers().length), count);
  assert.equal(await page.evaluate(() => drawPoints.length), 0);
  assert(
    await page.evaluate(async () => {
      const html = await preparePrintableReport(makeReport());
      return html.includes('data:image/png;base64,') && !html.includes('id="warp-');
    })
  );
  await click('pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  assert.equal((await fs.readFile(path.join(out, 'pinch.pdf'))).subarray(0, 4).toString(), '%PDF');
  const saved = await page.evaluate(() => M.clone(project));
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.deepEqual(await page.evaluate(() => project), saved);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: open Bézier line drawing/editing, multi-stripe widths, directional pinch, inverse handles, live undo/reset, solid mesh coverage, coherent PNG/text/line groups, ungroup, packages, cancellation, PDF and restart.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'pinch-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
