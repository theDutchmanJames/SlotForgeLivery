const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('../tests/tidy.cts').Exports = require('../tests/tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
(async () => {
  const dist = path.resolve(
    process.env.LIVERY_PACKAGE_DIR ||
      path.join('dist', `v${(require('../package.json') as typeof import('../package.json')).version}`)
  );
  const candidates =
    process.platform === 'win32'
      ? ['win-unpacked/SlotForge Livery.exe']
      : process.platform === 'darwin'
        ? [
            'mac-arm64/SlotForge Livery.app/Contents/MacOS/SlotForge Livery',
            'mac/SlotForge Livery.app/Contents/MacOS/SlotForge Livery'
          ]
        : ['linux-unpacked/slotforge-livery', 'linux-arm64-unpacked/slotforge-livery'];
  const executablePath = candidates.map(p => path.join(dist, p)).find(p => fs.existsSync(p));
  assert(executablePath, 'Native unpacked application exists');
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: tidy(path.resolve('test-output', `packaged-${Date.now()}`))
  } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  const original = {
    schema: 1,
    templates: [],
    liveries: [],
    assets: [
      {
        id: 'migration-shape',
        name: 'Preserved shape',
        type: 'shape',
        layer: { id: 'shape', kind: 'rect', fill: '#123456', x: 20, y: 20, w: 40, h: 30 }
      }
    ],
    fonts: [],
    projects: [],
    current: null
  };
  fs.mkdirSync(env.PAINTSHOP_TEST_DATA, { recursive: true });
  const legacy = path.join(env.PAINTSHOP_TEST_DATA, 'paintshop-library.json'),
    originalBytes = JSON.stringify(original);
  fs.writeFileSync(legacy, originalBytes);
  let app = await electron.launch({ executablePath, args: [], env, timeout: 60000 });
  try {
    const page = await app.firstWindow(),
      errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.waitForSelector('#tools button', { state: 'attached' });
    await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
    assert(page.url().includes('app.asar'), 'Launch packaged source');
    assert.equal(await page.evaluate(() => libraryClient.enabled), true, 'Packaged SQLite worker starts');
    const engine = await page.evaluate(() => Geometry.status());
    assert.equal(engine.available, true, 'Packaged geometry engine starts: ' + engine.reason);
    assert.equal(
      await page.evaluate(async () => Geometry.area([Float64Array.of(0, 0, 4, 0, 4, 3, 0, 3)])),
      12,
      'Packaged geometry engine measures'
    );
    assert.deepEqual(
      await page.evaluate(() => window.desktop.librarySnapshot()),
      original,
      'Packaged migration preserves existing content'
    );
    const versionLabel = await page.locator('#app-menu .version').textContent();
    assert(versionLabel, 'The menu shows a version label');
    assert.equal(
      versionLabel.trim(),
      `v${(require('../package.json') as typeof import('../package.json')).version}`,
      'Official version label is packaged'
    );
    // Settings and Add a car live in the ≡ menu, which is closed.
    await page.evaluate(() => actions.settings());
    await page.locator('[data-theme-pick="forest"]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'forest');
    await page.locator('#edit-theme-colors').click();
    await page.locator('[data-theme-color="accent"]').evaluate(el => {
      (el as HTMLInputElement).value = '#ffaa00';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('#save-theme-colors').click();
    assert.equal(await page.evaluate(() => store.settings!.customColors!.accent), '#ffaa00');
    await page.locator('#settings-back').click();
    await page.evaluate(() => actions['add-car']());
    await page.locator('#car-name').fill('Native release verification');
    await page.locator('#choose-svg').click({ noWaitAfter: true });
    await page.locator('#car-file').setInputFiles(path.resolve('tests/fixtures/car.eps'));
    await page.waitForFunction(
      () => (activeView()?.vectorSource?.regions.length as number) > 0,
      {},
      { timeout: 45000 }
    );
    await page.evaluate(() => flushSave());
    assert.equal(fs.readFileSync(legacy, 'utf8'), originalBytes, 'Migration original remains unchanged');
    assert(fs.existsSync(path.join(env.PAINTSHOP_TEST_DATA, 'paintshop-library.sqlite')));
    assert.deepEqual(errors, []);
    await app.close();
    app = await electron.launch({ executablePath, args: [], env, timeout: 60000 });
    const reopened = await app.firstWindow();
    await reopened.waitForSelector('#tools button', { state: 'attached' });
    await reopened.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, {
      timeout: 60000
    });
    assert.equal(await reopened.evaluate(() => project!.template.name), 'Native release verification');
    assert.equal(await reopened.evaluate(() => store.assets[0].name), 'Preserved shape');
    console.log('PASS: packaged SQLite migration/worker/save/reopen, themes and bundled EPS import');
  } finally {
    await app?.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
