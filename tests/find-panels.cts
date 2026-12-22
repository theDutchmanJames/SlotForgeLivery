// Finding panels: exact ones from a drawing's lines (open strokes, gaps, light shapes over dark
// ones, more than 250), and suggestions from a photo; through the guided setup to painted panels.
const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out = path.join(root, 'test-output'),
  shots = process.env.LIVERY_UI_SHOTS;
const errors: string[] = [];
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const near = (a: number, b: number, share: number, what: string) =>
  assert(Math.abs(a - b) <= b * share, `${what}: ${a} ≈ ${b}`);
async function run() {
  await fs.mkdir(out, { recursive: true });
  const env = { ...process.env, PAINTSHOP_TEST_DATA: tidy(path.join(out, 'profile-find-' + Date.now())) } as Record<
    string,
    string
  >;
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

  // A frame of separate strokes, divided by a line that stops 4 units short of the frame.
  const lines = await page.evaluate(async () => {
    const line = (d: string) => `<path d="${d}" fill="none" stroke="#000" stroke-width="2"/>`,
      svg = (body: string) =>
        V.importSVG(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400">${body}</svg>`),
      frame = line('M0 0H800') + line('M800 0V400') + line('M800 400H0') + line('M0 400V0'),
      scale = (v: Livery.CarView) => v.bounds!.w / 800,
      sizes = async (v: Livery.CarView, gap: number) => {
        const k = scale(v),
          list = [];
        for (const s of await Geometry.linePanels(v, [], gap)) list.push((await Geometry.area(s)) / (k * k));
        return list.map(Math.round);
      },
      gapped = svg(frame + line('M300 1V395')),
      // A dark car with two light panels laid on it, and a dark badge on one of those.
      solid = svg(
        '<rect width="800" height="400" fill="#111"/><rect x="10" y="10" width="380" height="380" fill="#fff"/><rect x="410" y="10" width="380" height="380" fill="#e44"/><circle cx="200" cy="200" r="50" fill="#000"/>'
      );
    return { open: await sizes(gapped, 0), closed: await sizes(gapped, 8), solid: await sizes(solid, 0) };
  });
  assert.equal(lines.open.length, 1, 'with no gaps closed the two sides are one: ' + lines.open);
  assert.equal(lines.closed.length, 2, 'the gap is closed: ' + lines.closed);
  near(lines.closed[0], 498 * 398, 0.01, 'the right side');
  near(lines.closed[1], 298 * 398, 0.01, 'the left side');
  assert.equal(lines.solid.length, 2, 'the two light panels: ' + lines.solid);
  near(lines.solid[1], 380 * 380 - Math.PI * 2500, 0.01, 'the badge is taken out');
  assert.deepEqual(errors, []);
}
async function guided() {
  // 300 closed cells from 37 plain lines: all of them can be chosen.
  const count = await page.evaluate(async () => {
    const line = (d: string) => `<path d="${d}" fill="none" stroke="#000" stroke-width="1.5"/>`,
      all =
        Array.from({ length: 21 }, (_, i) => line(`M${i * 40} 0V450`)).join('') +
        Array.from({ length: 16 }, (_, i) => line(`M0 ${i * 30}H800`)).join(''),
      v = V.importSVG(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450">${all}</svg>`);
    setProject(
      M.newProject({
        id: M.uid(),
        name: 'Lines',
        scale: '1:32',
        views: { left: { ...M.clone(v), regions: [], vectorSource: v } }
      })
    );
    currentView = 'left';
    render();
    const t = performance.now();
    openSetup('left');
    return t;
  });
  await page.waitForFunction(() => setup && setup.entries.length >= 300, null, { timeout: 60000 });
  const found = await page.evaluate(t => ({ n: setup!.entries.length, ms: Math.round(performance.now() - t) }), count);
  assert.equal(found.n, 300);
  assert(found.ms < 30000, 'found in ' + found.ms + ' ms');

  // Two of them get paint, are named and saved; they are exact, and the setup finds them again.
  const ids = await page.evaluate(() => setup!.entries.slice(0, 2).map(a => a.region.id));
  for (const id of ids) await page.evaluate(i => setupToggle(i, true), id);
  if (shots) await page.screenshot({ path: path.join(shots, 'find-lines.png') });
  await page.locator('[data-setup-next]').click();
  await page.locator('[data-setup-next]').click();
  await page.locator('[data-setup-next]').click();
  await page.waitForFunction(() => !setup && !preparing);
  const saved = await page.evaluate(async () => {
    const v = activeView()!,
      bodies = v.regions.filter(r => r.role === 'body'),
      { body } = await Geometry.colourAreas(project!, currentView),
      again = V.validateView(v);
    return {
      bodies: bodies.length,
      label: bodies[0].partLabel,
      kinds: again.regions.filter(r => r.contourIndex === -2).length,
      area: await Geometry.area(body),
      alone:
        (await Geometry.area(await Geometry.markupShape(bodies[0].markup))) +
        (await Geometry.area(await Geometry.markupShape(bodies[1].markup)))
    };
  });
  assert.equal(saved.bodies, 2);
  assert.equal(saved.label, 'Body');
  assert.equal(saved.kinds, 2, 'saved and read back as exact panels');
  near(saved.area, saved.alone, 0.001, 'nothing is taken out of an exact panel');
  await page.evaluate(() => actions['setup-car']());
  await page.waitForFunction(() => setup && setup.entries.length === 2 && setup.entries.every(a => a.paint));
  // Looking again keeps the painted ones and adds the rest, without doubles.
  await page.locator('[data-find-lines="3"]').click();
  await page.waitForFunction(() => setup && setup.entries.length === 300 && !findingPanels, null, { timeout: 60000 });
  await page.evaluate(() => cancelSetup());
}
async function photo() {
  // A "photo": a grey backdrop, a car of three panels with shading, thin dark gaps, and grain.
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 600;
    const x = c.getContext('2d')!,
      panel = (px: number, w: number, from: string, to: string) => {
        const g = x.createLinearGradient(0, 200, 0, 460);
        g.addColorStop(0, from);
        g.addColorStop(1, to);
        x.fillStyle = g;
        x.fillRect(px, 200, w, 260);
      };
    x.fillStyle = '#b9bec4';
    x.fillRect(0, 0, 1200, 600);
    x.fillStyle = '#15181c';
    x.fillRect(190, 190, 820, 280);
    panel(200, 250, '#e04a3f', '#b83a31');
    panel(458, 250, '#e04a3f', '#b83a31');
    panel(716, 284, '#f2f2ee', '#c9c9c4');
    const d = x.getImageData(0, 0, 1200, 600);
    let seed = 7;
    for (let i = 0; i < d.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const n = ((seed / 2147483647) * 2 - 1) * 7;
      for (let k = 0; k < 3; k++) d.data[i + k] += n;
    }
    x.putImageData(d, 0, 0);
    const box = { x: 75, y: 87.5, w: 850, h: 425 };
    setProject(
      M.newProject({
        id: M.uid(),
        name: 'Photo car',
        scale: '1:32',
        views: {
          left: { regions: [], bounds: box, source: 'photo', showPhoto: true, photo: { src: c.toDataURL(), ...box } }
        }
      })
    );
    currentView = 'left';
    preparing = true;
    render();
  });
  await page.locator('#inspector [data-action="photo-panels"]').click();
  await page.waitForFunction(() => setup && setup.entries.length >= 3 && !findingPanels, null, { timeout: 60000 });
  const areas = await page.evaluate(async () => {
    const k = (850 / 1200) ** 2,
      list = [];
    for (const a of setup!.entries)
      list.push({ id: a.region.id, px: (await Geometry.area(await Geometry.markupShape(a.region.markup))) / k });
    return list.sort((a, b) => b.px - a.px);
  });
  near(areas[0].px, 284 * 260, 0.04, 'the white panel');
  near(areas[1].px, 250 * 260, 0.04, 'the first red panel');
  near(areas[2].px, 250 * 260, 0.04, 'the second red panel');
  for (const a of areas.slice(0, 3)) await page.evaluate(i => setupToggle(i, true), a.id);
  if (shots) await page.screenshot({ path: path.join(shots, 'find-photo.png') });
  for (let i = 0; i < 3; i++) await page.locator('[data-setup-next]').click();
  await page.waitForFunction(() => !setup && !preparing);
  assert.equal(await page.evaluate(() => activeView()!.regions.filter(r => r.role === 'body').length), 3);
  assert.deepEqual(errors, []);
  console.log('PASS: panels from lines and gaps, 300 panels, saved and found again, panels from a photo.');
}
run()
  .then(guided)
  .then(photo)
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
