const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  { tidy }: import('./tidy.cts').Exports = require('./tidy.cts'),
  { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  profile = tidy(path.join(root, 'test-output', 'review-more-' + Date.now()));
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
// What each check found, filled in step by step and asserted at the end.
const results = {} as {
  backup501: string | { size: number; assets: number; error: string };
  polygonClipping: { alphaBefore: number; alphaAfter: number; sample: Livery.Point };
  rotation: { before: number | undefined; imported: number | undefined };
  lineLiveryScale: Record<string, number | undefined>;
  photoResume: { source?: string; regions: number; showPhoto?: boolean; preparing: boolean; photoImages: number };
};
async function launch() {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: require('electron') as string, args: [root], env });
  page = await app.firstWindow();
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
(async () => {
  await launch();
  results.backup501 = await page.evaluate(async () => {
    const a = { id: 'test', name: 'Square', type: 'shape', layer: M.layer('rect') },
      pkg = {
        format: 'slotforge-paintshop',
        version: 1,
        kind: 'library',
        data: {
          templates: [],
          projects: [],
          liveries: [],
          assets: Array.from({ length: 501 }, (_, i) => ({ ...M.clone(a), id: 'a' + i }))
        }
      };
    try {
      await readPackage(new File([JSON.stringify(pkg)], 'own-backup.sfpaint'));
      return 'accepted';
    } catch (e) {
      return { size: JSON.stringify(pkg).length, assets: 501, error: (e as Error).message };
    }
  });
  results.polygonClipping = await page.evaluate(async () => {
    const l = M.shapeFromPoints(
      [
        { x: 300, y: 200 },
        { x: 500, y: 200 },
        { x: 400, y: 350 }
      ],
      { fill: '#ff0000' }
    );
    l.points![1]!.x = 1.5;
    const image = async (markup: string) => {
      const img = new Image();
      img.src =
        'data:image/svg+xml;base64,' +
        btoa('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600">' + markup + '</svg>');
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 1000;
      c.height = 600;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return ctx;
    };
    const plain = await image(V.layerMarkup(l)),
      p = M.transformPoint(M.layerMatrix(l), { x: 240, y: 20 }),
      alphaBefore = plain.getImageData(p.x, p.y, 1, 1).data[3]!;
    l.pinchX = 0.4;
    const warped = await image(V.layerMarkup(l)),
      q = M.transformPoint(M.layerMatrix(l), { x: 240, y: 20 }),
      alphaAfter = warped.getImageData(q.x, q.y, 1, 1).data[3]!;
    return { alphaBefore, alphaAfter, sample: q };
  });
  results.rotation = await page.evaluate(() => {
    const l = M.layer('rect', { rotation: -450 });
    return { before: l.rotation, imported: M.validateLayer(l).rotation };
  });
  // Stroke widths should scale with the livery when moving between different-sized car templates.
  results.lineLiveryScale = await page.evaluate(() => {
    const body = (w: number, h: number) => ({ regions: [], bounds: { x: 0, y: 0, w, h } }),
      src = M.newProject({ name: 'Large', views: { left: body(800, 400) } } as unknown as Livery.Template);
    src.views.left = [
      M.lineFromPoints(
        [
          { x: 0, y: 0 },
          { x: 800, y: 400 }
        ],
        { lineStripes: [{ width: 20 }] }
      )
    ];
    const target = M.newProject({ name: 'Small', views: { left: body(400, 200) } } as unknown as Livery.Template),
      l = M.applyLivery(target, M.liveryFromProject(src));
    return {
      pathWidthBefore: src.views.left[0].w,
      pathWidthAfter: l.views.left[0].w,
      stripeWidthBefore: M.lineThickness(src.views.left[0]),
      stripeWidthAfter: M.lineThickness(l.views.left[0])
    };
  });
  await page.evaluate(() => closeDialog());
  // Reopen a project that was saved partway through photo tracing.
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 100;
    const src = c.toDataURL(),
      view = {
        regions: [],
        bounds: { x: 100, y: 100, w: 800, h: 400 },
        source: 'photo',
        showPhoto: true,
        photo: { src, x: 100, y: 100, w: 800, h: 400 }
      };
    setProject(M.newProject({ name: 'Unfinished photo', views: { left: view } } as unknown as Livery.Template));
    preparing = true;
    render();
    await flushSave();
  });
  await app.close();
  await launch();
  results.photoResume = await page.evaluate(() => ({
    source: activeView()!.source,
    regions: activeView()!.regions.length,
    showPhoto: activeView()!.showPhoto,
    preparing,
    photoImages: art.querySelectorAll('image').length
  }));
  await app.close();
  app = null!;
  assert.equal(results.backup501, 'accepted');
  assert.equal(results.polygonClipping.alphaBefore, 255);
  assert(results.polygonClipping.alphaAfter > 250);
  assert.equal(results.rotation.imported, -90);
  assert.equal(results.lineLiveryScale.stripeWidthAfter, 10);
  assert.equal(results.photoResume.preparing, true);
  assert(results.photoResume.photoImages > 0);
  await fs.writeFile(path.join(root, 'test-output', 'review-geometry-fixed.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
})().catch(async e => {
  console.error(e);
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
