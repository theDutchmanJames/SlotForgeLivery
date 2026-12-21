// Livery renderer · Exact areas, worked out once per view and shared: paint per colour, mask pages, cut files.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
type ExactAreas = Awaited<ReturnType<typeof Geometry.colourAreas>>;
type ExactEntry<T> = { promise: Promise<T>; value?: T };

// Everything a view's areas depend on, as a short key. Long texts (drawings, fonts) are hashed.
const exactHash = (s: string) => {
  let a = 0x811c9dc5,
    b = 0x1b873593;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
  }
  return s.length + ':' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
};
// The drawings of a car are large and seldom change: each markup text is hashed once.
const exactMarkups = new Map<string, string>();
function exactMarkup(markup: string) {
  let h = exactMarkups.get(markup);
  if (!h) {
    exactMarkups.set(markup, (h = exactHash(markup)));
    if (exactMarkups.size > 6000) exactMarkups.delete(exactMarkups.keys().next().value as string);
  }
  return h;
}
const exactRegions = (list: Livery.Region[] | undefined) =>
  (list || []).map(r => [
    r.role,
    r.colour,
    r.paintVisible,
    r.sourceRegionId,
    r.contourIndex,
    r.id,
    r.bounds,
    exactMarkup(r.markup)
  ]);
/** The key of a view's bodywork alone, whatever is painted on it. */
const exactBodyKey = (v: Livery.CarView) =>
  exactHash(
    JSON.stringify([exactRegions(v.regions).map(r => [r[0], ...r.slice(2)]), exactRegions(v.vectorSource?.regions)])
  );
function exactKey(p: Livery.Project, k: Livery.ViewName): string {
  const v = p.template.views[k],
    // Decals are not painted, so their pictures do not count.
    painted = (p.views[k] || []).filter(l => !['image', 'vector'].includes(l.kind));
  return (
    k + exactHash(JSON.stringify([p.base, exactRegions(v?.regions), exactRegions(v?.vectorSource?.regions), painted]))
  );
}
const exactAreaCache = new Map<string, ExactEntry<ExactAreas>>(),
  exactMaskCache = new Map<string, ExactEntry<Float64Array[]>>();
function exactCached<T>(cache: Map<string, ExactEntry<T>>, key: string, most: number, make: () => Promise<T>) {
  let entry = cache.get(key);
  if (!entry) {
    const made: ExactEntry<T> = { promise: make() };
    made.promise.then(
      value => (made.value = value),
      () => cache.delete(key)
    );
    entry = made;
    cache.set(key, entry);
    while (cache.size > most) cache.delete(cache.keys().next().value as string);
  }
  return entry;
}
/** The bodywork and each colour's exact area in a view. The project is copied: it may change meanwhile. */
const exactAreas = (p: Livery.Project, k: Livery.ViewName, key = exactKey(p, k)) =>
  exactCached(exactAreaCache, key, 60, () => Geometry.colourAreas(M.snapshotCopy(p), k)).promise;

const shapeSize = (shape: Float64Array[]) =>
  Math.abs(
    shape.reduce((sum, c) => {
      for (let i = 0; i < c.length; i += 2) {
        const j = (i + 2) % c.length;
        sum += (c[i] * c[j + 1] - c[j] * c[i + 1]) / 2;
      }
      return sum;
    }, 0)
  );
/** Whether a colour shows anywhere in a view; null while that is not worked out yet. */
function exactShows(p: Livery.Project, k: Livery.ViewName, colour: string, key = exactKey(p, k)): boolean | null {
  const areas = exactAreaCache.get(key)?.value;
  // Two square units is about a twentieth of a square millimetre on a 1:32 car.
  return areas ? shapeSize(areas.colours.get(colour) || []) > 2 : null;
}

// ------------------------------------------------------------------------ Masks
/** The colours sprayed after this one: what they cover may stay open, because it is painted over. */
function laterColours(p: Livery.Project, colour: string): string[] {
  const order = [...new Set(paintingSteps(p).map(s => s.colour))];
  return order.slice(order.indexOf(colour) + 1);
}
const exactMaskKey = (key: string, colour: string, overlap: number, scale: number, open: string[]) =>
  [key, colour, overlap, scale.toFixed(6), open].join('|');
/**
 * What is open in one colour's mask, with its overlap (mm); scale is mm per drawing unit.
 * open: other colours that may stay open as well.
 */
