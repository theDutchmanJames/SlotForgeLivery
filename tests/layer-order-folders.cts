const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const {
  clickAction,
  menuItem,
  menuDisabled
}: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'order-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile, PAINTSHOP_TEST_PDF: path.join(out, 'layer-order.pdf') };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
const click = (action: string) => clickAction(page, action);
const ids = () =>
  page.evaluate(() =>
    layers()
      .map(l => l.id)
      .join('')
  );
async function select(id: string) {
  await page.locator(`[data-select-layer="${id}"]`).click();
}
async function dragLayer(from: string, to: string, side: string) {
  const source = page.locator(`[data-sort-key="${from}"]`),
    target = page.locator(`[data-sort-key="${to}"]`);
  await source.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const a = await source.boundingBox();
  assert(a, 'the dragged layer row is on screen');
  await page.mouse.move(a.x + 9, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 16, a.y + a.height / 2, { steps: 4 });
  await target.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const b = await target.boundingBox();
  assert(b, 'the target layer row is on screen');
  const y = b.y + b.height / 2 + (side === 'above' ? -5 : 5);
  await page.mouse.move(b.x + 80, y, { steps: 8 });
  await page.mouse.move(b.x + 81, y);
  await page.mouse.up();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}
async function pixel() {
  return page.evaluate(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(V.standalone(project!, currentView));
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1000, 600);
    return [...ctx.getImageData(450, 280, 1, 1).data];
  });
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await page.evaluate(() => {
    const v = V.importSVG(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="600" fill="white"/></svg>'
    );
    setProject(M.newProject({ id: M.uid(), name: 'Stacking test', views: { left: v }, scale: '1:32' }));
    const c = document.createElement('canvas');
    c.width = c.height = 10;
    c.getContext('2d')!.fillStyle = '#00ff00';
    c.getContext('2d')!.fillRect(0, 0, 10, 10);
    project!.views.left = [
      M.layer('rect', { id: 'a', name: 'Red stripe', fill: '#ff0000', x: 350, y: 220, w: 220, h: 150 }),
      M.layer('rect', { id: 'b', name: 'Blue shape', fill: '#0000ff', x: 380, y: 240, w: 180, h: 110 }),
      M.layer('image', { id: 'c', name: 'Green decal', src: c.toDataURL(), x: 400, y: 250, w: 100, h: 100 })
    ];
    preparing = false;
    chooseArtwork('a');
    render();
  });
  assert.equal(await page.locator('#tools button').last().getAttribute('data-tool'), 'nodes');
  assert.deepEqual(await pixel(), [0, 255, 0, 255]);
  await click('layer-front');
  assert.equal(await ids(), 'bca');
  assert.deepEqual(await pixel(), [255, 0, 0, 255]);
  assert(await menuDisabled(page, 'layer-front'));
  await click('layer-back');
  assert.equal(await ids(), 'abc');
  await click('layer-up');
  assert.equal(await ids(), 'bac');
  await click('layer-down');
  assert.equal(await ids(), 'abc');
  await click('undo');
  assert.equal(await ids(), 'bac');
  await click('redo');
  assert.equal(await ids(), 'abc');
  // Actual HTML dragging follows the front-at-top list, including dragging an image.
  await dragLayer('a', 'c', 'above');
  assert.equal(await ids(), 'bca');
  await dragLayer('c', 'b', 'below');
  assert.equal(await ids(), 'cba');
  assert.deepEqual(await pixel(), [255, 0, 0, 255]);
  // Multi-selection retains its internal order.
  await select('b');
  await page.locator('[data-select-layer="a"]').click({ modifiers: ['Shift'] });
  await click('layer-back');
  assert.equal(await ids(), 'bac');
  await page.evaluate(() => {
    layers().find(l => l.id === 'a')!.groupId = 'g';
    layers().find(l => l.id === 'b')!.groupId = 'g';
    layers()
      .filter(l => l.groupId)
      .forEach(l => (l.groupName = 'Editable badge'));
    chooseArtwork('group:g');
    render();
  });
  await click('layer-front');
  assert.equal(await ids(), 'cba');
  await page.locator('[data-art-expand="g"]').click();
  await select('b');
  await click('layer-front');
  assert.equal(await ids(), 'cab');
  assert.equal(await page.evaluate(() => selection()!.groupId), 'g');
  await dragLayer('a', 'b', 'above');
  assert.equal(await ids(), 'cba');
  await dragLayer('group:g', 'c', 'below');
  assert.equal(await ids(), 'bac');
  assert.equal(await page.locator('.layer-row.locked').getAttribute('draggable'), null);
  await select('a');
  assert.equal(
    await page.locator('[data-inspector-folder="position"]').evaluate((el: HTMLDetailsElement) => el.open),
    false
  );
  assert.equal(
    await page.locator('[data-inspector-folder="paint"]').evaluate((el: HTMLDetailsElement) => el.open),
    true
  );
  await page.locator('[data-inspector-folder="position"] summary').click();
  await page.locator('#pos-x').fill('355');
  await page.locator('#pos-x').dispatchEvent('change');
  assert.equal(
    await page.locator('[data-inspector-folder="position"]').evaluate((el: HTMLDetailsElement) => el.open),
    true
  );
  await page.locator('[data-inspector-folder="paint"] summary').click();
  await page.waitForFunction(() => store.settings!.inspectorFolders!.paint === false);
  await select('b');
  assert.equal(
    await page.locator('[data-inspector-folder="paint"]').evaluate((el: HTMLDetailsElement) => el.open),
    false
  );
  await page.screenshot({ path: path.join(out, '28-layer-order-folders.png') });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find(w => w.isVisible())!
      .setSize(1050, 720)
  );
  // A small window: the right-click menu still offers the order, and Layers fits. A resize
  // closes the right-click menu, so the menu opens once the window has its new size.
  await page.waitForFunction(() => innerWidth < 1100);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert(await (await menuItem(page, 'layer-front')).isVisible());
  await page.evaluate(() => closeMenus());
  assert(
    await page.evaluate(() => document.querySelector('.layers-dock')!.getBoundingClientRect().bottom <= innerHeight)
  );
  const order = await ids();
  assert(
    await page.evaluate(
      () =>
        M.liveryFromProject(project!, 'Stack order')
          .views.left.map(l => l.id)
          .join('') ===
        layers()
          .map(l => l.id)
          .join('')
    )
  );
  await click('pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.equal(await ids(), order);
  await page.locator('[data-art-expand="g"]').click();
  await select('a');
  assert.equal(
    await page.locator('[data-inspector-folder="position"]').evaluate((el: HTMLDetailsElement) => el.open),
    true
  );
  assert.equal(
    await page.locator('[data-inspector-folder="paint"]').evaluate((el: HTMLDetailsElement) => el.open),
    false
  );
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: front/back/step controls, rendered overlap, real layer dragging, multi-selection, group/child ordering, undo, folder persistence, compact layout, livery order, PDF and restart.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'order-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
