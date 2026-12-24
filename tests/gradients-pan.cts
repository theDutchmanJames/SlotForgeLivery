const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'gradients-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile, PAINTSHOP_TEST_PDF: path.join(out, 'gradients.pdf') };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).openPropertyFolders(page);
}
async function pixels(effects = false) {
  return page.evaluate(async effects => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(V.standalone(project!, currentView, 'test', { effects }));
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1000, 600);
    return [
      [180, 300],
      [500, 300],
      [820, 300],
      [500, 220],
      [500, 380]
    ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
  }, effects);
}
async function change(selector: string, value: string) {
  await page.locator(selector).evaluate((el, value) => {
    (el as HTMLInputElement).value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await page.evaluate(() => {
    const v = V.importSVG(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect x="100" y="100" width="800" height="400" fill="white"/></svg>'
    );
    setProject(M.newProject({ id: M.uid(), name: 'Gradient test', views: { left: v }, scale: '1:32' }));
    preparing = false;
    selectedPaint = null;
    render();
  });
  // Temporary pan must not draw, recolour, change selection or consume undo.
  for (const mode of ['select', 'rect', 'polygon', 'paint'])
    for (const ctrl of [false, true]) {
      await page.evaluate(mode => {
        tool = mode;
        viewBox = { x: 0, y: 0, w: 1000, h: 600 };
        drawPoints = mode === 'polygon' ? [{ x: 200, y: 200 }] : [];
        render();
      }, mode);
      const before = await page.evaluate(() => ({
        p: JSON.stringify(project),
        undo: undo.length,
        selected,
        drawPoints
      }));
      const b = await page.locator('#artboard').boundingBox();
      assert(b, 'the artboard is on screen');
      await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.4);
      if (ctrl) await page.keyboard.down('Control');
      await page.mouse.down({ button: ctrl ? 'left' : 'middle' });
      await page.mouse.move(b.x + b.width * 0.4 + 70, b.y + b.height * 0.4 + 25, { steps: 4 });
      await page.mouse.up({ button: ctrl ? 'left' : 'middle' });
      if (ctrl) await page.keyboard.up('Control');
      assert(await page.evaluate(() => viewBox.x !== 0));
      assert.deepEqual(
        await page.evaluate(() => ({ p: JSON.stringify(project), undo: undo.length, selected, drawPoints })),
        before
      );
    }
  await page.evaluate(() => {
    drawPoints = [];
    tool = 'select';
    fit();
    selectedPaint = null;
    render();
  });
  await page.locator('[data-fill-type="gradient"]').click();
  await change('[data-stop-colour="0"]', '#ff0000');
  await change('[data-stop-colour="1"]', '#0000ff');
  await page.locator('[data-add-stop]').click();
  await change('[data-stop-colour="1"]', '#00ff00');
  assert.equal(await page.evaluate(() => project!.gradient!.stops.length), 3);
  let px = await pixels();
  assert(px[0][0] > px[0][2]);
  assert(px[1][1] > 240);
  assert(px[2][2] > px[2][0]);
  await change('#gradient-strength', '0');
  assert.deepEqual((await pixels())[1], [255, 255, 255, 255]);
  await change('#gradient-strength', '100');
  await change('#gradient-angle', '90');
  px = await pixels();
  assert(px[3][0] > px[3][2]);
  assert(px[4][2] > px[4][0]);
  const count = await page.evaluate(() => undo.length);
  await page.locator('#gradient-angle').evaluate(el => {
    (el as HTMLInputElement).value = '20';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    (el as HTMLInputElement).value = '35';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.equal(await page.evaluate(() => undo.length), count + 1);
  await page.locator('[data-effect="Metallic"]').click();
  assert.notDeepEqual(await pixels(true), await pixels(false));
  await page.locator('#paint-preview').uncheck();
  assert.equal(await page.evaluate(() => store.settings!.paintPreview), false);
  assert.equal(await page.locator('#artboard pattern').count(), 0);
  await page.locator('#paint-preview').check();
  assert((await page.locator('#artboard pattern').count()) > 0);
  // Stops and style survive switching to solid and back, and library validation.
  const gradient = await page.evaluate(() => M.clone(project!.gradient));
  await page.locator('[data-fill-type="solid"]').click();
  await page.locator('[data-fill-type="gradient"]').click();
  assert.deepEqual(await page.evaluate(() => project!.gradient), gradient);
  await page.evaluate(() => {
    addLayer(M.layer('rect', { x: 200, y: 200, w: 300, h: 200, fill: '#e5484d' }));
  });
  await page.locator('[data-fill-type="gradient"]').click();
  await page.locator('[data-add-stop]').click();
  await change('[data-stop-colour="1"]', '#f3d36a');
  await change('#gradient-angle', '25');
  await page.locator('[data-effect="Pearl"]').click();
  assert(
    await page.evaluate(() => {
      const l = selection()!,
        saved = M.validateLayer(l),
        asset = M.groupAsset([l], 'Gradient badge'),
        placed = M.placeGroup(asset, 0, 0);
      return JSON.stringify(saved.gradient) === JSON.stringify(l.gradient) && placed[0]!.gradient!.stops.length === 3;
    })
  );
  // Per-label gradient is continuous across disjoint panels and persists in packages/liveries.
  await page.evaluate(() => {
    layers().length = 0;
    const a = activeView()!.regions[0]!;
    a.partLabel = 'Bodywork';
    const b = M.clone(a);
    b.id = M.uid();
    a.bounds = { x: 100, y: 100, w: 350, h: 400 };
    a.markup = '<rect data-geometry="true" x="100" y="100" width="350" height="400"/>';
    b.bounds = { x: 550, y: 100, w: 350, h: 400 };
    b.markup = '<rect data-geometry="true" x="550" y="100" width="350" height="400"/>';
    activeView()!.regions.push(b);
    selected = null;
    selectPaint('g:Bodywork');
  });
  await page.locator('[data-fill-type="gradient"]').click();
  await change('#gradient-angle', '0');
  await change('[data-stop-colour="0"]', '#ff0000');
  await change('[data-stop-colour="1"]', '#00ff00');
  await change('[data-stop-colour="2"]', '#0000ff');
  px = await pixels();
  assert(px[0][0] > px[0][2]);
  assert(px[2][2] > px[2][0]);
  assert(await page.evaluate(() => activeView()!.regions.every(r => r.gradient!.scope === 'label')));
  assert(
    await page.evaluate(() => {
      const imported = validateProject(project!),
        l = validateLivery(M.liveryFromProject(project!, 'Gradient livery')),
        applied = M.applyLivery(M.clone(project!), l);
      return (
        imported.gradient!.stops.length === 3 &&
        imported.template.views.left!.regions.every(r => r.gradient!.scope === 'label') &&
        applied.template.views.left!.regions.every(r => r.gradient!.stops.length === 3)
      );
    })
  );
  for (let i = 3; i < 8; i++) await page.locator('[data-add-stop]').click();
  assert(await page.locator('[data-add-stop]').isDisabled());
  for (let i = 8; i > 2; i--) await page.locator('[data-remove-stop="1"]').click();
  assert(await page.locator('[data-remove-stop="0"]').isDisabled());
  await page.screenshot({ path: path.join(out, '22-gradients.png') });
  assert(
    await page.evaluate(
      () =>
        makeReport().includes('Gradient ·') &&
        makeReport().includes('<linearGradient') &&
        !makeReport().includes('-shine')
    )
  );
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).clickAction(page, 'pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  assert.equal((await fs.readFile(path.join(out, 'gradients.pdf'))).subarray(0, 4).toString(), '%PDF');
  const saved = await page.evaluate(() => M.clone(project));
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.deepEqual(await page.evaluate(() => project), saved);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: middle/Ctrl pan across tools, gradient pixels/angle/strength/stops, live undo, optional finish cues, library and livery validation, labelled gradients, PDF and restart.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'gradients-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
