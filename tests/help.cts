// Help, after SlotForge Anvil and Frame: Help & Guides (the Help button) with its start page, search
// and articles; the drawer (F1, or the "? Help F1" pill on every page) with the article about the
// page and the selection, which also does things or points at them; the Paint Studio and Garage tours walk over the real controls; the
// keyboard sheet (?) lists the keys the app really has; the version comes from the app; an open
// drawer stays open after a restart.
const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
const out = path.join(root, 'test-output'),
  data = tidy(path.join(out, 'profile-help-' + Date.now())),
  shots = process.env.LIVERY_UI_SHOTS;
const errors: string[] = [];
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const shot = async (name: string) => shots && page.screenshot({ path: path.join(shots, `help-${name}.png`) });
const title = () => page.locator('#help-drawer h3').first().innerText();
// The drawer follows a moment after the page.
const follows = (name: string) =>
  page.waitForFunction(n => document.querySelector('#help-drawer h3')?.textContent === n, name);
const items = () => page.locator('#help-drawer [data-help-do]').allInnerTexts();
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: data } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: runtime,
    args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env,
    timeout: 30000
  });
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}

async function run() {
  await fs.mkdir(out, { recursive: true });
  const { version } = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  await launch();
  assert.equal(await page.locator('#help-drawer').isVisible(), false);

  // F1 on the welcome screen: what to do first. The version comes from the app.
  await page.keyboard.press('F1');
  await page.waitForSelector('#help-drawer:not([hidden])');
  assert.match(await title(), /the start page/i);
  assert.equal(await page.locator('#help-drawer .help-here').innerText(), 'About this page');
  assert((await items()).includes('Try the sample car'));
  await page.waitForFunction(v => document.querySelector('#app-menu .version')!.textContent === 'v' + v, version);
  // The page makes room for the drawer.
  const [main, drawer] = await page.evaluate(() => [
    document.querySelector('.workspace')!.getBoundingClientRect().right,
    document.querySelector('#help-drawer')!.getBoundingClientRect().left
  ]);
  assert(main <= drawer + 1, 'the page ends where the drawer starts');

  // An item that does something: the sample car opens the guided setup, and Help follows.
  await page.locator('#help-drawer [data-help-do]', { hasText: 'Try the sample car' }).click();
  await page.waitForSelector('#setup-page:not([hidden])');
  await follows('Choose the panels');
  await shot('setup');
  await page.evaluate(() => {
    setup!.entries.forEach(a => (a.paint = true));
    setup!.step = 5;
    renderSetup();
  });
  await page.locator('[data-setup-next]').click();
  await follows('The Paint Studio');
  assert((await items()).includes('Make the Print pack'));
  assert(!(await items()).some(x => /livery colour/.test(x)), 'no livery colours yet: nothing to paint with');

  // Text selected: the drawer changes, and an item points at the control.
  await page.evaluate(() => {
    const t = M.layer('text', { name: 'Race number', text: '27', x: 560, y: 260, w: 80, h: 60, fill: '#1f2730' });
    mutate(() => project!.views[currentView].push(t));
    selected = t.id;
    multiSelected.clear();
    render();
  });
  await follows('Text and race numbers');
  await page.locator('#tab-workshop').click();
  await follows('The Workshop tab');
  await page.locator('#tab-selection').click();
  await follows('Text and race numbers');
  await page.locator('#help-drawer [data-help-do]', { hasText: 'Take the text from the entries' }).click();
  assert.equal(await page.locator('#help-tour .ht-count').innerText(), 'HERE');
  const [ring, control] = await page.evaluate(() => [
    document.querySelector('#help-tour .ht-ring')!.getBoundingClientRect().toJSON(),
    document.querySelector('[data-text-from]')!.getBoundingClientRect().toJSON()
  ]);
  assert(
    Math.abs(ring.top + 4 - control.top) < 2 && Math.abs(ring.left + 4 - control.left) < 2,
    'the mark is on the control'
  );
  await shot('point');
  // Esc ends the mark only: the selection stays.
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#help-tour').isVisible(), false);
  assert(await page.evaluate(() => !!selection()), 'Esc for the tour does not let go of the selection');

  // The Paint Studio tour: steps over real controls, Back and Next, arrows, Done.
  await page.evaluate(() => {
    selected = null;
    render();
  });
  await page.locator('[data-help-tour="studio"]').click();
  assert.match(await page.locator('#help-tour .ht-count').innerText(), /TOUR · 1 OF \d/);
  assert.equal(await page.locator('#ht-title').innerText(), 'Tools');
  const total = Number((await page.locator('#help-tour .ht-count').innerText()).match(/OF (\d+)/)![1]);
  assert(total >= 7, 'the studio tour has its steps');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#ht-title').innerText(), 'Layers');
  await page.locator('[data-tour-back]').click();
  assert.equal(await page.locator('#ht-title').innerText(), 'Tools');
  for (let i = 1; i < total; i++) await page.locator('[data-tour-next]').click();
  assert.equal(await page.locator('[data-tour-next]').innerText(), 'Done');
  await shot('tour-last');
  await page.locator('[data-tour-next]').click();
  assert.equal(await page.locator('#help-tour').isVisible(), false);

  // The keyboard sheet: ?, Esc; not while typing; every tool key the toolbox names is listed.
  await page.keyboard.press('?');
  assert(await page.locator('#help-keys .hk-sheet').isVisible());
  const listed = await page.locator('#help-keys section').first().locator('kbd').allInnerTexts();
  const toolKeys = await page.evaluate(() =>
    [...document.querySelectorAll('#tools button')].map(b => (b.title.match(/\(([A-Z])\)$/) || [])[1]).filter(Boolean)
  );
  assert.deepEqual([...toolKeys].sort(), [...listed].sort(), 'the sheet lists the toolbox keys');
  await shot('keys');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#help-keys').isVisible(), false);
  await page.locator('#help-drawer [data-help-keys]').click();
  assert(await page.locator('#help-keys .hk-sheet').isVisible(), 'All keys opens the sheet');
  await page.locator('[data-keys-close]').click();
  await page.locator('#layer-name').count();
  await page.evaluate(() => {
    selected = layers()[0].id;
    render();
  });
  await page.locator('#layer-name').focus();
  await page.keyboard.press('?');
  assert.equal(await page.locator('#help-keys').isVisible(), false, 'typing ? in a field types it');
  await page.locator('#layer-name').blur();

  // The Garage: its own help and tour.
  await page.evaluate(() => actions.projects());
  await follows('The Garage');
  await page.locator('[data-help-tour="garage"]').click();
  assert.equal(await page.locator('#ht-title').innerText(), 'Sections');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#garage-page').isVisible(), true, 'Esc ends the tour, not the Garage');
  await page.evaluate(() => actions.studio());

  // Reading on: a related guide, search, and the page's own article again when the page changes.
  await page.locator('#help-drawer .help-chip').first().click();
  assert.notEqual(await title(), 'The Garage');
  assert.equal(await page.locator('#help-drawer .help-here').count(), 0);
  await page.locator('[data-help-dsearch]').fill('tamiya');
  assert.match(await page.locator('#help-drawer .help-hit').first().innerText(), /Choose the real paints/);
  await page.locator('[data-help-dsearch]').fill('');

  // Esc closes the drawer; the pill of each page opens it again with that page's article.
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#help-drawer').isVisible(), false);
  for (const [action, name] of [
    ['print-pack', 'The Print pack'],
    ['showroom', 'Stock cars'],
    ['settings', 'Settings'],
    ['projects', 'The Garage'],
    ['studio', 'The Paint Studio']
  ]) {
    await page.evaluate(a => (actions as Record<string, () => unknown>)[a](), action);
    await page.evaluate(() => {
      selected = selectedPaint = selectedRegion = null;
      if (!showOpen && !packOpen && !garageOpen) render();
    });
    await page.locator('[data-help-page]:visible').click();
    await follows(name);
    await page.keyboard.press('F1');
    assert.equal(await page.locator('#help-drawer').isVisible(), false, 'F1 closes it on ' + name);
  }

  // Help & Guides: start page with the first steps, articles, search; keys stay in the window.
  const before = await page.evaluate(() => layers().length);
  await page.locator('#help-button').click();
  assert(await page.locator('#help-window').isVisible());
  assert.match(await page.locator('.help-startcard .help-k').innerText(), /[1-5] OF 5 DONE/);
  await page.locator('.help-steps button').nth(4).click();
  assert.match(await page.locator('.help-reader h3').innerText(), /the print pack/i);
  await page.keyboard.press('Delete');
  assert.equal(await page.evaluate(() => layers().length), before);
  await page.locator('[data-help-search]').fill('stripes');
  assert.match(await page.locator('.help-hit').first().innerText(), /Lines and stripes/);
  await page.locator('[data-help-search]').fill('zzz');
  assert.equal(await page.locator('.help-hit').count(), 0);
  await page.locator('.help-rail [data-help="home"]').click();
  await page.locator('.help-tile').last().click();
  await page.locator('[data-help-go="settings"]').click();
  assert(await page.locator('#settings-page').isVisible(), 'an article opens its page');
  assert.equal(await page.locator('#help-window').isVisible(), false);
  await page.evaluate(() => actions.studio());
  // F1 over a window opens its article on top.
  await page.evaluate(() => actions['paint-catalogue']());
  await page.keyboard.press('F1');
  assert.match(await page.locator('.help-reader h3').innerText(), /choose the real paints/i);
  await page.keyboard.press('Escape');
  assert(await page.locator('#dialog').isVisible(), 'the window under Help stays open');
  await page.evaluate(() => closeDialog());

  // Every article is whole, every link leads to one, and every page has its article.
  const broken = await page.evaluate(() => {
    const ids = HELP_ALL.map(t => t.id),
      bad: string[] = [];
    if (new Set(ids).size !== ids.length) bad.push('double id');
    for (const t of HELP_ALL) {
      if (!t.title || !t.note || !t.body) bad.push(t.id);
      for (const r of t.related || []) if (!ids.includes(r) || r === t.id) bad.push(t.id + ' → ' + r);
      if (t.go && !(t.go.action in actions)) bad.push(t.id + ': ' + t.go.action);
    }
    for (const [, , id] of HELP_FIRST_STEPS) if (!ids.includes(id)) bad.push('step ' + id);
    for (const s of ['recent', 'templates', 'liveries', 'assets', 'fonts', 'backups', 'trash', 'arrivals']) {
      garageSection = s;
      garageOpen = true;
      if (!ids.includes(helpContext().topic)) bad.push('garage ' + s);
    }
    garageOpen = false;
    garageSection = 'recent';
    return bad;
  });
  assert.deepEqual(broken, []);
  await page.keyboard.press('F1');

  // An open drawer stays open after a restart; F1 closes it.
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  await page.waitForSelector('#help-drawer:not([hidden])');
  await page.keyboard.press('F1');
  assert.equal(await page.locator('#help-drawer').isVisible(), false);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: help: drawer and pill per page, Help & Guides, search, do and point, tours, keyboard sheet, restart.'
  );
}
run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
