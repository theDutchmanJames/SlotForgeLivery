const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'sharing-theme-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
const click = (action: string) => clickAction(page, action);
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  const svg = await fs.readFile(path.join(__dirname, 'fixtures/car.svg'), 'utf8');
  await page.evaluate(svg => {
    const view = V.importSVG(svg),
      t = { id: M.uid(), name: 'Club coupe', views: { left: view }, scale: '1:32' };
    store.templates.push(t);
    setProject(M.newProject(t));
    preparing = false;
    const artwork = [
      M.layer('rect', { fill: '#e5484d' }),
      M.layer('ellipse', { fill: '#f3d36a', x: 410, rotation: 20 })
    ];
    project!.views.left = M.placeGroup(M.groupAsset(artwork, 'Club badge'));
    store.assets.push(M.groupAsset(artwork, 'Club badge'));
    store.liveries.push(M.liveryFromProject(project!, 'Club racing'));
    for (let i = 0; i < 25; i++)
      store.assets.push({
        id: M.uid(),
        name: 'Stripe ' + String(i + 1).padStart(2, '0'),
        type: 'shape',
        layer: M.layer('rect', { w: 200, h: 40, rotation: i, fill: i % 2 ? '#e5484d' : '#9ed8f5' })
      });
    changed();
    render();
  }, svg);
  const artworkBefore = await page.evaluate(() => JSON.stringify(project));
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).chooseTone(page, 'light');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(241, 239, 234)');
  assert.equal(await page.evaluate(() => JSON.stringify(project)), artworkBefore, 'theme never changes artwork');
  await click('library');
  assert(await page.locator('#garage-page').isVisible(), 'the library is a section of the Garage page');
  await page.locator('[data-library-tab="assets"]').click();
  assert.equal(await page.locator('.library-card').count(), 26);
  await page.locator('#library-search').fill('stripe 02');
  assert.equal(await page.locator('.library-card').count(), 1);
  await page.locator('#library-search').fill('');
  await page.locator('#library-sort').selectOption('za');
  assert.equal(await page.locator('.library-card strong').first().textContent(), 'Stripe 25');
  await page.screenshot({ path: path.join(out, '14-library-light.png') });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1050, 720));
  assert(
    await page.locator('#garage-page .gr-main').evaluate(d => {
      const b = d.getBoundingClientRect();
      return b.x >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
    })
  );
  assert(await page.locator('#garage-page .gr-main').evaluate(el => el.scrollHeight > el.clientHeight));
  assert(await page.locator('#garage-page .gr-rail').isVisible());
  await page.screenshot({ path: path.join(out, '15-library-small.png') });
  await click('close-dialog');
  assert(await page.locator('#app-menu-button').isVisible());
  await click('help');
  assert(await page.locator('#help-window').isVisible());
  await page.locator('[data-help-shut]').click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1560, 1000));
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).chooseTone(page, 'dark');
  await click('sharing');
  assert.equal(await page.locator('.choice-grid [data-action="export-selection"]').count(), 1);
  await click('export-selection');
  assert.equal(await page.locator('#package-export').isDisabled(), true);
  await page.locator('[data-package-item]').first().check();
  await page.locator('[data-package-tab="liveries"]').click();
  await page.locator('[data-package-item]').first().check();
  await page.locator('[data-package-tab="assets"]').click();
  await page.locator('#package-search').fill('Club badge');
  await page.locator('#package-select-shown').click();
  await page.locator('#package-search').fill('');
  await page.locator('[data-package-tab="projects"]').click();
  await page.locator('[data-package-item]').first().check();
  assert.equal(await page.evaluate(() => packageChoices.size), 4);
  await page.locator('#package-name').fill('Club collection');
  await page.screenshot({ path: path.join(out, '16-export-package-dark.png') });
  // Cancellation keeps selections; the next save includes only the selected items.
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true }) as import('electron').SaveDialogReturnValue;
  });
  await page.locator('#package-export').click();
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('#package-export')!.disabled);
  assert.equal(await page.evaluate(() => packageChoices.size), 4);
  assert.equal(await page.locator('#package-export').isDisabled(), false);
  const file = path.join(out, 'chosen-collection.sfpaint');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, file);
  await page.locator('#package-export').click();
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Package exported.');
  const pkg = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(pkg.kind, 'library');
  assert.deepEqual(
    Object.fromEntries(Object.entries(pkg.data as Record<string, unknown[]>).map(([k, v]) => [k, v.length])),
    {
      templates: 1,
      liveries: 1,
      assets: 1,
      fonts: 0,
      projects: 1
    }
  );
  assert.equal(pkg.data.assets[0].layers.length, 2);
  assert(!pkg.data.settings);
  await click('close-dialog');
  await page.locator('#package-file').setInputFiles(file);
  await arrived(page);
  assert.deepEqual(
    await page.evaluate(() => [
      store.templates.length,
      store.liveries.length,
      store.assets.length,
      store.projects.length
    ]),
    [1, 2, 27, 2],
    'the same car is not added twice'
  );
  assert.equal(
    await page.evaluate(
      async () => (await libraryClient.hydrate(store, 'assets', store.assets.at(-1)!.id)).layers[1].rotation
    ),
    20
  );
  // Theme survives closing; reload a real persisted library and exercise header again.
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).chooseTone(page, 'light');
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await click('library');
  await click('close-dialog');
  await click('help');
  await page.locator('[data-help-shut]').click();
  // Exporting while a save lands (an autosave just after an edit): the export
  // still completes. The save is made to land while the item is being loaded.
  const raced = path.join(out, 'raced-asset.sfpaint');
  await fs.rm(raced, { force: true });
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, raced);
  const race = await page.evaluate(async () => {
    const lazy = store.assets.find(a => libraryClient.isLazy(a))!;
    const desktop = libraryClient.desktop as Livery.Desktop,
      load = desktop.libraryItem.bind(desktop);
    let saved = false;
    libraryClient.desktop = {
      ...desktop,
      libraryItem: async (key: string) => {
        if (!saved) {
          saved = true;
          store.settings = { ...store.settings, exportRace: 1 };
          await flushSave();
        }
        return load(key);
      }
    };
    try {
      await exportPackage('asset', lazy, lazy.name);
      return { saved, name: lazy.name, toast: document.querySelector('#toast')!.textContent, error: '' };
    } catch (error) {
      return { saved, name: lazy.name, toast: '', error: (error as Error).message };
    } finally {
      libraryClient.desktop = desktop;
    }
  });
  assert(race.saved, 'a save landed during the export');
  assert.equal(race.error, '', 'the export does not fail when a save lands');
  assert.equal(race.toast, 'Package exported.');
  assert.equal(JSON.parse(await fs.readFile(raced, 'utf8')).data.name, race.name);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: responsive library/search/sort, visible Help, theme persistence and artwork isolation, selected package export/cancel/import with editable groups.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'sharing-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
