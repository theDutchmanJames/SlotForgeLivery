// The workbench tools: masks with later colours open, colours that are covered, the paint check,
// cut files packed on a sheet with the car's outline, and decals trimmed to the bodywork.
const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out = path.join(root, 'test-output'),
  file = tidy(path.join(out, 'bench-' + Date.now() + '.svg')),
  decals = tidy(path.join(out, 'bench-' + Date.now() + '.sfdecal')),
  shots = process.env.LIVERY_UI_SHOTS;
const errors: string[] = [];
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const near = (a: number, b: number, within: number, what: string) =>
  assert(Math.abs(a - b) <= within, `${what}: ${a} ≈ ${b}`);
// The boxes of the groups in a cut file, in mm.
const boxes = (svg: string) =>
  [...svg.matchAll(/<g id="([^"]+)"><path[^>]* d="([^"]+)"/g)].map(([, name, d]) => {
    const p = [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]),
      x = p.map(q => q[0]),
      y = p.map(q => q[1]);
    return { name, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
  });
const toast = (start: string) =>
  page.waitForFunction(s => document.querySelector('#toast')!.textContent!.startsWith(s), start, { timeout: 60000 });
async function run() {
  await fs.mkdir(out, { recursive: true });
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: tidy(path.join(out, 'profile-bench-' + Date.now())),
    PAINTSHOP_TEST_CUT: file,
    PAINTSHOP_TEST_DECALS: decals
  } as Record<string, string>;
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
  // White car; a green block completely under a blue one; a red number over the window; a hairline.
  await page.evaluate(() => {
    const b = activeView()!.bounds!;
    mutate(() => {
      project!.base = '#f4f4f0';
      project!.template.views[currentView]!.realWidthMm = 140;
      project!.views[currentView] = [
        M.layer('rect', { name: 'Hidden block', fill: '#2ea043', x: b.x + 300, y: b.y + 130, w: 80, h: 40 }),
        M.layer('rect', { name: 'Blue band', fill: '#1f3a93', x: b.x + 250, y: b.y + 120, w: 220, h: 70 }),
        M.layer('text', { name: 'Race number', text: '27', fill: '#d6383e', x: b.x + 380, y: b.y + 60, w: 90, h: 80 }),
        M.layer('rect', { name: 'Hairline', fill: '#111111', x: b.x + 250, y: b.y + 205, w: 220, h: 1.5 })
      ];
    });
    render();
    showInspectorTab('workshop');
  });

  // The paint check names all three, and the covered colour leaves the painting order.
  await page.waitForFunction(() => document.querySelectorAll('#paint-check .ws-issue').length >= 3, null, {
    timeout: 60000
  });
  const said = await page.locator('#paint-check .ws-issue').allInnerTexts();
  assert(
    said.some(t => /#2EA043 is completely covered/.test(t)),
    said.join(' | ')
  );
  assert(
    said.some(t => /^\d+% of Race number \(\w+\) falls over/.test(t)),
    said.join(' | ')
  );
  assert(
    said.some(t => /^Hairline .*thinner than 0\.4 mm/.test(t)),
    said.join(' | ')
  );
  assert(!said.some(t => /Blue band/.test(t)), 'the band is fine');
  const order = await page.evaluate(() => paintingSteps().map(s => s.colour));
  assert(!order.includes('#2ea043'), 'no coat for a covered colour');
  assert((await page.evaluate(() => paintingSteps(openProject(), true).map(s => s.colour))).includes('#2ea043'));
  if (shots) await page.screenshot({ path: path.join(shots, 'paint-check.png') });
  await page.locator('#paint-check .ws-issue', { hasText: 'Race number' }).click();
  assert.equal(await page.evaluate(() => selection()?.name), 'Race number', 'an issue selects its artwork');

  // Simple masks: the red opening covers red and every later colour; exact masks only red.
  const open = await page.evaluate(async () => {
    const p = openProject(),
      k = currentView,
      { colours } = await exactAreas(p, k),
      size = (c: string) => shapeSize(colours.get(c) || []),
      later = laterColours(p, '#d6383e');
    return {
      later,
      red: size('#d6383e'),
      sum: size('#d6383e') + later.reduce((n, c) => n + size(c), 0),
      simple: shapeSize(await exactMask(p, k, '#d6383e', 0, 0.15, later)),
      exact: shapeSize(await exactMask(p, k, '#d6383e', 0, 0.15))
    };
  });
  assert(open.later.includes('#1f3a93') && !open.later.includes('#f4f4f0'), 'later is darker: ' + open.later);
  near(open.exact, open.red, 1, 'exact mask');
  near(open.simple, open.sum, open.sum * 0.01, 'simple mask');

  // The cut file: masks in the car's outline, side by side within the sheet, none overlapping.
  await page.evaluate(() => {
    actions['print-pack']();
    savePack({ settings: { overlap: 0 } });
    renderPack();
  });
  await page.waitForFunction(() => packPages().some(pg => /later colours cover the rest/.test(pg.html)), null, {
    timeout: 60000
  });
  assert.equal(await page.evaluate(() => packPages().some(pg => pg.id.startsWith('mask:#2ea043'))), false);
  if (shots) {
    await page.locator('.pk-cut').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(shots, 'bench-pack.png') });
  }
  await page.locator('[data-pack-cut="svg"]').click();
  await toast('Cut file saved');
  const svg = await fs.readFile(file, 'utf8'),
    cells = boxes(svg),
    sheet = Number(svg.match(/width="([\d.]+)mm"/)![1]);
  assert(cells.length >= 3, cells.map(c => c.name).join());
  assert(sheet <= 305.01, 'the sheet is ' + sheet + ' mm wide');
  assert(
    cells.some(c => c.x0 > 100),
    'two masks fit next to each other'
  );
  for (const [i, a] of cells.entries())
    for (const b of cells.slice(i + 1))
      assert(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0, `${a.name} and ${b.name} overlap`);
  // Every mask has the same outline, whatever is open in it.
  const wide = cells.map(c => c.x1 - c.x0);
  near(Math.max(...wide), Math.min(...wide), 6, 'the outlines');
  if (shots) await fs.copyFile(file, path.join(shots, 'bench-cut.svg'));

  // Decals past the bodywork: asked once; trimmed they stay inside it.
  await page.evaluate(() => {
    leavePack();
    selected = layers().find(l => l.name === 'Race number')!.id;
    render();
    void actions['send-decals']();
  });
  await page.locator('[data-trim="trim"]').click();
  await toast('Saved 1 decal');
  const art = JSON.parse(await fs.readFile(decals, 'utf8')).decals[0].art;
  assert.match(art.svg, /clip-path/);
  const whole = await page.evaluate(
    () => layers().find(x => x.name === 'Race number')!.w * M.mmPerUnit(activeView()!)!
  );
  assert(art.w > 1 && art.w <= whole + 1, `${art.w} of ${whole} mm`);
  await fs.rm(decals);
  await page.evaluate(() => void actions['send-decals']());
  await page.locator('[data-trim="stop"]').click();
  await page.waitForTimeout(300);
  assert.equal(await fs.stat(decals).catch(() => null), null, 'Cancel saves nothing');
  assert.deepEqual(errors, []);
  console.log('PASS: simple masks, covered colours, paint check, packed cut sheet with outline, trimmed decals.');
}
run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
