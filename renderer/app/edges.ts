// Livery renderer · Lines that follow the edge of a panel or shape, and growing or shrinking a shape.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
// The outlines come from the native geometry engine (renderer/geometry.ts); what is made is
// ordinary, editable artwork: lines with stripes, and shapes with points.
const GROWABLE = ['rect', 'ellipse', 'polygon'];
/** The selected artwork that has an edge to follow. */
const edgeItems = () => artworkSelection().filter(l => ['rect', 'ellipse', 'polygon', 'text'].includes(l.kind));
/** The size one step stands for: mm with a real size, else drawing units. */
const edgeScale = () => {
  const mm = M.mmPerUnit(activeView());
  return { unit: mm ? 'mm' : 'units', per: mm || 1 };
};
const signedArea = (c: Float64Array) => {
  let sum = 0;
  for (let i = 0; i < c.length; i += 2) {
    const j = (i + 2) % c.length;
    sum += c[i] * c[j + 1] - c[j] * c[i + 1];
  }
  return sum / 2;
};
async function edgeSource(): Promise<{ name: string; shape: Float64Array[] } | null> {
  const items = edgeItems(),
    view = activeView();
  if (!view) return null;
  if (items.length) {
    const shapes = [];
    // The last thing a layer paints is its own shape; its outline and shadow come before it.
    for (const l of items) shapes.push((await Geometry.layerShapes(l)).at(-1)?.shape || []);
    return {
      name: items.length === 1 ? items[0].name : 'the shapes',
      shape: await Geometry.run('union', shapes, 'nonzero')
    };
  }
  const regions = paintRegions();
  return regions.length ? { name: regions.length > 1 ? 'the panels' : paintSelectionName(), shape: await Geometry.panelShape(view, regions) } : null;
}
type EdgeOptions = { side: 'inside' | 'outside'; distance: number; width: number; openings: boolean };
/** The middle of a line along the edge, one contour per edge; sizes in drawing units. */
async function edgeContours(shape: Float64Array[], o: EdgeOptions) {
  const by = o.distance + o.width / 2,
    moved: Float64Array[] = await Geometry.run('offset', shape, o.side === 'inside' ? -by : by, 'round', 2, 96),
    outer = Math.sign(
      signedArea([...moved].sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0] || new Float64Array(0))
    );
  return moved
    .filter(c => {
      const b = Geometry.bounds([c]);
      // A line needs room: specks would only be blobs.
      return b && Math.max(b.w, b.h) > 4 * o.width && (o.openings || Math.sign(signedArea(c)) === outer);
    })
    .sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))
    .slice(0, 60);
}
function edgeLayers(contours: Float64Array[], name: string, width: number, fill: string): Livery.Layer[] {
  const out = [];
  for (const c of contours) {
    const points = Geometry.fitContour(c);
    if (points.length < 2) continue;
    // A closed line ends where it began.
    const { out: _, ...end } = points[0];
    out.push(
      M.lineFromPoints([...points, end], {
        id: M.uid(),
        name: 'Edge of ' + name,
        fill,
        lineStripes: [{ width }],
        lineCap: 'round'
      })
    );
  }
  return out;
}
const edgeSwatches = (value: string) =>
  `<div class="field"><label for="edge-colour">Colour</label><div class="edge-colours"><input id="edge-colour" type="color" value="${value}">${liveryColours()
    .map(
      c =>
        `<button type="button" class="edge-swatch" data-edge-colour="${c.hex}" style="background:${c.hex}" title="${e(c.name)}" aria-label="${e(c.name)}"></button>`
    )
    .join('')}</div></div>`;
