// Livery renderer · Combine shapes (join, cut out, overlap), snapping to a panel's real edge, and aligning by what shows.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
// The outlines come from the native geometry engine (renderer/geometry.ts). A combined shape is an
// ordinary drawn shape: a hole is reached by a slit of no width, so every version of Livery shows it.
const COMBINABLE = ['rect', 'ellipse', 'polygon', 'text', 'line'];
/** The selected artwork that can be combined, the lowest first. */
const combineItems = () => {
  const ids = new Set(artworkSelection().map(l => l.id));
  return layers().filter(l => ids.has(l.id) && COMBINABLE.includes(l.kind));
};
/** What a layer covers with its own colours: every stripe of a line, the shape itself of the rest. */
async function ownShape(l: Livery.Layer): Promise<Float64Array[]> {
  const parts = await Geometry.layerShapes(l);
  if (!parts.length) return [];
  return l.kind === 'line'
    ? Geometry.run(
        'union',
        parts.map(p => p.shape),
        'nonzero'
      )
    : (parts.at(-1)?.shape as Float64Array[]);
}
// A contour with points close together, so the nearest two points of two contours are truly near.
function densePoints(c: Float64Array): Livery.Point[] {
  const out: Livery.Point[] = [],
    n = c.length;
  let around = 0;
  for (let i = 0; i < n; i += 2) around += Math.hypot(c[(i + 2) % n] - c[i], c[(i + 3) % n] - c[i + 1]);
  const step = Math.max(0.9, around / 1200);
  for (let i = 0; i < n; i += 2) {
    const x = c[i],
      y = c[i + 1],
      dx = c[(i + 2) % n] - x,
      dy = c[(i + 3) % n] - y,
      parts = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step));
    for (let k = 0; k < parts; k++) out.push({ x: x + (dx * k) / parts, y: y + (dy * k) / parts });
  }
  return out;
}
/** One contour for an outline and its holes: each hole joined by a slit at the nearest place. */
function withHoles(outline: Float64Array, holes: Float64Array[]): Float64Array {
  if (!holes.length) return outline;
  let path = densePoints(outline);
  const left = holes.map(densePoints);
  while (left.length) {
    let best = { d: Infinity, hole: 0, at: 0, from: 0 };
    left.forEach((points, hole) =>
      points.forEach((q, from) => {
        for (let at = 0; at < path.length; at++) {
          const d = (path[at].x - q.x) ** 2 + (path[at].y - q.y) ** 2;
          if (d < best.d) best = { d, hole, at, from };
        }
      })
    );
    const hole = left.splice(best.hole, 1)[0],
      round = [...hole.slice(best.from), ...hole.slice(0, best.from + 1)];
    path = [...path.slice(0, best.at + 1), ...round, ...path.slice(best.at)];
  }
  return Float64Array.from(path.flatMap(q => [q.x, q.y]));
}
/** A shape as drawn shapes with the look of another layer: one per separate piece. */
async function shapeLayers(shape: Float64Array[], look: Livery.Layer): Promise<Livery.Layer[]> {
  const {
      kind: _k,
      id: _i,
      x: _x,
      y: _y,
      w: _w,
      h: _h,
      points: _o,
      rotation: _r,
      affine: _a,
      projective: _p,
      groupPose: _g,
      text: _t,
      textFrom: _tf,
      font: _f,
      fontData: _fd,
      textFit: _ti,
      textBend: _tb,
      lineStripes: _ls,
      lineGap: _lg,
      lineCap: _lc,
      pairLink: _pl,
      pairMode: _pm,
      ...style
    } = { ...look, ...M.fitValues(), ...M.pinchValues() } as Livery.Layer & Record<string, unknown>,
    out: Livery.Layer[] = [];
  for (const piece of (await Geometry.run('pieces', shape)) as unknown as Float64Array[][]) {
    if ((await Geometry.area(piece)) < 0.5) continue;
    const sorted = [...piece].sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a))),
      ring = withHoles(sorted[0], sorted.slice(1));
    // Rougher only when it has to be: a drawn shape holds 2,000 points.
    let points: Livery.ShapePoint[] = [];
    for (const error of [0.06, 0.15, 0.4, 1]) {
      points = Geometry.fitContour(ring, error);
      if (points.length <= 2000) break;
    }
    if (points.length < 3 || points.length > 2000) throw new Error('This shape is too detailed to combine.');
    out.push({ ...M.shapeFromPoints(points, style as Partial<Livery.Layer>), id: M.uid(), name: look.name });
  }
  return out;
}
type CombineWay = 'join' | 'cut' | 'overlap' | 'shape';
async function combineShapes(way: CombineWay) {
  const state = await Geometry.status();
  if (!state.available) return toast(state.reason);
  const items = combineItems(),
    open = project,
    key = currentView,
    before = layers();
  if (items.length < (way === 'shape' ? 1 : 2)) return toast('Select at least two shapes, lines or texts.');
  if (items.some(l => l.locked)) return toast('Unlock the selected layers first.');
  const shapes = [];
  for (const l of items) shapes.push(await ownShape(l));
  let shape: Float64Array[] = shapes[0];
  if (way === 'join') shape = await Geometry.run('union', shapes, 'nonzero');
  else if (way === 'cut')
    shape = await Geometry.run(
      'boolean',
      shapes[0],
      await Geometry.run('union', shapes.slice(1), 'nonzero'),
      'difference'
    );
  else if (way === 'overlap')
    for (const s of shapes.slice(1)) if (shape.length) shape = await Geometry.run('boolean', shape, s, 'intersection');
  const base = items[0],
    made = shape.length ? await shapeLayers(shape, base) : [];
  if (!made.length)
    return toast(way === 'overlap' ? 'These shapes do not overlap.' : 'Nothing would be left of the lowest shape.');
  if (project !== open || currentView !== key || layers() !== before) return;
  mutate(() => {
    const ids = new Set(items.map(l => l.id)),
      list = layers(),
      // A joined shape takes the place of the top one; a cut one stays where the lowest was.
      at = way === 'join' ? list.findLastIndex(l => ids.has(l.id)) : list.findIndex(l => ids.has(l.id)),
      group = base.groupId
        ? { groupId: base.groupId, groupName: base.groupName, groupHidden: base.groupHidden }
        : made.length > 1
          ? { groupId: M.uid(), groupName: base.name, groupHidden: false }
          : {},
      rest = list.filter((l, i) => !ids.has(l.id) && i < at),
      after = list.filter((l, i) => !ids.has(l.id) && i > at);
    openProject().views[currentView] = [...rest, ...made.map(l => ({ ...l, ...group })), ...after];
    chooseArtwork(made.length > 1 && !base.groupId ? 'group:' + (group as { groupId: string }).groupId : made[0].id);
    tool = 'select';
  });
}
const combineFields = () =>
  combineItems().length > 1
    ? `<details class="inspector-folder" open><summary>Combine</summary><div class="combine-row"><button data-action="shapes-join">Join</button><button data-action="shapes-cut" title="Takes the upper shapes out of the lowest one">Cut out</button><button data-action="shapes-overlap">Keep the overlap</button></div><p class="note">The result keeps the look of the lowest shape. Cut out takes the shapes above it away, so what is under them shows.</p></details>`
    : '';

