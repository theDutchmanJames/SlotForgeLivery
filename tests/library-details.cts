const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'details-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
const click = (a: string) => clickAction(page, a);
async function edit(tab: string, id: string) {
  await page.evaluate(tab => openLibrary(tab), tab);
  await page.locator(`[data-library-edit="${id}"]`).click();
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await page.evaluate(() => {
    const view = V.importSVG(
        '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="600" fill="white"/></svg>'
      ),
      template = {
        id: 'car',
        name: 'Original car',
        scale: '1:32',
        views: { left: view },
        creator: '',
        description: ''
      };
    store.templates.push(M.clone(template));
    setProject(M.newProject(template));
    preparing = false;
    project!.views.left = [M.layer('rect', { name: 'Original shape' })];
    store.liveries.push({ ...M.liveryFromProject(project!, 'Original livery'), id: 'livery' });
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    store.assets.push(
      { id: 'shape', name: 'Original shape', type: 'shape', layer: M.clone(layers()[0]) },
      { id: 'image', name: 'Original image', type: 'image', src: c.toDataURL(), width: 2, height: 2 },
      { ...M.groupAsset([layers()[0], M.layer('ellipse')], 'Original group'), id: 'group' }
    );
    render();
  });
  const original = await page.evaluate(() => M.clone(project));
  await edit('templates', 'car');
  await page.locator('#library-detail-name').fill('Discarded');
  await page.locator('#library-details-cancel').click();
  assert.equal(await page.evaluate(() => store.templates[0].name), 'Original car');
  assert(await page.locator('#library-search').isVisible());
  await page.locator('[data-library-edit="car"]').click();
  await page.locator('#library-detail-name').fill('   ');
  await page.locator('#library-details-save').click();
  assert(await page.locator('#library-detail-name').isVisible());
  assert.equal(await page.evaluate(() => store.templates[0].name), 'Original car');
  await page.locator('#library-detail-name').fill('  Renamed car  ');
  await page.locator('#library-detail-scale').fill('1:24');
  await page.locator('#library-detail-creator').fill('James');
  await page.locator('#library-detail-description').fill('Vintage coupe <script>text only</script>');
  await page.locator('#library-details-save').click();
  assert.equal(await page.evaluate(() => store.templates[0].name), 'Renamed car');
  assert.equal(await page.evaluate(() => store.templates[0].scale), '1:24');
  assert.deepEqual(await page.evaluate(() => project), original);
  await page.locator('#library-search').fill('Vintage');
  await page.locator('#library-sort').selectOption('za');
  await page.locator('[data-library-edit="car"]').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#library-search').inputValue(), 'Vintage');
  assert.equal(await page.locator('#library-sort').inputValue(), 'za');
  // Save metadata for each asset kind without modifying its image/shape contents.
  for (const id of ['shape', 'image', 'group']) {
    const before = await page.evaluate(async id => M.clone(await libraryClient.hydrate(store, 'assets', id)), id);
    await edit('assets', id);
    await page.locator('#library-detail-name').fill('New ' + id);
    await page.locator('#library-detail-creator').fill('Artist ' + id);
    await page.locator('#library-detail-description').fill('Reusable ' + id);
    await page.locator('#library-details-save').click();
    const after = await page.evaluate(id => M.clone(store.assets.find(a => a.id === id)), id);
    assert(after, 'the asset is still in the library');
    for (const k of ['layer', 'layers', 'src', 'width', 'height'])
      assert.deepEqual((after as Livery.Asset & Record<string, unknown>)[k], before[k]);
    assert.equal(after.name, 'New ' + id);
  }
  await edit('liveries', 'livery');
  await page.locator('#library-detail-name').fill('Race livery');
  await page.locator('#library-detail-creator').fill('James');
  await page.locator('#library-detail-description').fill('Season scheme');
  await page.locator('#library-detail-paints').fill('Blue paint 123');
  await page.locator('#library-detail-notes').fill('Mask body before stripes.');
  await page.screenshot({ path: path.join(out, '30-library-details.png') });
  await page.locator('#library-details-save').click();
  assert.deepEqual(await page.evaluate(() => project), original);
  await page.evaluate(() => openLibrary('assets'));
  await page.locator('[data-library-use="shape"]').click();
  assert.equal(await page.evaluate(() => selection()!.name), 'New shape');
  // Saving template preparation must not revert a library rename or its descriptive fields.
  await page.evaluate(() => {
    preparing = true;
    render();
  });
  await click('finish-preparation');
  assert.equal(await page.evaluate(() => store.templates[0].name), 'Renamed car');
  assert.equal(await page.evaluate(() => store.templates[0].scale), '1:24');
  assert.equal(await page.evaluate(() => store.templates[0].creator), 'James');
  const pkg = path.join(out, 'library-details.sfpaint');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, pkg);
  await page.evaluate(() =>
    exportPackage(
      'library',
      { templates: store.templates, liveries: store.liveries, assets: store.assets, projects: [] },
      'Details test'
    )
  );
  await page.locator('#package-file').setInputFiles(pkg);
  await arrived(page);
  assert(
    await page.evaluate(() =>
      store.assets.slice(3).every(a => a.creator === 'Artist ' + a.type.replace('shape', 'shape'))
    )
  );
  // The same car is not added twice; its details still travel in the package as text only.
  assert.equal(await page.evaluate(() => store.templates.length), 1);
  const shared = JSON.parse(await fs.readFile(pkg, 'utf8'));
  assert.equal(
    await page.evaluate(t => validateTemplate(t).description, shared.data.templates[0]),
    'Vintage coupe <script>text only</script>'
  );
  assert.equal(await page.evaluate(() => store.liveries[1].paints), 'Blue paint 123');
  assert.equal(await page.evaluate(() => store.liveries[1].creator), 'James');
  assert.equal(await page.evaluate(() => store.assets[5].description), 'Reusable group');
  const saved = await page.evaluate(async () =>
    M.clone(
      await libraryClient.materialize(store, {
        templates: store.templates,
        liveries: store.liveries,
        assets: store.assets
      })
    )
  );
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.deepEqual(
    await page.evaluate(() =>
      libraryClient.materialize(store, { templates: store.templates, liveries: store.liveries, assets: store.assets })
    ),
    saved
  );
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: details on cars/liveries/shapes/images/groups, validation, cancel/Escape, search context, independent projects, renamed placement, preparation retention, package round-trip and restart.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'details-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
