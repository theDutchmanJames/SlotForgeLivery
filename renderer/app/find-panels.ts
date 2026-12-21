// Livery renderer · Find panels: exact ones from a drawing's lines, and suggestions from a photo.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
// Both add panels to the guided setup (setup.ts), where you click the ones that get paint.
const LINE_GAPS: [number, string][] = [
    [0, 'None'],
    [3, 'Small'],
    [8, 'Medium'],
    [16, 'Large']
  ],
  PHOTO_DETAIL: [string, string][] = [
    ['few', 'Fewer'],
    ['some', 'Normal'],
    ['many', 'More']
  ];

/** Adds found panels to the setup, without the ones it already offers. Panels with paint stay. */
async function offerPanels(shapes: Float64Array[][], name: string) {
  const s = activeSetup(),
    kept = s.entries.filter(a => a.region.contourIndex !== -2 || a.paint || a.existing),
    known = [];
  for (const a of kept) known.push({ box: a.region.bounds, region: a.region });
  const added: SetupEntry[] = [];
  let index = Math.max(0, ...kept.map(a => a.index));
  for (const shape of shapes) {
    const box = Geometry.bounds(shape);
    if (!box) continue;
    // The same panel twice: nearly the same box, then nearly the same area.
    let twice = false;
    for (const k of known) {
      const w = Math.min(box.x + box.w, k.box.x + k.box.w) - Math.max(box.x, k.box.x),
        h = Math.min(box.y + box.h, k.box.y + k.box.h) - Math.max(box.y, k.box.y);
      if (w <= 0 || h <= 0 || (w * h) / (box.w * box.h + k.box.w * k.box.h - w * h) < 0.8) continue;
      const other = await Geometry.markupShape(k.region.markup),
        shared = await Geometry.area(await Geometry.run('boolean', shape, other, 'intersection')),
        most = Math.max(await Geometry.area(shape), await Geometry.area(other));
      if (shared / most > 0.85) {
        twice = true;
        break;
      }
    }
    if (twice) continue;
    const region = Geometry.regionOf(shape, `${name} ${++index}`);
    if (!region.markup.includes('M ')) continue;
    added.push({ region, index, existing: undefined, paint: false, label: '' });
  }
  if (setup !== s) return 0;
  s.entries = [...kept, ...added];
  renderSetup();
  return added.length;
}
let findingPanels = false;
async function findPanels(make: () => Promise<Float64Array[][]>, name: string) {
  if (findingPanels) return 0;
  const state = await Geometry.status();
  if (!state.available) {
    toast(state.reason);
    return 0;
  }
  const s = activeSetup();
  findingPanels = true;
  renderSetup();
  try {
    const shapes = await make();
    if (setup !== s) return 0;
    const n = await offerPanels(shapes, name);
    toast(
      n
        ? `${n} ${n === 1 ? 'panel' : 'panels'} found. Click the ones that get paint.`
        : 'No other panels found. Try another setting, or trace by hand.'
    );
    return n;
  } finally {
    findingPanels = false;
    if (setup === s) renderSetup();
  }
}
const findLinePanels = (gap: number) => {
  const { view, result } = activeSetup();
  return findPanels(() => Geometry.linePanels(view.vectorSource as Livery.CarView, result.backgrounds, gap), 'Panel');
};

// ------------------------------------------------------------------------ A photo
/**
 * The areas of one colour in a photo, as shapes on the artboard. Neighbouring pixels join while the
 * step between two areas is smaller than what is normal inside them (Felzenszwalb and
 * Huttenlocher, 2004), so a panel with a soft shadow stays whole and stops at a panel line.
 */
