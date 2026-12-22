// Combining shapes (join, cut out with holes, overlap, text into a shape), snapping to a panel's
// real edge while drawing and moving, and aligning by what shows instead of by boxes.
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
const near = (a: number, b: number, within: number, what: string) =>
  assert(Math.abs(a - b) <= within, `${what}: ${a} ≈ ${b}`);
/** Puts layers on the view and selects them all. */
const put = (make: string) =>
  page.evaluate(code => {
    const list = new Function('M', 'return ' + code)(M) as Livery.Layer[];
    mutate(() => (project!.views[currentView] = list));
    selected = list[list.length - 1].id;
    multiSelected.clear();
    if (list.length > 1) list.forEach(l => multiSelected.add(l.id));
    render();
  }, make);
const areaOf = (i = 0) =>
  page.evaluate(async n => Geometry.area((await Geometry.layerShapes(layers()[n])).at(-1)!.shape), i);
const RECTS = `[M.layer('rect', { name: 'Low', fill: '#1f3a93', x: 300, y: 250, w: 200, h: 100 }), M.layer('ellipse', { name: 'High', fill: '#d6383e', x: 360, y: 270, w: 60, h: 60 })]`;
async function run() {
  await fs.mkdir(out, { recursive: true });
  const env = { ...process.env, PAINTSHOP_TEST_DATA: tidy(path.join(out, 'profile-combine-' + Date.now())) } as Record<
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
  const disc = Math.PI * 900;

  // Cut out: a rectangle with a round hole, one editable shape with the lowest one's look.
  await put(RECTS);
  assert.equal(await page.locator('[data-action="shapes-cut"]').first().isVisible(), true, 'the panel offers it');
  await page.evaluate(() => actions['shapes-cut']());
  const cut = await page.evaluate(() =>
    layers().map(l => ({ kind: l.kind, name: l.name, fill: l.fill, n: l.points?.length }))
  );
  assert.deepEqual([cut.length, cut[0].kind, cut[0].name, cut[0].fill], [1, 'polygon', 'Low', '#1f3a93']);
  near(await areaOf(), 20000 - disc, 40, 'the hole is gone from the area');
  // The canvas shows the hole, and nothing of the slit that reaches it.
  const drawn = await page.evaluate(async () => {
    const l = { ...layers()[0], fill: '#000000' },
      image = new Image(),
      z = 8;
    image.src =
      'data:image/svg+xml,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${200 * z}" height="${100 * z}" viewBox="300 250 200 100">${V.layerMarkup(l, false, {})}</svg>`
      );
    await image.decode();
    const c = document.createElement('canvas');
    c.width = 200 * z;
    c.height = 100 * z;
    const x = c.getContext('2d')!;
    x.drawImage(image, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let inside = 0,
      faint = 0;
    for (let i = 0; i < c.width * c.height; i++) {
      const px = (i % c.width) / z,
        py = Math.floor(i / c.width) / z,
        r = Math.hypot(px - 90, py - 50),
        a = d[4 * i + 3];
      if (r < 29 && a > 8) inside++;
      if (r > 31 && px > 1 && px < 199 && py > 1 && py < 99 && a < 247) faint++;
    }
    return { inside, faint };
  });
  assert.deepEqual(drawn, { inside: 0, faint: 0 }, 'a clean hole and no visible slit');
  // It survives a save as a file would do it, and one undo brings both shapes back.
  assert.equal(await page.evaluate(() => validateProject(M.clone(project!)).views[currentView].length), 1);
  await page.evaluate(() => actions.undo());
  assert.equal(await page.evaluate(() => layers().length), 2);

  // Join and overlap.
  await put(RECTS.replace('x: 360', 'x: 470'));
  await page.evaluate(() => actions['shapes-join']());
  const sector = await page.evaluate(
    async () => await Geometry.area((await Geometry.layerShapes(layers()[0]))[0].shape)
  );
  near(sector, 20000 + disc / 2, 40, 'joined');
  await put(RECTS.replace('x: 360', 'x: 470'));
  await page.evaluate(() => actions['shapes-overlap']());
  near(await areaOf(), disc / 2, 20, 'the overlap');
  await put(RECTS.replace('x: 360', 'x: 700'));
  await page.evaluate(() => actions['shapes-overlap']());
  assert.equal(await page.evaluate(() => layers().length), 2, 'nothing in common: nothing changes');
  assert.match((await page.locator('#toast').textContent())!, /do not overlap/);

  // A number cut out of a stripe: 0 and 8 keep their insides, and the letters' area is gone.
  await put(
    `[M.layer('rect', { name: 'Band', fill: '#1f3a93', x: 300, y: 250, w: 260, h: 100 }), M.layer('text', { name: 'Number', text: '80', fill: '#ffffff', x: 370, y: 262, w: 110, h: 76 })]`
  );
  const letters = await areaOf(1);
  await page.evaluate(() => actions['shapes-cut']());
  const pieces = await page.evaluate(async () => {
    let area = 0;
    for (const l of layers()) area += await Geometry.area((await Geometry.layerShapes(l)).at(-1)!.shape);
    return { n: layers().length, area, group: !!layers()[0].groupId };
  });
  assert.equal(pieces.n, 4, 'the band and the three insides of 8 and 0');
  assert(pieces.group, 'several pieces stay together as a group');
  near(pieces.area, 26000 - letters, 60, 'the letters are cut out');
  if (shots) await page.screenshot({ path: path.join(shots, 'combine-cut.png') });
  await put(`[M.layer('text', { name: 'Name', text: 'OK', fill: '#d6383e', x: 400, y: 280, w: 90, h: 50 })]`);
  const text = await areaOf();
  await page.evaluate(() => actions['to-shape']());
  const turned = await page.evaluate(async () => {
    let area = 0;
    for (const l of layers()) area += await Geometry.area((await Geometry.layerShapes(l)).at(-1)!.shape);
    return { kinds: layers().map(l => l.kind), area };
  });
  assert.deepEqual(turned.kinds, ['polygon', 'polygon']);
  near(turned.area, text, 15, 'the letters keep their size');

  // Align by what shows: a number is centred on its digits, not on its box.
  await put(
    `[M.layer('rect', { name: 'Plate', fill: '#ffffff', x: 300, y: 250, w: 120, h: 120 }), M.layer('text', { name: 'One', text: '7', fill: '#111111', x: 460, y: 300, w: 50, h: 80 })]`
  );
  await page.locator('[data-align="middle"]').click();
  await page.waitForFunction(() => layers()[1].y !== 300);
  const middles = await page.evaluate(async () => {
    const list = [];
    for (const l of layers()) {
      const b = Geometry.bounds((await Geometry.layerShapes(l)).at(-1)!.shape)!;
      list.push(b.y + b.h / 2);
    }
    return list;
  });
  near(middles[0], middles[1], 0.15, 'the middles of what shows');

  // Snap: a point drawn near a panel's edge lands on it; so does a corner that is moved there.
  await page.evaluate(() => {
    mutate(() => (project!.views[currentView] = []));
    $('#snap').checked = true;
    render();
  });
  await page.waitForFunction(() => panelEdges().length > 0, null, { timeout: 30000 });
  const spot = await page.evaluate(() => {
    // A slanted stretch of an edge, away from the grid.
    const c = [...panelEdges()].sort((a, b) => b.length - a.length)[0];
    for (let i = 0; i < c.length - 2; i += 2) {
      const dx = c[i + 2] - c[i],
        dy = c[i + 3] - c[i + 1],
        l = Math.hypot(dx, dy);
      if (l > 6 && Math.abs(dx) > 2 && Math.abs(dy) > 2) {
        const x = c[i] + dx / 2 - (dy / l) * 2.5,
          y = c[i + 1] + dy / 2 + (dx / l) * 2.5,
          s = new DOMPoint(x, y).matrixTransform((art as SVGGraphicsElement).getScreenCTM()!);
        return { x: s.x, y: s.y };
      }
    }
    return null;
  });
  assert(spot, 'a slanted edge to draw on');
  await page.evaluate(() => {
    tool = 'line';
    render();
  });
  await page.mouse.click(spot.x, spot.y);
  const onEdge = await page.evaluate(() => {
    const p = drawPoints[0] as Livery.Point;
    return { d: nearestEdge(p, 50)!.d, grid: p.x % 10 === 0 && p.y % 10 === 0 };
  });
  near(onEdge.d, 0, 1e-6, 'the point is on the edge');
  assert.equal(onEdge.grid, false);
  const moved = await page.evaluate(() => {
    actions['cancel-draw']();
    const e0 = panelEdges()[0],
      l = M.layer('rect', { x: 0, y: 0, w: 40, h: 30, rotation: 12 }),
      c = M.layerCorners(l)[0],
      move = edgeMove([l], e0[0] - c.x + 1, e0[1] - c.y + 1)!;
    return nearestEdge({ x: move.at.x, y: move.at.y }, 5)!.d;
  });
  near(moved, 0, 1e-6, 'a moved corner lands on the edge');
  assert.deepEqual(errors, []);
  console.log('PASS: join, cut out with holes, overlap, text into a shape, snap to panel edges, align by what shows.');
}
run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
