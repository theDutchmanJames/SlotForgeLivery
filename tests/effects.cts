// Paint effects: the ten looks, their strength, one light over all panels, and nothing of it in print.
const path: typeof import('node:path') = require('node:path'),
  fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  shots = process.env.LIVERY_UI_SHOTS;
(async () => {
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: tidy(path.join(root, 'test-output', 'effects-' + Date.now()))
  } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  const launch = () =>
    electron.launch({
      executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
      args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
      env
    });
  let app = await launch();
  const ready = async () => {
    const page = await app.firstWindow();
    await page.waitForSelector('#tools button', { state: 'attached' });
    await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
    return page;
  };
  try {
    let page = await ready();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const demo = await fs.readFile(path.join(root, 'docs/demo-car.svg'), 'utf8');
    await page.evaluate(demo => {
      setProject(
        M.newProject({ name: 'Effects', scale: '1:32', views: { left: V.importSVG(demo) } } as Livery.Template)
      );
      currentView = 'left';
      preparing = false;
      selected = null;
      selectedPaint = null;
      project!.base = '#1f5fae';
      const open = () =>
        document
          .querySelectorAll<HTMLDetailsElement>('details[data-inspector-folder="finish"]')
          .forEach(d => (d.open = true));
      render();
      open();
    }, demo);
    // What a paint looks like: the average colour and the spread over a panel.
    const look = () =>
      page.evaluate(async () => {
        const img = new Image();
        img.src =
          'data:image/svg+xml;base64,' +
          btoa(unescape(encodeURIComponent(V.standalone(project!, 'left', 'look', { effects: true }))));
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 1000;
        c.height = 600;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, 1000, 600);
        const b = activeView()!.regions.find(r => r.role === 'body')!.bounds,
          data = ctx.getImageData(b.x, b.y, b.w, b.h).data;
        let hash = 0;
        for (let i = 0; i < data.length; i += 4) hash = (hash * 31 + data[i] * 7 + data[i + 1] * 3 + data[i + 2]) | 0;
        return hash;
      });
    const names = await page.evaluate(() => M.EFFECTS);
    assert.equal(names.length, 10);
    assert.equal(await page.locator('[data-effect] svg').count(), 10, 'every effect has a sample');
    const looks = new Set<number>();
    for (const name of names) {
      await page.locator(`[data-effect="${name}"]`).click();
      assert.equal(await page.evaluate(() => project!.effect), name);
      assert.equal(await page.locator(`[data-effect="${name}"]`).getAttribute('aria-pressed'), 'true');
      looks.add(await look());
      if (shots) await page.screenshot({ path: path.join(shots, 'effect-' + name.replace(' ', '-') + '.png') });
    }
    assert.equal(looks.size, 10, 'every effect looks different');

    // The strength: live while dragging, one undo step, and it shows.
    await page.locator('[data-effect="Candy"]').click();
    const natural = await look(),
      steps = await page.evaluate(() => undo.length);
    await page.locator('#effect-strength').evaluate(el => {
      for (const v of ['80', '90', '100']) {
        (el as HTMLInputElement).value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.evaluate(() => project!.effectStrength), 1);
    assert.equal(await page.evaluate(() => undo.length), steps + 1);
    assert.equal(await page.locator('[data-effect-output]').textContent(), '100%');
    assert.notEqual(await look(), natural);
    await page.evaluate(() => actions.undo());
    assert.equal(await look(), natural);
    await page.evaluate(() => actions.redo());

    // It travels with the paint: checks on import, saved liveries, another car, copied appearance.
    const kept = await page.evaluate(() => {
      const r = activeView()!.regions.find(r => r.role === 'body')!;
      Object.assign(r, { colour: '#e0a93a', effect: 'Chrome', effectStrength: 0.35 });
      layers().push(M.layer('text', { text: '27', effect: 'Carbon fibre', effectStrength: 0.8 }));
      const checked = validateProject(project!),
        livery = validateLivery(M.liveryFromProject(project!, 'Chrome livery')),
        worn = M.applyLivery(M.newProject(M.clone(project!.template)), livery),
        style = M.appearanceOf(layers()[0]),
        other = M.applyAppearance(M.layer('rect'), style),
        of = (p: Livery.Project) => {
          const body = p.template.views.left!.regions.find(r => r.role === 'body')!,
            art = p.views.left![0];
          return [p.effect, p.effectStrength, body.effect, body.effectStrength, art.effect, art.effectStrength];
        };
      return {
        open: of(project!),
        checked: of(checked),
        worn: of(worn),
        copied: [other.effect, other.effectStrength],
        wild: M.validateLayer({ ...layers()[0], effect: 'Rainbow', effectStrength: 40 })
      };
    });
    assert.deepEqual(kept.open, ['Candy', 1, 'Chrome', 0.35, 'Carbon fibre', 0.8]);
    assert.deepEqual(kept.checked, kept.open);
    assert.deepEqual(kept.worn, kept.open);
    assert.deepEqual(kept.copied, ['Carbon fibre', 0.8]);
    assert.deepEqual(
      [kept.wild.effect, kept.wild.effectStrength],
      ['Solid', 1],
      'unknown values from a file are checked'
    );

    // Every panel in one paint shares its light, also over a gradient; other paints have their own.
    const shared = await page.evaluate(() => {
      const v = V.importSVG(
        '<svg xmlns="http://www.w3.org/2000/svg">' +
          Array.from(
            { length: 40 },
            (_, i) => `<rect x="${(i % 10) * 90}" y="${Math.floor(i / 10) * 90}" width="80" height="80" fill="white"/>`
          ).join('') +
          '</svg>'
      );
      for (const r of v.regions) r.role = 'body';
      const p = M.newProject({ name: 'Panels', views: { left: v } } as Livery.Template);
      p.effect = 'Metal flake';
      const count = (p: Livery.Project) =>
        (V.standalone(p, 'left', 'count', { effects: true }).match(/<pattern /g) || []).length;
      const one = count(p);
      v.regions[3].colour = '#ff0000';
      p.template.views.left = v;
      return { bodies: v.regions.filter(r => r.role === 'body').length, one, two: count(p) };
    });
    assert(shared.bodies >= 40);
    assert.equal(shared.one, 1, 'one set of flakes for the whole car');
    assert.equal(shared.two, 2);

    // On screen only: the plan and the masks keep the plain colours, and Finish turns it off.
    assert(
      await page.evaluate(() => {
        const report = makeReport();
        return report.includes('Chrome') && !/<pattern |-chrome|-shine|-candy/.test(report);
      })
    );
    await page.locator('#paint-preview').uncheck();
    assert.equal(await page.locator('#artboard pattern').count(), 0);
    await page.locator('#paint-preview').check();
    if (shots) {
      await page.locator('#effect-strength').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots, 'effects-mixed.png') });
    }

    const saved = await page.evaluate(() => M.clone(project));
    await page.evaluate(() => flushSave());
    assert.deepEqual(errors, []);
    await app.close();
    app = await launch();
    page = await ready();
    assert.deepEqual(await page.evaluate(() => project), saved, 'effects and strengths are saved');
    console.log(
      'PASS: ten different effects with samples, live strength with one undo step, kept on import, in liveries, on another car and after a restart, shared by all panels, never in print.'
    );
  } finally {
    await app.close().catch(() => {});
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
