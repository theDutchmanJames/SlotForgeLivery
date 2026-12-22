const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { clickAction, menuDisabled }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'appearance-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
const click = (a: string) => clickAction(page, a);
async function select(id: string) {
  await page.evaluate(id => {
    chooseArtwork(id);
    render();
  }, id);
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await page.evaluate(() => {
    const v = V.importSVG(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="600" fill="white"/></svg>'
    );
    setProject(M.newProject({ id: M.uid(), name: 'Appearance test', views: { left: v }, scale: '1:32' }));
    const gradient: Livery.Gradient = {
      angle: 72,
      strength: 0.6,
      scope: 'area',
      stops: [
        { offset: 0, colour: '#ff0000' },
        { offset: 0.4, colour: '#00ff00' },
        { offset: 1, colour: '#0000ff' }
      ]
    };
    project!.views.left = [
      M.layer('rect', {
        id: 'source',
        name: 'Metallic gradient',
        fill: '#bb2222',
        fillType: 'gradient',
        gradient,
        finish: 'Matte',
        effect: 'Metallic',
        opacity: 0.65
      }),
      M.layer('ellipse', { id: 'target', x: 600, y: 250, w: 150, h: 80, rotation: 12, pinchX: 0.25 }),
      M.lineFromPoints(
        [
          { x: 200, y: 400 },
          { x: 500, y: 400 }
        ],
        { id: 'line' }
      ),
      M.layer('text', { id: 'text', text: '42', font: 'Arial' })
    ];
    preparing = false;
    chooseArtwork('source');
    render();
  });
  assert(await menuDisabled(page, 'paste-appearance'));
  const undoBefore = await page.evaluate(() => undo.length);
  await click('copy-appearance');
  assert.equal(await page.evaluate(() => undo.length), undoBefore);
  const copied = await page.evaluate(() =>
    M.clone((appearanceClipboard as unknown as { style: Livery.Appearance }).style)
  );
  await page.evaluate(() => {
    layers()[0]!.gradient!.stops[0]!.colour = '#ffffff';
  });
  await select('target');
  const before = await page.evaluate(() => M.clone(selection()!));
  await click('paste-appearance');
  assert.deepEqual(await page.evaluate(() => M.appearanceOf(selection()!)), copied);
  const after = await page.evaluate(() => M.clone(selection()!));
  for (const k of ['id', 'kind', 'name', 'x', 'y', 'w', 'h', 'rotation', 'pinchX', 'visible'] as const)
    assert.deepEqual(after[k], before[k]);
  await click('undo');
  assert.deepEqual(await page.evaluate(() => layers().find(l => l.id === 'target')), before);
  await click('redo');
  assert.deepEqual(await page.evaluate(() => layers().find(l => l.id === 'target')), after);
  // Paste the detached snapshot across a multi-selection; geometry and text stay independent.
  await page.evaluate(() => {
    chooseArtwork('line');
    chooseArtwork('text', true);
    render();
  });
  assert(await menuDisabled(page, 'copy-appearance'));
  await click('paste-appearance');
  assert(
    await page.evaluate(() =>
      artworkSelection().every(l => l.fillType === 'gradient' && l.effect === 'Metallic' && l.opacity === 0.65)
    )
  );
  assert.equal(await page.evaluate(() => layers().find(l => l.id === 'text')!.text), '42');
  // Stripe width, colours, gaps and caps copy without replacing the target curve.
  await select('line');
  await page.evaluate(() => {
    M.setLineStyle(selection()!, {
      stripes: [{ width: 3, colour: '#112233' }, { width: 18 }, { width: 3 }],
      gap: 6,
      cap: 'round'
    });
    render();
  });
  await click('copy-appearance');
  await page.evaluate(() => {
    layers().push(
      M.lineFromPoints(
        [
          { x: 100, y: 100, out: { x: 150, y: 50 } },
          { x: 500, y: 180 }
        ],
        { id: 'line2' }
      )
    );
    chooseArtwork('line2');
    render();
  });
  const points = await page.evaluate(() => M.clone(selection()!.points));
  await click('paste-appearance');
  assert.deepEqual(await page.evaluate(() => selection()!.points), points);
  assert.deepEqual(
    await page.evaluate(() => M.lineStyle(selection()!)),
    await page.evaluate(() => M.lineStyle(layers().find(l => l.id === 'line')!))
  );
  // Labelled paint and base paint share the same appearance controls.
  await page.evaluate(() => {
    selected = null;
    selectedPaint = 'r:' + activeView()!.regions[0]!.id;
    render();
  });
  await click('paste-appearance');
  assert.equal(await page.evaluate(() => paintRegions()[0]!.effect), 'Metallic');
  await click('copy-appearance');
  await click('base');
  await click('paste-appearance');
  assert.equal(await page.evaluate(() => project!.fillType), 'gradient');
  assert.equal(await page.evaluate(() => project!.gradient!.angle), 72);
  // Image content is never replaced: only compatible opacity is transferred.
  await select('target');
  await click('copy-appearance');
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    layers().push(M.layer('image', { id: 'image', src: c.toDataURL(), opacity: 1 }));
    chooseArtwork('image');
    render();
  });
  const src = await page.evaluate(() => selection()!.src);
  await click('paste-appearance');
  assert.equal(await page.evaluate(() => selection()!.src), src);
  assert.equal(await page.evaluate(() => selection()!.opacity), 0.65);
  await click('copy-appearance');
  await select('text');
  const fill = await page.evaluate(() => selection()!.fill);
  await click('paste-appearance');
  assert.equal(await page.evaluate(() => selection()!.fill), fill);
  await select('text');
  await page.evaluate(() => {
    (selection() as Livery.TextLayer).font = 'Impact';
    render();
  });
  await click('copy-appearance');
  await page.evaluate(() => {
    layers().push(M.layer('text', { id: 'text2', text: '99', font: 'Arial' }));
    chooseArtwork('text2');
    render();
  });
  await click('paste-appearance');
  assert.equal(await page.evaluate(() => selection()!.font), 'Impact');
  assert.equal(await page.evaluate(() => selection()!.text), '99');
  // A solid source resets the target's gradient; clipboard can be reused across projects.
  await page.evaluate(() => {
    chooseArtwork('source');
    delete selection()!.gradient;
    selection()!.fillType = 'solid';
    render();
  });
  await click('copy-appearance');
  await select('target');
  await click('paste-appearance');
  assert.equal(await page.evaluate(() => selection()!.gradient), undefined);
  await page.screenshot({ path: path.join(out, '29-copy-appearance.png') });
  const saved = await page.evaluate(() => M.clone(project));
  await page.evaluate(() => flushSave());
  await app.close();
  await launch();
  assert.deepEqual(await page.evaluate(() => project), saved);
  assert(await menuDisabled(page, 'paste-appearance'));
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: appearance snapshot, gradients/finish/opacity, geometry preservation, undo/redo, multiple targets, line stripes, paint areas/base, image safety, typeface, solid reset and persistence.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'appearance-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
