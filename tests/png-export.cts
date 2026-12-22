const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require('playwright');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'png-' + Date.now())),
  runtime = process.env.ELECTRON_BINARY || (require('electron') as string);
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
const click = (a: string) => clickAction(page, a);
async function run() {
  await fs.mkdir(out, { recursive: true });
  const env = { ...process.env, PAINTSHOP_TEST_DATA: profile } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: runtime, args: process.env.PAINTSHOP_PACKAGED ? [] : [root], env });
  page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
  await page.evaluate(() => {
    const body = (x: number, y: number, w: number, h: number): Livery.Region => ({
        id: M.uid(),
        name: 'Body',
        role: 'body',
        markup: `<rect data-geometry="true" x="${x}" y="${y}" width="${w}" height="${h}"/>`,
        bounds: { x, y, w, h }
      }),
      view: Livery.CarView = {
        regions: [body(200, 100, 600, 400)],
        bounds: { x: 200, y: 100, w: 600, h: 400 },
        source: 'svg',
        photo: null
      };
    setProject(
      M.newProject({
        id: M.uid(),
        name: 'PNG test',
        scale: '1:32',
        views: { left: view, right: { ...M.clone(view), regions: [body(300, 100, 200, 400)] } }
      })
    );
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    c.getContext('2d')!.fillStyle = '#00ff00';
    c.getContext('2d')!.fillRect(0, 0, 2, 2);
    project!.views.left = [
      M.layer('rect', { fill: '#ff0000', x: 400, y: 250, w: 100, h: 100 }),
      M.layer('image', { src: c.toDataURL(), x: 550, y: 250, w: 100, h: 100 }),
      M.layer('rect', { fill: '#0000ff', x: 600, y: 150, w: 50, h: 50, visible: false })
    ];
    selected = layers()[0].id;
    preparing = false;
    render();
  });
  const before = await page.evaluate(() => ({
    project: M.clone(project),
    view: currentView,
    selected,
    undo: undo.length
  }));
  await click('png');
  await page.locator('#png-effects').uncheck();
  await page.locator('#png-size').selectOption('1000');
  await page.waitForFunction(() => !document.querySelector('#png-save')!.disabled);
  assert.equal(await page.locator('#png-view').inputValue(), 'left');
  await page.screenshot({ path: path.join(out, '31-transparent-png.png') });
  const file = path.join(out, 'transparent-car.png');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = (async (_window: Electron.BaseWindow, options: Electron.SaveDialogOptions) => {
      if (options.filters![0].extensions[0] !== 'png') throw new Error('Wrong file filter');
      return { canceled: false, filePath: file };
    }) as typeof dialog.showSaveDialog;
  }, file);
  await page.locator('#png-save').click();
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Transparent PNG saved.');
  const bytes = await fs.readFile(file);
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  const pixels = await page.evaluate(
    async data => {
      const im = new Image();
      im.src = data;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(im, 0, 0);
      const at = (x: number, y: number) => [
        ...ctx.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data
      ];
      return {
        w: c.width,
        h: c.height,
        corner: at(0, 0),
        white: at(0.2, 0.5),
        red: at(0.4, 0.5),
        decal: at(0.65, 0.5),
        hidden: at(0.7, 0.2)
      };
    },
    'data:image/png;base64,' + bytes.toString('base64')
  );
  assert.equal(pixels.w, 1000);
  assert(pixels.h > 660 && pixels.h < 680);
  assert.equal(pixels.corner[3], 0);
  assert.deepEqual(pixels.white, [255, 255, 255, 255]);
  assert.deepEqual(pixels.red, [255, 0, 0, 255]);
  assert.deepEqual(pixels.decal, [0, 255, 0, 255]);
  assert.deepEqual(pixels.hidden, [255, 255, 255, 255]);
  await click('png');
  await page.locator('#png-view').selectOption('right');
  await page.locator('#png-size').selectOption('1000');
  await page.waitForFunction(() => !document.querySelector('#png-save')!.disabled);
  assert.equal(await page.locator('#png-info').textContent(), '505 × 1000 pixels · Transparent PNG');
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true }) as Electron.SaveDialogReturnValue;
  });
  await page.locator('#png-save').click();
  await page.waitForFunction(() => !document.querySelector('#png-save')!.disabled);
  assert(await page.locator('#png-save').isVisible());
  assert.deepEqual(await fs.readFile(file), bytes);
  await click('close-dialog');
  assert.deepEqual(
    await page.evaluate(() => ({ project: M.clone(project), view: currentView, selected, undo: undo.length })),
    before
  );
  assert(
    await page.evaluate(async () => {
      try {
        await window.desktop.exportPNG({ name: 'invalid', dataURL: 'data:text/html;base64,AAAA' });
        return false;
      } catch {
        return true;
      }
    })
  );
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: native PNG save/signature, cropped resolution, alpha transparency, white bodywork, colours, PNG decal, hidden artwork, view selection, cancellation and unchanged project.'
  );
}
run().catch(async e => {
  console.error(e);
  if (page) await page.screenshot({ path: path.join(out, 'png-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
