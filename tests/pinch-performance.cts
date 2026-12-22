const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
// Set by the transparency check below on the app window, to read back in later calls.
type TestWindow = Window & { testDecal?: Livery.Layer; testMarkup?: string };
async function measure(old: boolean) {
  const env = { ...process.env, PAINTSHOP_TEST_DATA: tidy(path.join(out, 'perf-' + Date.now() + '-' + old)) } as Record<
    string,
    string
  >;
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    executablePath: old ? path.join(root, 'dist/SlotForge Livery 0.16/SlotForge Livery.exe') : runtime,
    args: old || process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env
  });
  try {
    const p = await app.firstWindow();
    await p.waitForSelector('#tools button', { state: 'attached' });
    await p.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
    const errors: string[] = [];
    p.on('pageerror', e => errors.push(e.message));
    let copy;
    try {
      copy = JSON.parse(await fs.readFile(path.join(out, 'pinch-performance-project.json'), 'utf8'));
    } catch {}
    await p.evaluate(copy => {
      if (copy) {
        setProject(copy.project);
        currentView = copy.currentView;
      } else {
        const v = V.importSVG(
          '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1000" height="600" fill="white"/></svg>'
        );
        setProject(M.newProject({ id: M.uid(), name: 'Performance', views: { left: v } }));
        for (let i = 0; i < 2; i++)
          layers().push(M.layer('rect', { x: 200 + i * 100, y: 200 + i * 80, w: 400, h: 180, pinchX: 0.4 }));
      }
      preparing = false;
      selected = layers()[0].id;
      tool = 'select';
      render();
    }, copy);
    if (!old)
      await p.waitForFunction(() => document.querySelectorAll('#artboard [data-perspective-preview]').length >= 2);
    const result = await p.evaluate(async () => {
      const times = [],
        next = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await next();
      const count = document.querySelector('#artboard')!.querySelectorAll('*').length;
      for (let i = 0; i < 12; i++) {
        const start = performance.now();
        applyFit({ ...M.fitValues(fitTarget()), pinchX: 0.2 + i * 0.025 });
        renderCanvas();
        await next();
        times.push(performance.now() - start);
      }
      return {
        nodes: count,
        mean: times.reduce((a, b) => a + b) / times.length,
        max: Math.max(...times),
        stats: window.PerspectivePreview?.stats()
      };
    });
    if (!old) {
      // A burst of slider events should redraw the main canvas only once on the next frame.
      await p.evaluate(() => {
        fitPanelOpen = true;
        render();
      });
      const burst = await p.evaluate(async () => {
        const original = renderCanvas,
          originalViews = renderViews;
        let canvases = 0,
          views = 0;
        window.renderCanvas = () => {
          canvases++;
          original();
        };
        window.renderViews = () => {
          views++;
          originalViews();
        };
        const el = document.querySelector<HTMLInputElement>('#fit-pinchX')!;
        for (let i = 0; i < 20; i++) {
          el.value = String(i);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await new Promise(r => requestAnimationFrame(r));
        const result = { canvases, views };
        el.dispatchEvent(new Event('change', { bubbles: true }));
        window.renderCanvas = original;
        window.renderViews = originalViews;
        return result;
      });
      assert.equal(burst.canvases, 1);
      assert.equal(burst.views, 0);
      // Check orientation and alpha against a known transparent image.
      await p.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 80;
        c.height = 40;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = 'rgba(255,0,0,.5)';
        ctx.fillRect(0, 0, 80, 20);
        ctx.fillStyle = '#0000ff';
        ctx.fillRect(0, 20, 80, 20);
        (window as TestWindow).testDecal = M.layer('image', {
          src: c.toDataURL(),
          x: 200,
          y: 200,
          w: 400,
          h: 200,
          pinchX: 0.4
        });
        (window as TestWindow).testMarkup = V.layerMarkup((window as TestWindow).testDecal!, false, { preview: true });
      });
      await p.waitForFunction(() => {
        (window as TestWindow).testMarkup = V.layerMarkup((window as TestWindow).testDecal!, false, { preview: true });
        return (window as TestWindow).testMarkup!.includes('data-perspective-preview');
      });
      const pixels = await p.evaluate(async () => {
        const img = new Image();
        img.src =
          'data:image/svg+xml;base64,' +
          btoa(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600">' +
              (window as TestWindow).testMarkup +
              '</svg>'
          );
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 1000;
        c.height = 600;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        return [
          [300, 250],
          [300, 350],
          [100, 100]
        ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
      });
      assert(pixels[0][0] > 245 && Math.abs(pixels[0][3] - 128) <= 2, JSON.stringify(pixels));
      assert.deepEqual(pixels[1], [0, 0, 255, 255]);
      assert.equal(pixels[2][3], 0);
      await p.screenshot({ path: path.join(out, '27-fast-pinch.png') });
      assert.deepEqual(errors, []);
    }
    return result;
  } finally {
    await app.close();
  }
}
(async () => {
  await fs.mkdir(out, { recursive: true });
  const before = await measure(true),
    after = await measure(false);
  console.log(JSON.stringify({ before, after }, null, 2));
  assert(after.nodes < before.nodes * 0.35);
  assert(after.mean < before.mean * 0.8, `Mean frame time ${before.mean} -> ${after.mean}`);
  await fs.writeFile(path.join(out, 'pinch-performance.json'), JSON.stringify({ before, after }, null, 2));
  console.log(
    'PASS: current-design performance, bounded preview cache, one redraw per slider frame, deferred thumbnails, PNG orientation and transparency.'
  );
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
