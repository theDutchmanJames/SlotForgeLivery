// Exact shapes (renderer/geometry.ts, the native engine): the area each colour covers agrees
// with what the canvas draws, for turned, warped, curved, bent, outlined and shadowed artwork;
// and the Print pack's cut file has a shape per ticked mask at the size of the model.
const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out = path.join(root, 'test-output'),
  data = tidy(path.join(out, 'profile-cut-' + Date.now())),
  file = tidy(path.join(out, 'cut-' + Date.now() + '.svg'));
const errors: string[] = [];
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
// The width in mm of a group's shape, from its path.
const widthOf = (svg: string, name: string) => {
  const d = svg.match(new RegExp(`<g id="${name}"><path[^>]* d="([^"]+)"`))?.[1];
  assert(d, 'the cut file has ' + name);
  const xs = [...d.matchAll(/[ML](-?[\d.]+) /g)].map(m => Number(m[1]));
  return Math.max(...xs) - Math.min(...xs);
};
async function run() {
  await fs.mkdir(out, { recursive: true });
  const env = { ...process.env, PAINTSHOP_TEST_DATA: data, PAINTSHOP_TEST_CUT: file } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
    args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env,
    timeout: 30000
  });
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  const engine = await page.evaluate(() => Geometry.status());
  assert.equal(engine.available, true, engine.reason);

  // Reading paths: curves, arcs with joined flags, relative and repeated commands.
  const paths = await page.evaluate(async () => {
    const area = async (d: string) => Geometry.area(await Geometry.run('union', [Geometry.flatten(d)], 'nonzero'));
    return {
      square: await area('m10 10h10v10h-10z'),
      circle: await area('M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50Z'),
      joined: await area('M0 50a50 50 0 11100 0a50 50 0 11-100 0Z'),
      curve: await area('M0 0C0 100 100 100 100 0Z'),
      smooth: await area('M0 0Q25 50 50 0T100 0L100 -50L0 -50Z')
    };
  });
  const near = (a: number, b: number, within: number) => assert(Math.abs(a - b) <= within, `${a} ≈ ${b}`);
  near(paths.square, 100, 1e-6);
  // Curves are followed to within 0.02 units, just inside: a circle this size loses about 4.
  near(paths.circle, Math.PI * 2500, 5);
  near(paths.joined, Math.PI * 2500, 5);
  near(paths.curve, 6000, 2);
  near(paths.smooth, 5000, 2);

  // A stock car with the hard cases on it.
  await page.evaluate(async () => {
    await showShowroom();
    await startStockCar();
  });
  await page.waitForFunction(() => !!project && !setup);
  const colours = await page.evaluate(async () => {
    const b = activeView()!.bounds!,
      { x, y } = b;
    mutate(() => {
      project!.base = '#e9e4d8';
      project!.template.views[currentView]!.realWidthMm = 140;
      project!.views[currentView] = [
        M.layer('rect', { fill: '#1f3a93', x: x + 100, y: y + 80, w: 400, h: 60, rotation: -8 }),
        M.layer('ellipse', {
          fill: '#f28a35',
          x: x + 300,
          y: y + 60,
          w: 130,
          h: 110,
          outlineWidth: 6,
          outlineColour: '#6b2fa0'
        }),
        M.lineFromPoints(
          [
            { x: x + 20, y: y + 150, out: { x: x + 200, y: y + 40 } },
            { x: x + 600, y: y + 140, in: { x: x + 400, y: y + 220 } }
          ],
          { fill: '#d6383e', lineStripes: [{ width: 14 }, { width: 4, colour: '#6b2fa0' }, { width: 14 }], lineGap: 5 }
        ),
        M.layer('text', {
          text: '28',
          fill: '#ffd100',
          x: x + 310,
          y: y + 70,
          w: 110,
          h: 90,
          outlineWidth: 4,
          outlineColour: '#1f3a93',
          shadowX: 5,
          shadowY: 5,
          shadowColour: '#6b2fa0'
        }),
        M.layer('text', {
          text: 'GULF RACING',
          textBend: 0.5,
          fill: '#2b8887',
          x: x + 480,
          y: y + 60,
          w: 200,
          h: 40,
          rotation: 5
        }),
        M.layer('rect', { fill: '#2b8887', x: x + 520, y: y + 110, w: 120, h: 50, skewX: 15, skewY: -8, pinchX: 0.4 })
      ];
    });
    render();
    const Z = 3,
      W = 1000 * Z,
      H = 600 * Z,
      picture = async (content: string) => {
        const image = new Image();
        image.src =
          'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 1000 600"><rect width="1000" height="600" fill="#fff"/>${content}</svg>`
          );
        await image.decode();
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, W, H).data;
      },
      drawn = (hex: string, ink: string) =>
        picture(V.renderView(isolateColour(project!, hex, '#ffffff', ink), currentView, { id: 'cut-test' })),
      { colours } = await Geometry.colourAreas(project!, currentView),
      result: { hex: string; area: number; outside: number; missing: number }[] = [];
    for (const [hex, shape] of colours) {
      const mine = await picture(
          `<path fill-rule="evenodd" d="${shape.map(c => 'M' + Array.from(c).join(' ') + 'Z').join('')}"/>`
        ),
        black = await drawn(hex, '#000000'),
        white = await drawn(hex, '#ffffff');
      let area = 0,
        outside = 0,
        missing = 0;
      for (let i = 0; i < mine.length; i += 4) {
        const a = mine[i] < 128,
          b = white[i] - black[i] > 128;
        area += Number(a);
        outside += Number(b && !a);
        missing += Number(a && !b);
      }
      result.push({ hex, area, outside: outside / area, missing: missing / area });
    }
    return result;
  });
  assert(colours.length >= 7, 'every colour has an area');
  for (const c of colours) {
    // Only the pixels along the edge may fall outside; the drawing's own detail lines cover some paint.
    assert(c.outside < 0.03, `${c.hex}: ${(c.outside * 100).toFixed(2)} % drawn outside the exact shape`);
    assert(c.missing < 0.12, `${c.hex}: ${(c.missing * 100).toFixed(2)} % of the exact shape not drawn`);
  }

  // The Print pack: tick only one view's masks, no overlap, and save.
  const base = await page.evaluate(() => {
    actions['print-pack']();
    const off = packPages()
      .filter(pg => pg.id.startsWith('mask:') && !pg.id.startsWith('mask:#e9e4d8'))
      .map(pg => pg.id);
    savePack({ off, settings: { overlap: 0, bothSides: false, simple: false, outline: false } });
    renderPack();
    return {
      names: packPages()
        .filter(pg => pg.id.startsWith('mask:'))
        .map(pg => pg.title),
      view: M.LABELS[currentView]
    };
  });
  await page.locator('[data-pack-overlap="0"]').click();
  await page.locator('[data-pack-cut="svg"]').click();
  await page.waitForFunction(
    () => /^Cut file saved: 1 mask/.test(document.querySelector('#toast')!.textContent!),
    null,
    {
      timeout: 60000
    }
  );
  let svg = await fs.readFile(file, 'utf8');
  assert.match(
    svg,
    /^<\?xml[^>]*\?>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="[\d.]+mm" height="[\d.]+mm" viewBox=/
  );
  assert.equal(/<text|<image|font/.test(svg), false, 'shapes only');
  // This view is 140 mm wide on the model: the cut shape is the base colour's area at that scale.
  const wide = await page.evaluate(async () => {
    const { colours } = await Geometry.colourAreas(project!, currentView);
    return Geometry.bounds(colours.get('#e9e4d8')!)!.w * M.mmPerUnit(activeView()!)!;
  });
  assert(wide > 130 && wide <= 140, 'the bodywork is most of the car: ' + wide);
  const name = '[^"]*' + base.view,
    plain = widthOf(svg, name);
  // Slivers at the nose and tail that no knife can cut are left out.
  assert(plain <= wide + 0.01 && plain > wide - 4, `${plain} mm of ${wide} mm`);
  // With 0.5 mm overlap every opening is 0.5 mm wider on each side.
  await page.locator('[data-pack-overlap="0.5"]').click();
  await fs.rm(file);
  await page.locator('[data-pack-cut="svg"]').click();
  await page.waitForFunction(() => /Cut file saved/.test(document.querySelector('#toast')!.textContent!), null, {
    timeout: 60000
  });
  for (let i = 0; i < 50 && !(await fs.stat(file).catch(() => null)); i++) await page.waitForTimeout(100);
  svg = await fs.readFile(file, 'utf8');
  near(widthOf(svg, name), plain + 1, 0.05);
  // DXF: the same shape in mm, one layer per mask, closed polylines.
  await fs.rm(file);
  await page.evaluate(() => toast(''));
  await page.locator('[data-pack-cut="dxf"]').click();
  await page.waitForFunction(() => /Cut file saved/.test(document.querySelector('#toast')!.textContent!), null, {
    timeout: 60000
  });
  const dxf = (await fs.readFile(file, 'utf8')).split('\r\n'),
    xs = dxf.flatMap((line, i) => (line === 'VERTEX' ? [Number(dxf[i + 4])] : []));
  assert.equal(dxf.filter(x => x === 'POLYLINE').length, (svg.match(/M/g) || []).length, 'every outline is in the DXF');
  near(Math.max(...xs) - Math.min(...xs), plain + 1, 0.05);
  // The printed mask is the exact shape too, overlap included.
  await page.waitForFunction(
    () => /0\.5 mm overlap/.test(packPages().find(pg => pg.id.startsWith('mask:#e9e4d8'))!.html),
    null,
    { timeout: 60000 }
  );

  // The Workshop tab: square cm and paint per colour, once the sizes are known.
  await page.evaluate(() => {
    leavePack();
    render();
    showInspectorTab('workshop');
  });
  await page.waitForFunction(
    () =>
      /cm² · (about|less than) \d+ ml/.test(document.querySelector('[data-paint-area="#e9e4d8"]')?.textContent || ''),
    null,
    { timeout: 60000 }
  );
  const cm2 = await page.evaluate(async () => (await paintAmounts(project!)).cm2.get('#e9e4d8')!);
  assert(cm2 > 5 && cm2 < 20, 'one side of a 1:32 car: ' + cm2 + ' cm²');
  assert.deepEqual(errors, []);
  console.log('PASS: exact shapes match the drawing; cut file per mask at model size, with overlap.');
}
run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
