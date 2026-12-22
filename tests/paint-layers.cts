const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'paint-layers-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const click = (action: string) => clickAction(page, action);
const select = (key: string) => page.locator(`[data-paint-select="${key}"]`).click();
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile, PAINTSHOP_TEST_PDF: path.join(out, 'paint-layers.pdf') };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).openPropertyFolders(page);
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 150">' +
    Array.from(
      { length: 4 },
      (_, i) => `<rect x="${20 + i * 140}" y="30" width="100" height="80" fill="white" stroke="black"/>`
    ).join('') +
    '</svg>';
  await click('add-car');
  await page.locator('#car-name').fill('Grouped paint test');
  await page.locator('#choose-svg').click({ noWaitAfter: true });
  await page
    .locator('#car-file')
    .setInputFiles({ name: 'panels.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).detailedEditor(page);
  async function label(indices: number[], name: string) {
    for (const i of indices) await page.locator('[data-repair-check]').nth(i).check();
    await page.locator('#panel-label').click();
    await page.locator(`[data-part-label="${name}"]`).click();
  }
  await label([0, 1], 'Bodywork');
  await label([2], 'Wheels');
  await label([3], 'Lights');
  await page.locator('#apply-repair').click();
  assert.equal(await page.evaluate(() => preparing), false, 'import lands directly in editor');
  assert.equal(await page.locator('.paint-group').count(), 3);
  assert.equal(await page.evaluate(() => selectedPaint), 'g:Bodywork');
  await page.locator('[data-swatch="#9ed8f5"]').click();
  await select('g:Wheels');
  await page.locator('[data-swatch="#f28a35"]').click();
  await page.locator('[data-finish="Matte"]').click();
  assert.deepEqual(await page.evaluate(() => activeView()!.regions.map(r => r.colour || project!.base)), [
    '#9ed8f5',
    '#9ed8f5',
    '#f28a35',
    '#ffffff'
  ]);
  await page.locator('[data-paint-expand="Bodywork"]').click();
  const bodyIds = await page.evaluate(() =>
    activeView()!
      .regions.filter(r => r.partLabel === 'Bodywork')
      .map(r => r.id)
  );
  await select('r:' + bodyIds[1]);
  await page.locator('[data-swatch="#479b81"]').click();
  assert.deepEqual(await page.evaluate(() => activeView()!.regions.map(r => r.colour || project!.base)), [
    '#9ed8f5',
    '#479b81',
    '#f28a35',
    '#ffffff'
  ]);
  await click('undo');
  assert.equal(await page.evaluate(() => activeView()!.regions[1]!.colour), '#9ed8f5');
  await click('redo');
  assert.equal(await page.evaluate(() => activeView()!.regions[1]!.colour), '#479b81');
  async function pixels() {
    return page.evaluate(async () => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(V.standalone(project!, currentView))));
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 1000;
      c.height = 600;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, 1000, 600);
      return activeView()!.regions.map(r => [
        ...ctx.getImageData(Math.round(r.bounds.x + r.bounds.w / 2), Math.round(r.bounds.y + r.bounds.h / 2), 1, 1).data
      ]);
    });
  }
  assert.deepEqual(await pixels(), [
    [158, 216, 245, 255],
    [71, 155, 129, 255],
    [242, 138, 53, 255],
    [255, 255, 255, 255]
  ]);
  await page.locator('[data-paint-visible="g:Wheels"]').click();
  assert.deepEqual((await pixels())[2], [255, 255, 255, 255]);
  await page.locator('[data-paint-visible="g:Wheels"]').click();
  // Canvas selection selects the actual area, not every label.
  const p = await page.evaluate(() => {
    const r = activeView()!.regions[3]!,
      p = new DOMPoint(r.bounds.x + r.bounds.w / 2, r.bounds.y + r.bounds.h / 2).matrixTransform(
        document.querySelector<SVGSVGElement>('#artboard')!.getScreenCTM()!
      );
    return { x: p.x, y: p.y, id: r.id };
  });
  await page.mouse.click(p.x, p.y);
  assert.equal(await page.evaluate(() => selectedPaint), 'r:' + p.id);
  await page.locator('[data-swatch="#f3d36a"]').click();
  // Per-label colours and finishes persist in project packages and saved liveries.
  const pkg = path.join(out, 'paint-layers.sfpaint');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, pkg);
  await click('sharing');
  await click('export-project');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Package exported.');
  await click('close-dialog');
  await page.locator('#package-file').setInputFiles(pkg);
  await arrived(page);
  assert.equal(await page.evaluate(() => activeView()!.regions.find(r => r.partLabel === 'Wheels')!.finish), 'Matte');
  assert(
    await page.evaluate(() => {
      const l = M.liveryFromProject(project!, 'Grouped');
      const fresh = M.clone(project!);
      fresh.template.views[currentView]!.regions.forEach(r => {
        delete r.colour;
        delete r.finish;
      });
      const applied = M.applyLivery(fresh, { ...l, panelPaints: M.validatePanelPaints(l.panelPaints) });
      return (
        JSON.stringify(applied.template.views[currentView]!.regions.map(r => r.colour)) ===
        JSON.stringify(activeView()!.regions.map(r => r.colour))
      );
    })
  );
  await click('pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  assert(await page.evaluate(() => makeReport().includes('Wheels') && makeReport().includes('Matte')));
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.equal(await page.evaluate(() => preparing), false);
  assert.equal(await page.locator('.paint-group').count(), 3);
  assert.equal(await page.evaluate(() => activeView()!.regions.find(r => r.partLabel === 'Wheels')!.colour), '#f28a35');
  if (process.env.PAINTABILITY_LIBRARY) {
    const lib = JSON.parse(await fs.readFile(process.env.PAINTABILITY_LIBRARY, 'utf8')),
      p = lib.projects.find((p: Livery.Project) => p.template.name === 'Test');
    await page.evaluate(p => {
      setProject(p);
      preparing = true;
      render();
    }, p);
    await click('repair-template');
    await page.locator('#apply-repair').click();
    await select('g:Bodywork');
    await page.locator('[data-swatch="#9ed8f5"]').click();
    await select('g:Wheels');
    await page.locator('[data-swatch="#273442"]').click();
    await select('g:Lights');
    await page.locator('[data-swatch="#f3d36a"]').click();
    await page.locator('[data-paint-expand="Bodywork"]').click();
    await select('g:Bodywork');
    await page.screenshot({ path: path.join(out, '12-label-paint-layers.png') });
  }
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: direct-to-editor import, label groups, individual areas, paint isolation/pixels, canvas selection, visibility, undo/redo, restart, package, livery and PDF.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'paint-layers-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