// ------------------------------------------------------------------------ Snap to the real edge
let edgeSnap: { key: string; lines: Float64Array[] } | null = null,
  edgeSnapBusy = '',
  edgeSnapFor: { view: Livery.CarView; regions: number } | null = null;
/** The outlines of this view's panels, once they are worked out; asked for while Snap is on. */
function panelEdges(): Float64Array[] {
  const v = activeView();
  if (!v || !$('#snap').checked) return [];
  // The key is only made again when the view or its panels change.
  if (edgeSnapFor?.view !== v || edgeSnapFor.regions !== v.regions.length) {
    edgeSnapFor = { view: v, regions: v.regions.length };
    const key = exactBodyKey(v);
    if (edgeSnap?.key !== key && edgeSnapBusy !== key) {
      edgeSnapBusy = key;
      (async () => {
        if (!(await Geometry.status()).available) return;
        const lines: Float64Array[] = [],
          copy = M.clone(v);
        for (const r of copy.regions)
          if (r.role === 'body' && r.paintVisible !== false) lines.push(...(await Geometry.panelShape(copy, [r])));
        if (edgeSnapBusy === key) edgeSnap = { key, lines };
      })().catch(error => console.warn('The panel edges could not be worked out:', error));
    }
    if (edgeSnap && edgeSnap.key !== key) edgeSnap = null;
  }
  return edgeSnap?.lines || [];
}
/** The nearest place on a panel's edge within reach (drawing units), or null. */
function nearestEdge(p: Livery.Point, reach: number): (Livery.Point & { d: number }) | null {
  let best: (Livery.Point & { d: number }) | null = null;
  for (const c of panelEdges())
    for (let i = 0; i < c.length; i += 2) {
      const j = (i + 2) % c.length,
        ax = c[i],
        ay = c[i + 1],
        dx = c[j] - ax,
        dy = c[j + 1] - ay,
        t = Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy || 1))),
        x = ax + dx * t,
        y = ay + dy * t,
        d = Math.hypot(p.x - x, p.y - y);
      if (d <= (best?.d ?? reach)) best = { x, y, d };
    }
  return best;
}
/** Where a point is drawn or dragged to: a panel's edge when it is near, else the grid as before. */
function drawnPoint(ev: MouseEvent): Livery.Point {
  if (!$('#snap').checked) return canvasPoint(ev);
  const near = nearestEdge(canvasPoint(ev, false), screenUnits(8));
  snapLines = near ? { x: null, y: null, at: { x: near.x, y: near.y } } : null;
  return near ? { x: near.x, y: near.y } : canvasPoint(ev);
}
/** The small move that puts a corner or the middle of a side of moved artwork on a panel's edge. */
function edgeMove(items: Livery.Layer[], dx: number, dy: number) {
  let best: { dx: number; dy: number; at: Livery.Point; d: number } | null = null;
  const reach = screenUnits(7);
  if (items.length > 20) return null;
  for (const l of items) {
    const c = M.layerCorners(l);
    for (const p of [
      ...c,
      ...c.map((a, i) => ({ x: (a.x + c[(i + 1) % 4].x) / 2, y: (a.y + c[(i + 1) % 4].y) / 2 }))
    ]) {
      const near = nearestEdge({ x: p.x + dx, y: p.y + dy }, best?.d ?? reach);
      if (near && (!best || near.d < best.d))
        best = { dx: near.x - p.x, dy: near.y - p.y, at: { x: near.x, y: near.y }, d: near.d };
    }
  }
  return best;
}

// ------------------------------------------------------------------------ Align by what shows
// A box drawn round letters, or round something turned or warped, is larger than what you see.
const showsLessThanItsBox = (l: Livery.Layer) => {
  const m = M.layerMatrix(l),
    turned = m.length === 9 || Math.abs(m[1]) > 1e-9 || Math.abs(m[2]) > 1e-9;
  return l.kind === 'text' || (turned && ['ellipse', 'polygon', 'line'].includes(l.kind));
};
/** The box of what each unit shows; pictures count with their whole box. */
async function shownBoxes(units: Livery.Layer[][]): Promise<Livery.Box[]> {
  const out: Livery.Box[] = [];
  for (const unit of units) {
    const boxes: Livery.Box[] = [];
    for (const l of unit)
      boxes.push((showsLessThanItsBox(l) && Geometry.bounds(await ownShape(l))) || M.artworkBounds([l]));
    out.push(
      M.boundsOfPoints(
        boxes.flatMap(b => [
          { x: b.x, y: b.y },
          { x: b.x + b.w, y: b.y + b.h }
        ])
      )
    );
  }
  return out;
}