async function photoAreas(photo: Livery.ReferencePhoto, detail: string): Promise<Float64Array[][]> {
  const image = new Image();
  image.src = photo.src;
  await image.decode();
  const zoom = Math.min(1, 900 / Math.max(image.naturalWidth, image.naturalHeight)),
    w = Math.max(8, Math.round(image.naturalWidth * zoom)),
    h = Math.max(8, Math.round(image.naturalHeight * zoom)),
    canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  // Light smoothing takes the grain out and leaves the panel lines.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.filter = 'blur(0.8px)';
  ctx.drawImage(image, 0, 0, w, h);
  const n = w * h;
  let px = Float32Array.from(ctx.getImageData(0, 0, w, h).data);
  // Grain goes, edges stay: each pixel becomes the average of the near ones that look like it.
  for (let pass = 0; pass < 3; pass++) {
    const next = new Float32Array(px.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x),
          r = px[i],
          g = px[i + 1],
          b = px[i + 2];
        let sr = 0,
          sg = 0,
          sb = 0,
          c = 0;
        for (let v = Math.max(0, y - 2); v <= Math.min(h - 1, y + 2); v++)
          for (let u = Math.max(0, x - 2); u <= Math.min(w - 1, x + 2); u++) {
            const j = 4 * (v * w + u);
            if (Math.abs(px[j] - r) + Math.abs(px[j + 1] - g) + Math.abs(px[j + 2] - b) > 48) continue;
            sr += px[j];
            sg += px[j + 1];
            sb += px[j + 2];
            c++;
          }
        next[i] = sr / c;
        next[i + 1] = sg / c;
        next[i + 2] = sb / c;
      }
    px = next;
  }
  const step = (a: number, b: number) =>
      Math.hypot(px[4 * a] - px[4 * b], px[4 * a + 1] - px[4 * b + 1], px[4 * a + 2] - px[4 * b + 2]),
    // Every pixel with its right, lower and diagonal neighbours, the smallest steps first.
    from = new Int32Array(4 * n),
    to = new Int32Array(4 * n),
    size = new Float32Array(4 * n);
  let edges = 0;
  const link = (a: number, b: number) => {
    from[edges] = a;
    to[edges] = b;
    size[edges++] = step(a, b);
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x + 1 < w) link(i, i + 1);
      if (y + 1 < h) link(i, i + w);
      if (x + 1 < w && y + 1 < h) link(i, i + w + 1);
      if (x > 0 && y + 1 < h) link(i, i + w - 1);
    }
  // Steps are 0 to 442: counted into quarter steps instead of sorted.
  const bins = new Int32Array(1770),
    order = new Int32Array(edges);
  for (let i = 0; i < edges; i++) bins[Math.min(1768, Math.floor(size[i] * 4)) + 1]++;
  for (let i = 1; i < bins.length; i++) bins[i] += bins[i - 1];
  for (let i = 0; i < edges; i++) order[bins[Math.min(1768, Math.floor(size[i] * 4))]++] = i;
  // How far an area may vary inside, its smallest share of the picture, and the least step
  // (0 to 442) along a border that still counts as an edge.
  const [allow, least, edge] = (
      { few: [900, 0.0025, 12], some: [420, 0.0012, 7], many: [160, 0.0005, 3.5] } as Record<string, number[]>
    )[detail] || [420, 0.0012, 7],
    parent = new Int32Array(n).map((_, i) => i),
    count = new Int32Array(n).fill(1),
    within = new Float32Array(n).fill(allow),
    root = (i: number) => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    },
    join = (a: number, b: number) => {
      if (count[a] < count[b]) [a, b] = [b, a];
      parent[b] = a;
      count[a] += count[b];
      return a;
    };
  for (const i of order) {
    const a = root(from[i]),
      b = root(to[i]);
    if (a !== b && size[i] <= within[a] && size[i] <= within[b]) {
      const c = join(a, b);
      within[c] = size[i] + allow / count[c];
    }
  }
  for (const i of order) {
    const a = root(from[i]),
      b = root(to[i]);
    if (a !== b && (count[a] < least * n || count[b] < least * n)) join(a, b);
  }
  // Two areas without a real edge between them are one, such as the light and the dark half of
  // a shaded panel: the average step along their border tells.
  for (let round = 0; round < 6; round++) {
    const borders = new Map<number, { a: number; b: number; sum: number; count: number }>();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        for (const j of [x + 1 < w ? i + 1 : -1, y + 1 < h ? i + w : -1]) {
          if (j < 0) continue;
          const a = root(i),
            b = root(j);
          if (a === b) continue;
          const key = Math.min(a, b) * n + Math.max(a, b),
            line = borders.get(key) || { a, b, sum: 0, count: 0 };
          line.sum += step(i, j);
          line.count++;
          borders.set(key, line);
        }
      }
    let joined = 0;
    for (const line of [...borders.values()].sort((p, q) => p.sum / p.count - q.sum / q.count)) {
      if (line.sum / line.count >= edge) break;
      const a = root(line.a),
        b = root(line.b);
      if (a === b) continue;
      join(a, b);
      joined++;
    }
    if (!joined) break;
  }
  // Each area with its box and how many sides of the picture it touches.
  const areas = new Map<number, { x0: number; y0: number; x1: number; y1: number }>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const r = root(y * w + x),
        a = areas.get(r);
      if (!a) areas.set(r, { x0: x, y0: y, x1: x, y1: y });
      else {
        a.x0 = Math.min(a.x0, x);
        a.x1 = Math.max(a.x1, x);
        a.y1 = y;
      }
    }
  const sx = photo.w / w,
    sy = photo.h / h,
    out: Float64Array[][] = [];
  for (const [r, a] of [...areas].sort((p, q) => count[q[0]] - count[p[0]]).slice(0, 1500)) {
    const sides = Number(!a.x0) + Number(!a.y0) + Number(a.x1 === w - 1) + Number(a.y1 === h - 1);
    // What reaches two sides of the picture is the background.
    if (sides > 1) continue;
    const pad = 2,
      aw = a.x1 - a.x0 + 1 + 2 * pad,
      ah = a.y1 - a.y0 + 1 + 2 * pad,
      mask = new Uint8Array(aw * ah),
      soft = new Uint8ClampedArray(aw * ah);
    for (let y = a.y0; y <= a.y1; y++)
      for (let x = a.x0; x <= a.x1; x++) if (root(y * w + x) === r) mask[(y - a.y0 + pad) * aw + x - a.x0 + pad] = 1;
    // The average of 3 by 3 pixels: the outline runs smoothly between the pixels.
    for (let y = 1; y < ah - 1; y++)
      for (let x = 1; x < aw - 1; x++) {
        let sum = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += mask[(y + j) * aw + x + i];
        soft[y * aw + x] = (sum * 255) / 9;
      }
    const contours = Geometry.trace(soft, aw, ah).map(c => {
        const p = new Float64Array(c.length);
        for (let i = 0; i < c.length; i += 2) {
          p[i] = photo.x + (c[i] + a.x0 - pad) * sx;
          p[i + 1] = photo.y + (c[i + 1] + a.y0 - pad) * sy;
        }
        return p;
      }),
      // A touch larger, so two panels side by side leave no gap.
      shape: Float64Array[] = await Geometry.run(
        'offset',
        await Geometry.run('simplify', await Geometry.run('union', [contours], 'evenodd'), 0.5 * sx),
        0.4 * sx,
        'round',
        2,
        16
      );
    if (shape.length) out.push(shape);
  }
  return out;
}
const findPhotoPanels = (detail: string) => {
  const photo = activeSetup().view.photo as Livery.ReferencePhoto;
  return findPanels(() => photoAreas(photo, detail), 'Panel');
};