const exactMask = (
  p: Livery.Project,
  k: Livery.ViewName,
  colour: string,
  overlap: number,
  scale: number,
  open: string[] = []
) => {
  const key = exactKey(p, k);
  return exactCached(exactMaskCache, exactMaskKey(key, colour, overlap, scale, open), 400, async () => {
    const { colours } = await exactAreas(p, k, key),
      own = colours.get(colour) || [],
      also = own.length ? open.map(c => colours.get(c) || []).filter(s => s.length) : [],
      // Hairlines between two colours that are both open are no edge to mask: closed by 0.1 mm.
      shape = also.length
        ? await Geometry.run(
            'offset',
            await Geometry.run(
              'offset',
              await Geometry.run('union', [own, ...also], 'nonzero'),
              0.05 / scale,
              'miter',
              2
            ),
            -0.05 / scale,
            'miter',
            2
          )
        : own;
    return overlap && shape.length ? Geometry.run('offset', shape, overlap / scale, 'round', 2, 64) : shape;
  }).promise;
};
/** The same, when it is already worked out. */
const exactMaskReady = (key: string, colour: string, overlap: number, scale: number, open: string[] = []) =>
  exactMaskCache.get(exactMaskKey(key, colour, overlap, scale, open))?.value;
const shapePath = (shape: Float64Array[]) =>
  shape.map(c => 'M' + Array.from(c, n => Math.round(n * 1000) / 1000).join(' ') + 'Z').join('');

// ------------------------------------------------------------------------ Paint per colour
// A rough guide for an airbrush: a millilitre covers about 100 square cm in one thin coat, and
// about half of it misses the car. Three coats.
const PAINT_COATS = 3,
  PAINT_CM2_PER_ML = 50;
/** Square cm per colour, over the views with a real size. The angled view shows the same panels again. */
async function paintAmounts(p: Livery.Project) {
  const views = (M.VIEWS as Livery.ViewName[]).filter(k => k !== 'angled' && M.mmPerUnit(p.template.views[k])),
    out = new Map<string, number>();
  for (const k of views) {
    const mm = M.mmPerUnit(p.template.views[k]) as number;
    for (const [colour, shape] of (await exactAreas(p, k)).colours)
      out.set(colour, (out.get(colour) || 0) + ((await Geometry.area(shape)) * mm * mm) / 100);
  }
  return { views, cm2: out };
}
const paintAmountText = (cm2: number) => {
  const ml = (cm2 * PAINT_COATS) / PAINT_CM2_PER_ML;
  return `${cm2 < 10 ? cm2.toFixed(1) : Math.round(cm2)} cm² · ${ml < 1 ? 'less than 1' : 'about ' + Math.ceil(ml)} ml`;
};
let paintAmountTimer = 0,
  paintAmountRun = 0,
  paintAmountShown: Awaited<ReturnType<typeof paintAmounts>> | null = null;
function showPaintAmounts() {
  const box = $('#workshop-panel');
  for (const el of box.querySelectorAll('[data-paint-area]')) {
    const cm2 = paintAmountShown?.cm2.get(el.dataset.paintArea as string) || 0;
    el.textContent = cm2 >= 0.05 ? paintAmountText(cm2) : '';
  }
  const note = box.querySelector('#paint-area-note');
  if (note && paintAmountShown)
    note.textContent = paintAmountShown.views.length
      ? `Areas of the ${paintAmountShown.views.map(k => M.LABELS[k].toLowerCase()).join(', ')} ${paintAmountShown.views.length === 1 ? 'view' : 'views'}. Paint is a rough guess: ${PAINT_COATS} thin airbrush coats.`
      : 'Set the real size of a view to see how much paint each colour needs.';
}
// While the Workshop tab is open: worked out a moment after the last change.
function queuePaintAmounts() {
  showPaintAmounts();
  clearTimeout(paintAmountTimer);
  paintAmountTimer = setTimeout(async () => {
    const run = ++paintAmountRun,
      p = project;
    if (!p || $('#workshop-panel').hidden || !(await Geometry.status()).available) return;
    try {
      const amounts = await paintAmounts(p);
      if (run !== paintAmountRun || p !== project) return;
      paintAmountShown = amounts;
      showPaintAmounts();
    } catch (error) {
      console.warn('Paint per colour could not be worked out:', error);
    }
  }, 600);
}
