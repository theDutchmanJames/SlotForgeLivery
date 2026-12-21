// Livery renderer · Paint check: what would go wrong at the bench, before you print. And decals trimmed to the car.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
type PaintIssue = { text: string; view?: Livery.ViewName; layer?: string };

// Masking tape and a steady hand: thinner than this is hard to mask on a model.
const PAINT_THINNEST_MM = 0.4;
/** The part of an artwork that lands on the bodywork, 0 to 1; null when it has no size. */
async function shareOnBody(shape: Float64Array[], body: Float64Array[]) {
  const all = shape.length ? await Geometry.area(shape) : 0;
  if (all < 1) return null;
  return (await Geometry.area(await Geometry.run('boolean', shape, body, 'intersection'))) / all;
}
/** The box of an artwork as a shape: for decals, whose own outline is a picture. */
const cornerShape = (items: Livery.Layer[]) =>
  items.map(l => {
    const m = M.layerMatrix(l),
      b = M.layerLocalBounds(l);
    return Float64Array.from(
      [
        { x: b.x, y: b.y },
        { x: b.x + b.w, y: b.y },
        { x: b.x + b.w, y: b.y + b.h },
        { x: b.x, y: b.y + b.h }
      ]
        .map(p => M.transformPoint(m, p))
        .flatMap(p => [p.x, p.y])
    );
  });
async function paintCheck(p: Livery.Project): Promise<PaintIssue[]> {
  const issues: PaintIssue[] = [],
    views = (M.VIEWS as Livery.ViewName[]).filter(k => p.template.views[k]);
  for (const k of views) await exactAreas(p, k);
  for (const s of paintingSteps(p, true))
    if (views.every(k => exactShows(p, k, s.colour) === false))
      issues.push({
        text: `${liveryColour(s.colour)?.name || s.ref || s.colour.toUpperCase()} is completely covered by other colours. It needs no paint and no mask.`
      });
  for (const k of views) {
    const { body } = await exactAreas(p, k),
      mm = M.mmPerUnit(p.template.views[k]);
    for (const l of p.views[k] || []) {
      if (l.visible === false || l.groupHidden) continue;
      const decal = ['image', 'vector'].includes(l.kind),
        shape = decal
          ? await Geometry.run('union', [cornerShape([l])], 'nonzero')
          : ((await Geometry.layerShapes(l)).at(-1)?.shape as Float64Array[]) || [];
      // Stripes and shapes run off the car on purpose; a number, a name or a decal seldom does.
      if (decal || l.kind === 'text') {
        const share = await shareOnBody(shape, body);
        if (share !== null && share < 0.97)
          issues.push({
            text:
              share < 0.03
                ? `${l.name} (${M.LABELS[k]}) is not on the bodywork at all.`
                : `${Math.max(1, Math.round((1 - share) * 100))}% of ${l.name} (${M.LABELS[k]}) falls over a window, a wheel or the edge of the car.`,
            view: k,
            layer: l.id
          });
      }
      if (decal || !mm || !shape.length) continue;
      const seen: Float64Array[] = await Geometry.run('boolean', shape, body, 'intersection'),
        size = seen.length ? await Geometry.area(seen) : 0;
      if (size * mm * mm < 0.05) continue;
      const step = PAINT_THINNEST_MM / 2 / mm,
        // The artwork itself is judged: what a window leaves over of it is another matter.
        whole = await Geometry.area(shape),
        firm: Float64Array[] = await Geometry.run('offset', shape, -step, 'round', 2, 16),
        kept = firm.length ? await Geometry.area(await Geometry.run('offset', firm, step, 'round', 2, 16)) : 0;
      if (kept / whole < 0.75)
        issues.push({
          text: `${l.name} (${M.LABELS[k]}) is thinner than ${PAINT_THINNEST_MM} mm in places. That is hard to mask: make it larger, or use a decal.`,
          view: k,
          layer: l.id
        });
    }
  }
  return issues;
}
let paintCheckTimer = 0,
  paintCheckRun = 0,
  paintCheckShown: { project: Livery.Project; issues: PaintIssue[] } | null = null;
