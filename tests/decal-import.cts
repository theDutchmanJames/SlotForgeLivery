const fs: typeof import('node:fs/promises') = require('node:fs/promises'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { arrived }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { clickAction }: import('./inspector-helpers.cts').Exports = require('./inspector-helpers.cts');
const { tidy }: import('./tidy.cts').Exports = require('./tidy.cts');
const { _electron: electron }: typeof import('playwright') = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { convertVector }: typeof import('../src/vector-converter.cjs') = require('../src/vector-converter.cjs');
const root = path.resolve(__dirname, '..'),
  out = path.join(root, 'test-output'),
  profile = tidy(path.join(out, 'decal-import-' + Date.now()));
let app!: import('playwright').ElectronApplication, page!: import('playwright').Page;
const errors: string[] = [];
const click = (action: string) => clickAction(page, action);
const upload = (name: string, source: unknown) =>
  page.locator('#image-file').setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(typeof source === 'string' ? source : JSON.stringify(source))
  });
async function launch() {
  const env = {
    ...process.env,
    PAINTSHOP_TEST_DATA: profile,
    PAINTSHOP_TEST_PDF: path.join(out, 'decal-workshop.pdf')
  };
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: process.env.ELECTRON_BINARY || (require('electron') as string),
    args: process.env.PAINTSHOP_PACKAGED ? [] : [root],
    env
  });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#tools button', { state: 'attached' });
  await page.waitForFunction(() => performance.getEntriesByName('livery:ready').length > 0, null, { timeout: 60000 });
}
async function run() {
  await fs.mkdir(out, { recursive: true });
  await launch();
  await click('add-car');
  await page.locator('#car-name').fill('Decals integration');
  await page.locator('#choose-svg').click({ noWaitAfter: true });
  await page.locator('#car-file').setInputFiles(path.join(__dirname, 'fixtures/car.svg'));
  await (require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports).detailedEditor(page);
  await page.locator('[data-repair-check]').first().check();
  await page.locator('#panel-label').click();
  await page.locator('[data-part-label="Bodywork"]').click();
  await page.locator('#apply-repair').click();
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><defs><linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient><clipPath id="clip"><rect width="90" height="100"/></clipPath><path id="star" d="M120 20L190 20L155 90Z"/></defs><style>.colour{fill:url(#g)}</style><rect width="200" height="100" fill="white"/><g clip-path="url(#clip)"><circle class="colour" cx="45" cy="50" r="40"/></g><use href="#star" fill="green"/></svg>';
  const checks = await page.evaluate(svg => {
    const A = DecalArtwork;
    let rejected = 0;
    for (const bad of [
      '<script/>',
      '<image href="https://example.com/a.png"/>',
      '<foreignObject/>',
      '<style>rect{fill:url(https://example.com/x)}</style>',
      '<defs><g id="a"><use href="#a"/></g></defs><use href="#a"/>'
    ]) {
      try {
        A.sanitize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' + bad + '</svg>');
      } catch {
        rejected++;
      }
    }
    const clean = A.removePageBackground(svg),
      l = A.layer(clean, 'Test', 100);
    return {
      rejected,
      gradient: clean.includes('linearGradient'),
      white: clean.includes('fill="white"'),
      roundtrip: M.validateLayer(l).svg === l.svg
    };
  }, svg);
  assert.deepEqual(checks, { rejected: 5, gradient: true, white: false, roundtrip: true });
  assert(
    await page.evaluate(() => {
      const s =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0H100V100H0Z" fill="#ffffff"/><circle cx="50" cy="50" r="10" fill="red"/></svg>';
      return !DecalArtwork.removePageBackground(s).includes('path');
    }),
    'PDF rectangular page backgrounds are removable'
  );
  await upload('two-vector-decals.svg', svg);
  await page.waitForSelector('#decal-sheet-preview');
  await page.locator('#decal-white-page').check();
  await page.locator('#decal-split').check();
  for (const b of [
    [0, 0, 98, 100],
    [105, 0, 200, 100]
  ]) {
    const pts = await page.evaluate(
      b =>
        b.length &&
        [new DOMPoint(b[0], b[1]), new DOMPoint(b[2], b[3])].map(p => {
          const q = p.matrixTransform(document.querySelector<SVGSVGElement>('#decal-sheet-preview')!.getScreenCTM()!);
          return { x: q.x, y: q.y };
        }),
      b
    );
    assert(pts, 'the box corners are on screen');
    await page.mouse.move(pts[0]!.x + 0.5, pts[0]!.y + 0.5);
    await page.mouse.down();
    await page.mouse.move(pts[1]!.x - 0.5, pts[1]!.y - 0.5, { steps: 4 });
    await page.mouse.up();
  }
  assert.match(await page.locator('#decal-area-count').innerText(), /2 separate/);
  await page.locator('#decal-review').click();
  assert.equal(await page.locator('[data-decal-choice]').count(), 2);
  if (await page.locator('#decal-batch-placement').isVisible()) await page.locator('#decal-allow-batch').check();
  await page.locator('#decal-place').click();
  const first = await page.evaluate(() => M.clone(layers()));
  assert.equal(first.length, 2);
  assert(first.every(l => l.kind === 'vector' && l.crop));
  assert.equal(first[0].svg, first[1].svg, 'cropped decals share original source for storage deduplication');
  assert.equal(await page.evaluate(() => store.assets.length), 2);
  await click('group-artwork');
  await page.locator('#name-input').fill('Vector pair');
  await page.locator('#name-save').click();
  const original = await page.evaluate(() => M.clone(artworkSelection()));
  await page.locator('#group-scale').fill('150');
  await click('scale-artwork');
  assert.equal(await page.evaluate(() => artworkSelection()[0].w), original[0].w * 1.5);
  await click('undo');
  assert.deepEqual(await page.evaluate(() => layers()), original);
  await click('redo');
  await page.locator('[data-art-group]').first().click();
  const width = await page.evaluate(() => M.artworkBounds(artworkSelection()).w);
  await page.locator('#group-width').fill(String(width * 1.2));
  await page.locator('#group-width').dispatchEvent('change');
  assert(Math.abs((await page.evaluate(() => M.artworkBounds(artworkSelection()).w)) - width * 1.2) < 0.001);
  const beforeDrag = await page.evaluate(() => M.clone(artworkSelection()));
  const handle = await page.locator('[data-group-resize]').boundingBox();
  assert(handle, 'the group resize handle is on screen');
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 45, handle.y + 25, { steps: 5 });
  await page.mouse.up();
  assert(await page.evaluate(old => artworkSelection()[0].w > old[0].w, beforeDrag));
  await click('undo');
  assert.deepEqual(await page.evaluate(() => layers()), beforeDrag);
  // Native sheet: independent decals, nested groups, curved type and custom font.
  const candidate =
    process.env.TEST_FONT ||
    (process.platform === 'win32'
      ? 'C:/Windows/Fonts/cour.ttf'
      : '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf');
  const fontPath = await fs.access(candidate).then(
    () => candidate,
    () => null
  );
  const font = fontPath
    ? {
        family: 'sf-font-integration',
        data: 'data:font/ttf;base64,' + (await fs.readFile(fontPath)).toString('base64')
      }
    : null;
  const native = await page.evaluate(font => {
    const D = DecalsModel,
      p = D.project('Native sheet');
    p.items = [
      D.item('rect', { name: 'Sponsor box', w: 20, h: 10 }),
      D.item('group', {
        name: 'Two-part badge',
        w: 30,
        h: 20,
        baseW: 30,
        baseH: 20,
        children: [D.item('ellipse', { x: 0, y: 0, w: 20, h: 20 }), D.item('rect', { x: 15, y: 2, w: 10, h: 16 })]
      }),
      D.item('text', {
        name: 'Curved number',
        text: '31',
        font: font?.family || 'Arial',
        fontSize: 12,
        curve: 40,
        fill: '#111111'
      })
    ];
    if (font) p.fonts = [font];
    return { format: 'slotforge-decals-sheet', version: 2, project: p };
  }, font);
  await upload('native.sfsheet', native);
  await page.waitForSelector('#decal-place');
  assert.equal(await page.locator('[data-decal-choice]').count(), 3);
  await page.screenshot({ path: path.join(out, 'decals-native-chooser.png') });
  if (await page.locator('#decal-batch-placement').isVisible()) await page.locator('#decal-allow-batch').check();
  await page.locator('#decal-place').click();
  assert.equal(await page.evaluate(() => layers().length), 5);
  assert.equal(await page.evaluate(() => store.assets.length), 5);
  assert(await page.evaluate(() => layers().some(l => l.svg!.includes('Two-part') || l.name === 'Two-part badge')));
  if (font)
    assert(
      await page.evaluate(() =>
        layers()
          .find(l => l.name === 'Curved number')!
          .svg!.includes('data:font/ttf;base64')
      )
    );
  assert(
    await page.evaluate(() =>
      layers()
        .find(l => l.name === 'Curved number')!
        .svg!.includes('textPath')
    )
  );
  const pixels = await page.evaluate(async () => {
    const sample = async (l: Livery.Layer) => {
      l.x = l.y = 0;
      l.w = l.h = 100;
      const img = new Image();
      img.src =
        'data:image/svg+xml;base64,' +
        btoa(
          unescape(
            encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
                V.layerMarkup(l, false, { effects: false }) +
                '</svg>'
            )
          )
        );
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 100;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(50, 50, 1, 1).data];
    };
    return {
      black: await sample(
        DecalArtwork.layer(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>',
          'Black'
        )
      ),
      crop: await sample(layers()[1]),
      gradient: await sample(layers()[0])
    };
  });
  assert.deepEqual(pixels.black, [0, 0, 0, 255]);
  assert.deepEqual(pixels.crop, [0, 128, 0, 255]);
  assert(pixels.gradient[0] > 40 && pixels.gradient[2] > 40 && pixels.gradient[3] === 255);
  await page.evaluate(() => openDialog('Another window', '', '<p>Another window.</p>'));
  assert.equal(
    await page.locator('#dialog.decal-import-dialog').count(),
    0,
    'import size does not leak into other dialogs'
  );
  await click('close-dialog');
  const pack = {
    format: 'slotforge-decals',
    version: 1,
    decals: [{ name: 'Pack badge', tags: [], creator: 'Test', scale: 32, art: native.project.items[0] }],
    fonts: []
  };
  await upload('pack.sfdecal', pack);
  await page.waitForSelector('#decal-save');
  await page.locator('#decal-save').click();
  assert.equal(await page.evaluate(() => store.assets.length), 6);
  await click('close-dialog');
  // PDF conversion accepts mixed content as decals but keeps car-template restrictions.
  const mupdf = await import('mupdf'),
    pdf = new mupdf.PDFDocument();
  pdf.insertPage(
    -1,
    pdf.addPage([0, 0, 100, 100], 0, {}, 'q 100 0 0 100 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /RGB /F /AHx ID FF0000> EI Q')
  );
  const buf = pdf.saveToBuffer(''),
    bytes = Uint8Array.from(buf.asUint8Array());
  buf.destroy();
  pdf.destroy();
  await assert.rejects(convertVector({ bytes, format: 'pdf' }), /bitmap/);
  const converted = await convertVector({ bytes, format: 'pdf', purpose: 'decal' });
  assert('svg' in converted, 'the mixed PDF converts to SVG');
  assert(converted.svg.includes('image'));
  assert(await page.evaluate(svg => DecalArtwork.sanitize(svg).mixed, converted.svg));
  const multiPDF = new mupdf.PDFDocument();
  for (const colour of ['1 0 0', '0 0 1'])
    multiPDF.insertPage(-1, multiPDF.addPage([0, 0, 100, 100], 0, {}, colour + ' rg 10 10 50 50 re f'));
  const multiBuffer = multiPDF.saveToBuffer(''),
    multiBytes = Buffer.from(multiBuffer.asUint8Array());
  multiBuffer.destroy();
  multiPDF.destroy();
  await page
    .locator('#image-file')
    .setInputFiles({ name: 'two-pages.pdf', mimeType: 'application/pdf', buffer: multiBytes });
  await page.waitForSelector('#decal-pdf-page');
  await page.locator('#decal-pdf-page').fill('2');
  await page.locator('#decal-read-page').click();
  await page.waitForSelector('#decal-review');
  await page.locator('#decal-review').click();
  assert.match(await page.locator('.decal-import-card strong').innerText(), /Page 2/);
  await click('close-dialog');
  await page.locator('#image-file').setInputFiles(path.join(__dirname, 'fixtures/car.eps'));
  await page.waitForSelector('#decal-review');
  await page.locator('#decal-review').click();
  await page.locator('#decal-save').click();
  await click('close-dialog');
  const snapshot = await page.evaluate(() => M.clone(project!.views));
  await page.evaluate(() => flushSave());
  await page.screenshot({ path: path.join(out, 'decal-import.png') });
  await app.close();
  await launch();
  assert.deepEqual(await page.evaluate(() => project!.views), snapshot);
  const destination = path.join(out, 'vector-decals.sfpaint');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, destination);
  await click('sharing');
  await click('export-project');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Package exported.');
  await click('close-dialog');
  await page.locator('#package-file').setInputFiles(destination);
  await arrived(page);
  assert.equal(await page.evaluate(() => layers().filter(l => l.kind === 'vector').length), 5);
  assert(await page.evaluate(() => layers().some(l => l.crop)));
  await page.evaluate(() => closeDialog());
  const fontsAndExports = await page.evaluate(async () => {
    const l = M.clone(layers().find(l => l.name === 'Curved number')!) as Livery.VectorLayer;
    l.x = l.y = 0;
    l.w = 200;
    l.h = 100;
    const hash = async (item: Livery.Layer) => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140">' + V.layerMarkup(item) + '</svg>',
        c = await rasterSVG(svg, 240, 140);
      return [
        ...new Uint8Array(await crypto.subtle.digest('SHA-256', c.getContext('2d')!.getImageData(0, 0, 240, 140).data))
      ].join(',');
    };
    const embedded = await hash(l),
      fallback = await hash({
        ...l,
        svg: l.svg.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/sf-font-integration/g, 'Arial')
      });
    const a = DecalArtwork.markup(l.svg),
      b = DecalArtwork.markup(l.svg),
      names = (x: string) => [...x.matchAll(/font-family="([^"]+)"/g)].map(m => m[1]);
    return {
      embedded,
      fallback,
      separate: names(a).every(n => !names(b).includes(n)),
      html: await preparePrintableReport(makeReport())
    };
  });
  if (font) {
    assert.notEqual(
      fontsAndExports.embedded,
      fontsAndExports.fallback,
      'embedded font survives restart and isolated raster export'
    );
    assert(fontsAndExports.separate);
  }
  assert(fontsAndExports.html.includes('data:image/png;base64,'));
  await click('pdf');
  await page.waitForFunction(() => document.querySelector('#toast')!.textContent === 'Workshop PDF saved.');
  assert.equal((await fs.readFile(path.join(out, 'decal-workshop.pdf'))).subarray(0, 4).toString(), '%PDF');
  if (process.env.TEST_DISABLE_WEBGL)
    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        return type === 'webgl' ? null : original.call(this, type, ...args);
      } as typeof original;
    });
  await page.evaluate(() => {
    mutate(() => {
      layers()[0].pinchX = 0.35;
    });
  });
  const preview = await page.evaluate(() => PerspectivePreview.stats());
  if (preview.available) await page.waitForSelector('#artboard [data-perspective-preview]');
  else {
    // Headless Linux runners may have no WebGL. Verify the actual SVG fallback,
    // including its rendered artwork, instead of requiring a GPU-only cache node.
    const fallback = await page.evaluate(async () => {
      const l = layers()[0],
        node = document.querySelector(`#artboard [data-layer="${l.id}"]`),
        markup = V.layerMarkup(l, false, { preview: true });
      const c = await rasterSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600">' + markup + '</svg>',
          1000,
          600
        ),
        pixels = c.getContext('2d')!.getImageData(0, 0, 1000, 600).data;
      let coloured = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i + 3] > 100 && (pixels[i] > 40 || pixels[i + 2] > 40)) coloured++;
      return { triangles: node?.querySelectorAll('use').length, coloured, matrix: M.layerMatrix(l).length };
    });
    assert.equal(fallback.matrix, 9);
    assert.equal(fallback.triangles, 18);
    assert(fallback.coloured > 100, 'perspective fallback keeps the cropped gradient artwork visible');
    console.log('PASS: perspective SVG fallback without WebGL');
  }
  // More than one native sheet and slice objects retain separation; review paging never imports hidden selections by accident.
  const many = await page.evaluate(() => {
    const D = DecalsModel,
      p = D.project('Many badges');
    p.items = Array.from({ length: 26 }, (_, i) => D.item('rect', { name: 'Badge ' + i }));
    return {
      format: 'slotforge-decals-sheets',
      version: 1,
      sheets: [
        { project: p },
        {
          project: {
            ...D.project('Slice sheet'),
            items: [
              D.item('slice', {
                name: 'Clipped badge',
                w: 10,
                h: 10,
                baseW: 10,
                baseH: 10,
                children: [D.item('ellipse', { x: -5, y: -5, w: 20, h: 20 })]
              })
            ]
          }
        }
      ]
    };
  });
  await upload('multiple.sfsheet', many);
  await page.waitForSelector('#decal-next');
  assert.equal(await page.locator('[data-decal-choice]').count(), 24);
  await page.locator('#decal-clear-selection').click();
  await page.locator('#decal-next').click();
  assert.equal(await page.locator('[data-decal-choice]').count(), 3);
  await page.locator('[data-decal-choice]').last().check();
  const assetCount = await page.evaluate(() => store.assets.length);
  await page.locator('#decal-save').click();
  assert.equal(await page.evaluate(() => store.assets.length), assetCount + 1);
  assert.equal(await page.evaluate(() => store.assets.at(-1)!.name), 'Clipped badge');
  await click('close-dialog');
  await upload('cancel.svg', svg);
  await page.waitForSelector('#decal-review');
  await click('close-dialog');
  assert.equal(await page.evaluate(() => store.assets.length), assetCount + 1);
  assert.deepEqual(errors, []);
  await app.close();
  app = null!;
  console.log(
    'PASS: vector sanitization, cropped shared sources, native Decals sheets/packs/fonts, EPS and mixed PDF, group percent/width/drag scaling, undo, SQLite restart and package round-trip.'
  );
}
run().catch(async error => {
  console.error(error);
  if (page) await page.screenshot({ path: path.join(out, 'decal-import-failure.png') }).catch(() => {});
  if (app) await app.close().catch(() => {});
  process.exitCode = 1;
});
