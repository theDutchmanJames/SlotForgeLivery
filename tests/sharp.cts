// Exact drawing for prints and pictures: prepared outlines look the same as the masked drawing
// (panels, gradients, warped artwork, outlines, shadows), and a PDF holds no pictures of them.
const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out = path.join(root, 'test-output'),
  pdf = tidy(path.join(out, 'sharp-' + Date.now() + '.pdf'));
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
async function run() {
  await fs.mkdir(out, { recursive: true });
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: tidy(path.join(out, 'profile-sharp-' + Date.now())),
    PAINTSHOP_TEST_PDF: pdf
  } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
    args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env,
    timeout: 30000
  });
  page = await app.firstWindow();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await page.evaluate(async () => {
    await showShowroom();
    await startStockCar();
  });
  await page.waitForFunction(() => !!project && !setup);
  const same = await page.evaluate(async () => {
    const b = activeView()!.bounds!,
      k = currentView,
      stops = [
        { offset: 0, colour: '#d6383e' },
        { offset: 1, colour: '#ffd100' }
      ];
    mutate(() => {
      project!.base = '#1f5fa8';
      const r = activeView()!.regions.find(r => r.role === 'body')!;
      Object.assign(r, { fillType: 'gradient', gradient: { angle: 0, strength: 1, stops } });
      project!.views[k] = [
        M.layer('rect', { fill: '#ffffff', x: b.x + 90, y: b.y + 90, w: 380, h: 50, rotation: -7 }),
        M.layer('rect', {
          fill: '#2b8887',
          x: b.x + 480,
          y: b.y + 90,
          w: 180,
          h: 80,
          pinchX: 0.4,
          skewX: 12,
          outlineWidth: 5,
          outlineColour: '#111111',
          shadowX: 6,
          shadowY: 6,
          shadowColour: '#444444'
        }),
        M.layer('text', { text: '27', fill: '#ffd100', x: b.x + 330, y: b.y + 90, w: 90, h: 80, pinchY: 0.3 })
      ];
    });
    const picture = async (svg: string) => {
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await image.decode();
        const c = document.createElement('canvas');
        c.width = 2000;
        c.height = 1200;
        const x = c.getContext('2d')!;
        x.fillStyle = '#fff';
        x.fillRect(0, 0, 2000, 1200);
        x.drawImage(image, 0, 0, 2000, 1200);
        return x.getImageData(0, 0, 2000, 1200).data;
      },
      p = M.snapshotCopy(project!),
      before = V.standalone(p, k, 'sharp');
    await Geometry.prepareDrawing(p);
    const after = V.standalone(p, k, 'sharp'),
      a = await picture(before),
      c = await picture(after);
    let far = 0;
    for (let i = 0; i < a.length; i += 4)
      if (Math.abs(a[i] - c[i]) + Math.abs(a[i + 1] - c[i + 1]) + Math.abs(a[i + 2] - c[i + 2]) > 150) far++;
    return {
      far: far / (a.length / 4),
      masked: /<mask/.test(before) && /warp-/.test(before),
      exact: !/<mask/.test(after) && !/warp-/.test(after) && /clip-path/.test(after),
      // The canvas and its clicks keep their own drawing.
      canvas: /data-paint-region/.test(V.renderView(p, k, { id: 'x', interactive: true }))
    };
  });
  assert(same.masked, 'the drawing used masks and a mesh before');
  assert(same.exact, 'and outlines after');
  assert(same.canvas);
  assert(same.far < 0.001, (same.far * 100).toFixed(3) + ' % of the pixels differ clearly');

  await page.evaluate(async () => {
    await actions.pdf();
  });
  await page.waitForFunction(() => /PDF saved/.test(document.querySelector('#toast')!.textContent!), null, {
    timeout: 60000
  });
  const mupdf = (await import('mupdf')) as unknown as {
      Document: { openDocument(b: Buffer, t: string): { countPages(): number; loadPage(i: number): any } };
      Device: new (d: object) => { close(): void };
      Matrix: { identity: unknown };
    },
    doc = mupdf.Document.openDocument(await fs.readFile(pdf), 'application/pdf');
  let pictures = 0;
  for (let i = 0; i < doc.countPages(); i++) {
    const device = new mupdf.Device({ fillImage: () => void pictures++ });
    doc.loadPage(i).run(device, mupdf.Matrix.identity);
    device.close();
  }
  assert.equal(pictures, 0, 'the workshop PDF is drawn, not pictured');
  assert.deepEqual(errors, []);
  console.log('PASS: prints and pictures drawn with exact outlines, the same to the eye, and no pictures in the PDF.');
}
run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app?.close());