/** The part of the setup's side column that finds panels. */
function findPanelsHTML(): string {
  const { view } = activeSetup(),
    busy = findingPanels ? 'disabled' : '',
    chips = (attr: string, list: [number | string, string][]) =>
      list.map(([v, label]) => `<button class="setup-chip" ${attr}="${v}" ${busy}>${label}</button>`).join('');
  return view.vectorSource
    ? `<section class="setup-sec"><h4>Is a panel missing?</h4><p class="note">Livery can work the panels out from the lines of the drawing, also where a line has a gap. Choose how large a gap to close.</p><div class="setup-chips" role="group" aria-label="Find panels, closing gaps">${chips('data-find-lines', LINE_GAPS)}</div>${findingPanels ? '<p class="note" role="status">Working out the panels…</p>' : ''}`
    : `<section class="setup-sec"><h4>Panels in the photo</h4><p class="note">Areas of one colour, as a start. Reflections can split a panel: click every piece of it, and give them the same part name.</p><div class="setup-chips" role="group" aria-label="Find panels, how many">${chips('data-find-photo', PHOTO_DETAIL)}</div>${findingPanels ? '<p class="note" role="status">Looking for panels…</p>' : ''}`;
}
document.addEventListener('click', ev => {
  if (!setup) return;
  const b = eventClosest(ev, '[data-find-lines], [data-find-photo]');
  if (!b) return;
  (b.dataset.findLines !== undefined
    ? findLinePanels(Number(b.dataset.findLines))
    : findPhotoPanels(b.dataset.findPhoto as string)
  ).catch(reportError);
});
