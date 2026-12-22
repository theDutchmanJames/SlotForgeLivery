const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  // What each probe found, filled in step by step and asserted at the end.
  results = {} as {
    undoClick: { redoBefore: number; undoBefore: number; redoAfter?: number; undoAfter?: number; fill?: unknown };
    rotationRoundTrip: { before: unknown; after: unknown };
    cancelSVG: { cancelledDialogReopened: boolean; viewReplaced: boolean; artworkRemaining: number };
    gradientRoundTrip: { original: unknown; imported: unknown };
    curvePinchBounds: Record<string, unknown>;
    maskCost: { n: number; k: number; ms: number; bytes: number }[];
    manualRecovery: { loadBlocked: boolean; templates: number; toast: string | null; disk?: string };
    failedRecoverySave: { failed: boolean; message?: string; primary?: string; backup?: string };
  };
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
async function launch(profile: string) {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: require('electron') as string, args: [root], env });
  page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
async function seed() {
  await page.evaluate(() => {
    const v = V.importSVG(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="600" fill="white"/></svg>'
    );
    setProject(M.newProject({ id: M.uid(), name: 'Review', scale: '1:32', views: { left: v } }));
    preparing = false;
    layers().push(M.layer('rect', { id: 'shape', x: 300, y: 200, w: 200, h: 100 }));
    chooseArtwork('shape');
    render();
  });
}
async function main() {
  await launch(tidy(path.join(out, 'review-probes-' + Date.now())));
  await seed();
  results.undoClick = await page.evaluate(() => {
    mutate(() => (layers()[0].fill = '#ff0000'));
    actions.undo();
    return { redoBefore: redo.length, undoBefore: undo.length };
  });
  const pt = await page.evaluate(() => {
    const p = new DOMPoint(400, 250).matrixTransform(art.getScreenCTM()!);
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(pt.x, pt.y);
  Object.assign(
    results.undoClick,
    await page.evaluate(() => ({ redoAfter: redo.length, undoAfter: undo.length, fill: layers()[0].fill }))
  );
  // UI can resize text below the package validator's rotation lower bound.
  results.rotationRoundTrip = await page.evaluate(() => {
    const l = layers()[0];
    l.rotation = -720;
    return { before: l.rotation, after: M.validateLayer(l).rotation };
  });
  // Controlled delayed file read, then cancel the import before decoding completes.
  results.cancelSVG = await page.evaluate(async () => {
    closeDialog();
    addCarDialog('left', true);
    const original = JSON.stringify(activeView());
    pendingAdd = { ...pendingAdd, name: project!.template.name, key: 'left', kind: 'svg', scale: '1:32' };
    let release: ((text: string) => void) | undefined;
    const delayed = { name: 'delayed.svg', size: 100, text: () => new Promise(r => (release = r)) };
    // A stand-in for a File: importCar only reads its name, size and text().
    const task = importCar(delayed as unknown as File);
    closeDialog();
    release!('<svg xmlns="http://www.w3.org/2000/svg"><ellipse cx="100" cy="100" rx="100" ry="50"/></svg>');
    await task;
    const result = {
      cancelledDialogReopened: document.querySelector<HTMLDialogElement>('#dialog')!.open,
      viewReplaced: JSON.stringify(activeView()) !== original,
      artworkRemaining: layers().length
    };
    closeDialog();
    return result;
  });
  await seed();
  results.gradientRoundTrip = await page.evaluate(() => {
    const r = activeView()!.regions[0]!;
    r.partLabel = 'Bodywork';
    r.fillType = 'gradient';
    r.gradient = M.defaultGradient('#ff0000');
    return { original: r.gradient, imported: V.validateView(activeView()!).regions[0]!.gradient };
  });
  // Previews must update when a copied child extends beyond its original shape dimensions.
  results.curvePinchBounds = await page.evaluate(() => {
    const l = M.shapeFromPoints(
      [
        { x: 300, y: 200 },
        { x: 500, y: 200 },
        { x: 400, y: 350 }
      ],
      { fill: '#ff0000' }
    );
    l.points![1]!.x = 1.5;
    const plain = V.layerMarkup(l);
    l.pinchX = 0.4;
    return {
      localBounds: M.layerLocalBounds(l),
      actualPathBounds: M.pathBounds(M.mapPathPoints(l.points!, p => ({ x: p.x * l.w, y: p.y * l.h }))),
      plainHasOutside: plain.includes('300 0'),
      warped: V.layerMarkup(l).includes('clipPath')
    };
  });
  results.maskCost = await page.evaluate(() => {
    function measure(n: number, k: number) {
      const all = Array.from({ length: n }, (_, i) => ({
        id: 'r' + i,
        name: 'Region',
        role: 'protected',
        markup: `<rect data-geometry="true" x="${20 + (i % 20) * 40}" y="${20 + Math.floor(i / 20) * 10}" width="20" height="8"/>`,
        bounds: { x: 20 + (i % 20) * 40, y: 20 + Math.floor(i / 20) * 10, w: 20, h: 8 }
      }));
      const v = {
        source: 'svg',
        regions: all
          .slice(0, k)
          .map(r => ({ ...r, id: 'p' + r.id, role: 'body', sourceRegionId: r.id, contourIndex: -1 })),
        vectorSource: { regions: all },
        bounds: { x: 0, y: 0, w: 1000, h: 600 }
      };
      const p = M.newProject({ name: 'Cost', views: { left: v } } as unknown as Livery.Template),
        start = performance.now(),
        svg = V.standalone(p, 'left');
      return { n, k, ms: Math.round(performance.now() - start), bytes: svg.length };
    }
    return [measure(100, 20), measure(300, 50)];
  });
  await app.close();
  app = null!;
  // Recovery of a validated external backup is currently blocked forever after corrupt startup.
  const corrupt = tidy(path.join(out, 'review-corrupt-' + Date.now()));
  await fs.mkdir(corrupt, { recursive: true });
  await fs.writeFile(path.join(corrupt, 'paintshop-library.json'), 'broken json');
  await launch(corrupt);
  results.manualRecovery = await page.evaluate(async () => {
    closeDialog();
    const v = V.importSVG('<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="50"/></svg>'),
      t = { id: 'backup', name: 'Recovered car', views: { left: v } },
      pkg = { format: 'slotforge-paintshop', version: 1, kind: 'template', data: t };
    await readPackage(new File([JSON.stringify(pkg)], 'backup.sfpaint', { type: 'application/json' }));
    await importConfirmed();
    await flushSave();
    return { loadBlocked, templates: store.templates.length, toast: document.querySelector('#toast')!.textContent };
  });
  results.manualRecovery.disk = JSON.stringify(await page.evaluate(() => window.desktop.librarySnapshot()));
  assert.equal(await fs.readFile(path.join(corrupt, 'paintshop-library.json'), 'utf8'), 'broken json');
  await app.close();
  app = null!;
  // A rejected stale SQLite transaction must not change the migration originals.
  const recovered = tidy(path.join(out, 'review-backup-' + Date.now()));
  await fs.mkdir(recovered, { recursive: true });
  await fs.writeFile(path.join(recovered, 'paintshop-library.json'), 'broken json');
  await fs.writeFile(
    path.join(recovered, 'paintshop-library.json.backup'),
    JSON.stringify({ schema: 1, templates: [], liveries: [], assets: [], projects: [], current: null })
  );
  await launch(recovered);
  results.failedRecoverySave = await page.evaluate(async () => {
    try {
      await window.desktop.save({ revision: -1, items: [], nodes: [], blobs: [], deleteItems: [], deleteNodes: [] });
      return { failed: false };
    } catch (e) {
      return { failed: true, message: (e as Error).message };
    }
  });
  results.failedRecoverySave.primary = await fs.readFile(path.join(recovered, 'paintshop-library.json'), 'utf8');
  results.failedRecoverySave.backup = await fs.readFile(path.join(recovered, 'paintshop-library.json.backup'), 'utf8');
  await app.close();
  app = null!;
  assert.equal(results.undoClick.redoAfter, 1);
  assert.equal(results.undoClick.undoAfter, 0);
  assert.deepEqual(results.cancelSVG, { cancelledDialogReopened: false, viewReplaced: false, artworkRemaining: 1 });
  assert.equal(results.manualRecovery.loadBlocked, false);
  assert.equal(JSON.parse(results.manualRecovery.disk).templates.length, 1);
  assert.equal(JSON.parse(results.failedRecoverySave.backup).schema, 1);
  assert.equal(results.failedRecoverySave.failed, true);
  assert.equal(results.failedRecoverySave.primary, 'broken json');
  assert(results.maskCost[1].bytes < 300000);
  await fs.writeFile(path.join(out, 'review-reliability-fixed.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}
main().catch(async e => {
  console.error(e);
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
