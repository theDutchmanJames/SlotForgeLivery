const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'view-removal-' + Date.now())),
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
async function point(x: number, y: number) {
  const p = await page.evaluate(
    ({ x, y }) => {
      const p = new DOMPoint(x, y).matrixTransform(document.querySelector<SVGSVGElement>('#artboard')!.getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    { x, y }
  );
  await page.mouse.click(p.x, p.y);
}
async function remove(view: string) {
  await page.locator(`[data-remove-view="${view}"]`).click();
  await page.locator('#remove-view-confirm').click();
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  const svg = await fs.readFile(path.join(__dirname, 'fixtures/car.svg'), 'utf8');
  await page.evaluate(svg => {
    const v = V.importSVG(svg);
    v.regions.filter(r => r.role === 'body').forEach(r => (r.partLabel = 'Bodywork'));
    const t = { id: M.uid(), name: 'View removal test', scale: '1:32', views: { left: v, right: M.clone(v) } };
    store.templates.push(M.clone(t));
    setProject(M.newProject(t));
    project!.views.left = [M.layer('rect', { fill: '#123456' })];
    project!.views.right = [M.layer('ellipse', { fill: '#654321' })];
    store.projects.push(M.newProject(t, 'Independent project'));
    changed();
    render();
  }, svg);
  const original = await page.evaluate(() => M.clone(project)),
    library = await page.evaluate(() => M.clone(store.templates)),
    other = await page.evaluate(() => M.clone(store.projects[1]));
  assert(original, 'a design is open');
  await page.locator('[data-paint-select="g:Bodywork"]').click();
  assert.equal(await page.locator('.paint-selection').count(), 1);
  await point(10, 10);
  assert.equal(await page.locator('.paint-selection').count(), 0);
  assert.equal(await page.evaluate(() => selectedPaint), null);
  const centre = await page.evaluate(() => {
    const r = activeView()!.regions.find(r => r.role === 'body')!;
    return { x: r.bounds.x + 10, y: r.bounds.y + r.bounds.h - 10 };
  });
  await point(centre.x, centre.y);
  assert.equal(await page.locator('.paint-selection').count(), 1);
  await point(centre.x, centre.y);
  assert.equal(await page.locator('.paint-selection').count(), 0);
  await page.locator('[data-paint-select="g:Bodywork"]').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.paint-selection').count(), 0);
  await page.locator('[data-remove-view="right"]').click();
  await click('close-dialog');
  assert.deepEqual(await page.evaluate(() => project), original, 'cancel keeps all view data');
  await remove('right');
  assert.equal(await page.evaluate(() => currentView), 'left');
  assert.equal(await page.evaluate(() => project!.template.views.right), undefined);
  assert.equal(await page.evaluate(() => project!.views.right.length), 0);
  assert.deepEqual(await page.evaluate(() => libraryClient.materialize(store, store.templates)), library);
  assert.deepEqual(await page.evaluate(() => libraryClient.materialize(store, store.projects[1])), other);
  await click('undo');
  assert.deepEqual(await page.evaluate(() => project!.template.views.right), original.template.views.right);
  assert.deepEqual(await page.evaluate(() => project!.views.right), original.views.right);
  await click('redo');
  assert.equal(await page.locator('[data-remove-view="right"]').count(), 0);
  await click('undo');
  await remove('left');
  assert.equal(await page.evaluate(() => currentView), 'right');
  assert.equal(await page.evaluate(() => preparing), false);
  await page.screenshot({ path: path.join(out, '20-view-removal.png') });
  await remove('right');
  assert.equal(await page.locator('#empty-view').isVisible(), true);
  assert.equal(await page.locator('[data-remove-view]').count(), 0);
  await click('undo');
  assert.equal(await page.locator('#empty-view').isVisible(), false);
  await click('redo');
  const file = path.join(out, 'empty-view-project.sfpaint');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, file);
  await click('sharing');
  await click('export-project');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Package exported.');
  await click('close-dialog');
  await page.locator('#package-file').setInputFiles(file);
  await arrived(page);
  assert.equal(await page.locator('#empty-view').isVisible(), true);
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.equal(await page.locator('#empty-view').isVisible(), true);
  assert.equal(await page.evaluate(() => project!.template.name), 'View removal test');
  // Adding an angle to the now-empty project keeps the project identity.
  const id = await page.evaluate(() => project!.id);
  await page.locator('[data-view="right"]').click();
  await page.locator('#choose-svg').click({ noWaitAfter: true });
  await page.locator('#car-file').setInputFiles(path.join(__dirname, 'fixtures/car.svg'));
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).detailedEditor(page);
  await click('close-dialog');
  assert.equal(await page.evaluate(() => project!.id), id);
  assert.equal(await page.evaluate(() => currentView), 'right');
  assert.equal(await page.locator('#empty-view').isVisible(), false);
  assert.deepEqual(await page.evaluate(() => libraryClient.materialize(store, store.templates)), library);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: text-only Help; canvas and Escape deselection; view removal/cancel/undo/redo; project isolation; last-view empty state, sharing, restart and reimport.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'view-removal-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
