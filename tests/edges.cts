// Lines along the edge of a panel or a shape, and Grow or shrink: the line keeps its distance
// from the edge, stays an ordinary editable line, and one undo takes it away.
const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out = path.join(root, 'test-output'),
  shots = process.env.LIVERY_UI_SHOTS;
const errors: string[] = [];
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const near = (a: number, b: number, within: number, what = '') =>
  assert(Math.abs(a - b) <= within, `${what} ${a} ≈ ${b}`);
async function run() {
  await fs.mkdir(out, { recursive: true });
  const env = { ...process.env, PAINTSHOP_TEST_DATA: tidy(path.join(out, 'profile-edges-' + Date.now())) } as Record<
    string,
    string
  >;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
    args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env,
    timeout: 30000
  });
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await page.evaluate(async () => {
    await showShowroom();
    await startStockCar();
  });
  await page.waitForFunction(() => !!project && !setup);

  // Curve fitting: a circle becomes a few points, close to the circle; a square keeps its corners.
  const fit = await page.evaluate(() => {
    const circle = Geometry.fitContour(Geometry.flatten('M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50Z')[0]),
      square = Geometry.fitContour(Float64Array.of(0, 0, 10, 0, 10, 10, 0, 10)),
      off = Geometry.flatten(M.pathData(circle))[0];
    let worst = 0;
    for (let i = 0; i < off.length; i += 2)
      worst = Math.max(worst, Math.abs(Math.hypot(off[i] - 50, off[i + 1] - 50) - 50));
    return { circle: circle.length, worst, square };
  });
  assert(fit.circle <= 16, fit.circle + ' points for a circle');
  assert(fit.worst < 0.25, 'the fitted circle is ' + fit.worst + ' off');
  assert.deepEqual(fit.square, [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 }
  ]);

  // Long straight edges with small round corners: the curves stay on the outline between the points.
  const round = await page.evaluate(async () => {
    const shape = [
        Geometry.flatten('M8 0H392A8 8 0 0 1 400 8V192A8 8 0 0 1 392 200H8A8 8 0 0 1 0 192V8A8 8 0 0 1 8 0Z')[0]
      ],
      points = Geometry.fitContour(shape[0], 0.06),
      fitted = [Geometry.flatten(M.pathData(points))[0]],
      off = await Geometry.run('boolean', shape, fitted, 'difference'),
      over = await Geometry.run('boolean', fitted, shape, 'difference');
    return { points: points.length, off: (await Geometry.area(off)) + (await Geometry.area(over)) };
  });
  assert(round.off < 60, 'a rounded block of 80 000 is ' + round.off + ' off');
  assert(round.points <= 32, round.points + ' points');

  // A line 1 mm wide, 2 mm inside a rectangle.
  await page.evaluate(() => {
    const v = activeView()!;
    mutate(() => {
      v.realWidthMm = v.bounds!.w / 5; // 5 units to the millimetre
      const l = M.layer('rect', { name: 'Block', fill: '#1f3a93', x: 300, y: 250, w: 200, h: 100 });
      project!.views[currentView] = [l];
      selected = l.id;
      multiSelected.clear();
    });
  });
  await page.evaluate(() => actions['edge-line']());
  await page.locator('#edge-width').fill('1');
  await page.locator('#edge-distance').fill('2');
  await page.locator('#edge-colour').fill('#ffd100');
  await page.waitForFunction(() => !!document.querySelector('#edge-drawn path')?.getAttribute('d'));
  if (shots) await page.screenshot({ path: path.join(shots, 'edge-line.png') });
  await page.locator('#edge-apply').click();
  await page.waitForFunction(() => layers().length === 2);
  const line = await page.evaluate(() => {
    const l = layers()[1];
    return {
      kind: l.kind,
      fill: l.fill,
      stripes: l.lineStripes,
      x: l.x,
      y: l.y,
      w: l.w,
      h: l.h,
      selected: selected === l.id
    };
  });
  assert.equal(line.kind, 'line');
  assert.equal(line.fill, '#ffd100');
  assert.equal(line.selected, true);
  near(line.stripes![0].width, 5, 1e-6, 'width');
  // The middle of the line is 2.5 mm (12.5 units) inside every side.
  near(line.x, 312.5, 0.1, 'left');
  near(line.y, 262.5, 0.1, 'top');
  near(line.w, 175, 0.2, 'width of the ring');
  near(line.h, 75, 0.2, 'height of the ring');
  await page.evaluate(() => actions.undo());
  assert.equal(await page.evaluate(() => layers().length), 1, 'one undo takes the line away');

  // Shrinking by 2 mm: the same rectangle, 10 units smaller all round, with its look and name.
  await page.evaluate(() => {
    selected = layers()[0].id;
    render();
    return actions['grow-shape']();
  });
  await page.locator('#grow-by').fill('-2');
  await page.locator('#grow-apply').click();
  await page.waitForFunction(() => layers()[0].kind === 'polygon');
  const small = await page.evaluate(() => layers()[0]);
  assert.equal(small.name, 'Block');
  assert.equal(small.fill, '#1f3a93');
  near(small.x, 310, 0.1);
  near(small.w, 180, 0.2);
  near(small.h, 80, 0.2);

  // A panel: the line stays on the bodywork, along its edge.
  await page.evaluate(() => {
    selected = null;
    const largest = [...activeView()!.regions]
      .filter(r => r.role === 'body')
      .sort((a, b) => b.bounds.w * b.bounds.h - a.bounds.w * a.bounds.h)[0];
    selectedPaint = 'r:' + largest.id;
    render();
    return actions['edge-line']();
  });
  await page.waitForFunction(() => !!document.querySelector('#edge-drawn path')?.getAttribute('d'));
  if (shots) await page.screenshot({ path: path.join(shots, 'edge-line-panel.png') });
  await page.locator('#edge-apply').click();
  await page.waitForFunction(() => layers().length > 1);
  const inside = await page.evaluate(async () => {
    const { body } = await Geometry.colourAreas(
      { ...project!, views: { ...project!.views, [currentView]: [] } },
      currentView
    );
    let line = 0,
      kept = 0;
    for (const l of layers().slice(1)) {
      const shape = (await Geometry.layerShapes(l))[0].shape;
      line += await Geometry.area(shape);
      kept += await Geometry.area(await Geometry.run('boolean', shape, body, 'intersection'));
    }
    return {
      share: kept / line,
      points: layers()
        .slice(1)
        .reduce((n, l) => n + l.points!.length, 0)
    };
  });
  assert(inside.share > 0.985, 'the line is on the bodywork: ' + inside.share);
  assert(inside.points < 1500, inside.points + ' points');
  if (shots) await page.screenshot({ path: path.join(shots, 'edge-line-done.png') });
  assert.deepEqual(errors, []);
  console.log('PASS: line along the edge of shapes and panels, grow or shrink, curve fitting, undo.');
}
run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