const edgePreview = () => {
  const b = M.viewBounds(activeView());
  return `<svg id="edge-preview" class="edge-preview" viewBox="${b.x - 10} ${b.y - 10} ${b.w + 20} ${b.h + 20}" aria-hidden="true">${V.renderView(openProject(), currentView, { id: 'edge-preview' })}<g id="edge-drawn"></g></svg>`;
};
async function edgeReady() {
  const state = await Geometry.status();
  if (!state.available) toast(state.reason);
  return state.available;
}
async function edgeLineDialog() {
  if (!(await edgeReady())) return;
  const source = await edgeSource(),
    { unit, per } = edgeScale();
  if (!source?.shape.length) return toast('Select a panel or a shape first.');
  const mm = unit === 'mm',
    items = edgeItems(),
    layerId = selected,
    open = project,
    key = currentView;
  openDialog(
    'Line along the edge',
    `Follows the edge of ${source.name}. Afterwards it is a line like any other: change its stripes, colour or curve.`,
    `${edgePreview()}<div class="edge-fields"><div class="field"><label for="edge-width">Line width (${unit})</label><input id="edge-width" type="number" min="0.1" step="0.1" value="${mm ? 0.5 : 4}"></div><div class="field"><label for="edge-distance">Distance from the edge (${unit})</label><input id="edge-distance" type="number" min="0" step="0.1" value="${mm ? 0.8 : 6}"></div>${
      items.length
        ? `<div class="field"><label for="edge-side">Side</label><select id="edge-side"><option value="inside">Inside</option><option value="outside">Outside</option></select></div>`
        : ''
    }${edgeSwatches(colour)}</div><label class="check"><input id="edge-openings" type="checkbox"> Also round openings, such as windows</label><p class="note" id="edge-note" role="status"></p>`,
    `<button data-action="close-dialog">Cancel</button><button class="primary" id="edge-apply">${icon('line')}Add the line</button>`
  );
  let contours: Float64Array[] = [],
    run = 0;
  const value = (id: string, least: number) => Math.max(least, Number($(id).value) || 0) / per,
    ink = () => M.colour($('#edge-colour').value || colour, colour),
    draw = async () => {
      const mine = ++run,
        width = value('#edge-width', 0.05),
        made = await edgeContours(source.shape, {
          width,
          distance: value('#edge-distance', 0),
          side: $('#edge-side')?.value === 'outside' ? 'outside' : 'inside',
          openings: !!$('#edge-openings').checked
        });
      if (mine !== run || !document.getElementById('edge-drawn')) return;
      contours = made;
      $('#edge-drawn').innerHTML =
        `<path d="${shapePath(made)}" fill="none" stroke="${ink()}" stroke-width="${width}" stroke-linejoin="round"/>`;
      $('#edge-note').textContent = made.length
        ? ''
        : 'There is no room for this line. Make it thinner or move it closer to the edge.';
      $('#edge-apply').disabled = !made.length;
    },
    redraw = () => draw().catch(reportError);
  for (const id of ['edge-width', 'edge-distance', 'edge-side', 'edge-colour', 'edge-openings']) {
    const el = document.getElementById(id);
    if (el) el.oninput = redraw;
  }
  for (const b of document.querySelectorAll('[data-edge-colour]'))
    b.onclick = () => {
      $('#edge-colour').value = b.dataset.edgeColour as string;
      redraw();
    };
  $('#edge-apply').onclick = async () => {
    await draw();
    const made = edgeLayers(contours, source.name, value('#edge-width', 0.05), ink());
    if (!made.length || project !== open || currentView !== key) return;
    closeDialog();
    mutate(() => {
      const groupId = made.length > 1 ? M.uid() : null,
        list = groupId ? made.map(l => ({ ...l, groupId, groupName: made[0].name, groupHidden: false })) : made,
        above = layers().findIndex(l => l.id === layerId);
      // Right above what it follows; for a panel, below the other artwork's top.
      layers().splice(above < 0 ? layers().length : above + 1, 0, ...list);
      chooseArtwork(groupId ? 'group:' + groupId : made[0].id);
      tool = 'select';
    });
    toast('Line added. Change its stripes and colour on the right.');
  };
  await draw();
}
async function growShapeDialog() {
  if (!(await edgeReady())) return;
  const l = selection(),
    { unit, per } = edgeScale();
  if (!l || !GROWABLE.includes(l.kind)) return toast('Select a rectangle, ellipse or drawn shape first.');
  const own = (await Geometry.layerShapes(l)).at(-1)?.shape || [],
    open = project,
    key = currentView;
  openDialog(
    'Grow or shrink',
    `Moves the whole edge of ${l.name} by the same distance. Below 0 makes it smaller.`,
    `${edgePreview()}<div class="edge-fields"><div class="field"><label for="grow-by">Distance (${unit})</label><input id="grow-by" type="number" step="0.1" value="${unit === 'mm' ? 0.5 : 4}"></div><div class="field"><label for="grow-corners">Corners</label><select id="grow-corners"><option value="miter">Sharp</option><option value="round">Round</option></select></div></div><p class="note" id="edge-note" role="status"></p>`,
    `<button data-action="close-dialog">Cancel</button><button class="primary" id="grow-apply">Change the shape</button>`
  );
  let shape: Float64Array[] = [],
    run = 0;
  const draw = async () => {
      const mine = ++run,
        by = (Number($('#grow-by').value) || 0) / per,
        made: Float64Array[] = by ? await Geometry.run('offset', own, by, $('#grow-corners').value, 4, 96) : own;
      if (mine !== run || !document.getElementById('edge-drawn')) return;
      shape = made;
      $('#edge-drawn').innerHTML =
        `<path d="${shapePath(made)}" fill="none" stroke="#4c9aff" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
      $('#edge-note').textContent = made.length ? '' : 'Nothing is left of the shape. Shrink it less.';
      $('#grow-apply').disabled = !made.length;
    },
    redraw = () => draw().catch(reportError);
  $('#grow-by').oninput = $('#grow-corners').onchange = redraw;
  $('#grow-apply').onclick = async () => {
    await draw();
    // Shrinking a shape with a waist can leave more than one piece; the largest one stays.
    const best = [...shape].sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0],
      points = best && Geometry.fitContour(best, 0.05);
    if (!points || points.length < 3 || project !== open || currentView !== key) return;
    closeDialog();
    mutate(() => {
      const list = layers(),
        i = list.findIndex(x => x.id === l.id);
      if (i < 0) return;
      const {
        kind: _k,
        x: _x,
        y: _y,
        w: _w,
        h: _h,
        points: _o,
        rotation: _r,
        affine: _a,
        projective: _p,
        groupPose: _g,
        ...look
      } = { ...list[i], ...M.fitValues(), ...M.pinchValues() } as Livery.Layer;
      list[i] = { ...M.shapeFromPoints(points, look), id: l.id, name: l.name };
      chooseArtwork(l.id);
    });
  };
  await draw();
}