function showPaintCheck() {
  const box = document.getElementById('paint-check');
  if (!box) return;
  const done = paintCheckShown && paintCheckShown.project === project ? paintCheckShown.issues : null;
  box.innerHTML = !done
    ? '<p class="note">Checking…</p>'
    : done.length
      ? done
          .slice(0, 12)
          .map(
            (x, i) =>
              `<button type="button" class="ws-issue" data-paint-issue="${i}" ${x.layer ? 'title="Select it"' : 'disabled'}>${icon(x.layer ? 'target' : 'paint')}<span>${e(x.text)}</span></button>`
          )
          .join('') + (done.length > 12 ? `<p class="note">And ${done.length - 12} more.</p>` : '')
      : `<p class="note ws-ok">${icon('check')}Nothing stands out. Ready to print.</p>`;
}
// While the Workshop tab is open: a moment after the last change.
function queuePaintCheck() {
  showPaintCheck();
  clearTimeout(paintCheckTimer);
  paintCheckTimer = setTimeout(async () => {
    const run = ++paintCheckRun,
      p = project;
    if (!p || $('#workshop-panel').hidden) return;
    if (!(await Geometry.status()).available) {
      document.getElementById('paint-check')?.closest('section')?.remove();
      return;
    }
    try {
      const steps = paintingSteps(p).length,
        issues = await paintCheck(M.snapshotCopy(p));
      if (run !== paintCheckRun || p !== project) return;
      paintCheckShown = { project: p, issues };
      // A covered colour leaves the painting order as soon as that is known.
      if (paintingSteps(p).length !== steps) renderWorkshop();
      else showPaintCheck();
    } catch (error) {
      console.warn('The paint check could not finish:', error);
    }
  }, 900);
}
document.addEventListener('click', ev => {
  const b = eventClosest(ev, '[data-paint-issue]'),
    issue = b && paintCheckShown?.issues[Number(b.dataset.paintIssue)];
  if (!issue?.layer || !issue.view || !project) return;
  if (currentView !== issue.view) document.querySelector(`#view-strip [data-view="${issue.view}"]`)?.click();
  if (!layers().some(l => l.id === issue.layer)) return;
  chooseArtwork(issue.layer);
  render();
});

// ------------------------------------------------------------------------ Decals trimmed to the car
type DecalTrim = { shape: Float64Array[]; box: Livery.Box };
/**
 * For each decal that runs past the bodywork: what is left of its box on the body, or null for
 * one that misses the car. Decals that fit are not in the list.
 */
async function decalTrims(units: Livery.Layer[][]): Promise<Map<Livery.Layer[], DecalTrim | null>> {
  const out = new Map<Livery.Layer[], DecalTrim | null>(),
    p = openProject();
  if (!(await Geometry.status()).available) return out;
  const { body } = await exactAreas(p, currentView);
  for (const unit of units) {
    const parts: Float64Array[][] = [];
    // The artwork itself where that is known, so a bent number is not trimmed for its empty corners.
    for (const l of unit)
      if (['image', 'vector'].includes(l.kind)) parts.push(cornerShape([l]));
      else for (const s of await Geometry.layerShapes(l)) parts.push(s.shape);
    const shape: Float64Array[] = await Geometry.run('union', parts, 'nonzero'),
      share = await shareOnBody(shape, body);
    if (share === null || share > 0.985) continue;
    const left: Float64Array[] = await Geometry.run('boolean', shape, body, 'intersection'),
      box = left.length && share > 0.005 ? Geometry.bounds(left) : null;
    out.set(unit, box ? { shape: left, box } : null);
  }
  return out;
}
/** Asks once when decals run past the bodywork. True to trim them, false to send them whole, null to stop. */
function askTrimDecals(count: number): Promise<boolean | null> {
  return new Promise(resolve => {
    openDialog(
      'Trim the decals to the car?',
      `${count} ${count === 1 ? 'decal runs' : 'decals run'} past the bodywork: over a window, a wheel arch or the edge.`,
      '<p>Trimmed decals fit the panel straight from the sheet. Whole decals leave you room to cut by eye. On a curved body, whole is the safer choice.</p>',
      '<button data-trim="stop">Cancel</button><button data-trim="whole">Send them whole</button><button class="primary" data-trim="trim">Trim to the bodywork</button>'
    );
    const dlg = $('#dialog') as HTMLDialogElement,
      done = (answer: boolean | null) => {
        dlg.removeEventListener('close', closed);
        if (dlg.open) closeDialog();
        resolve(answer);
      },
      closed = () => done(null);
    dlg.addEventListener('close', closed);
    for (const b of dlg.querySelectorAll('[data-trim]'))
      (b as HTMLElement).onclick = () =>
        done(b.getAttribute('data-trim') === 'trim' ? true : b.getAttribute('data-trim') === 'whole' ? false : null);
  });
}
