// Livery renderer · Template preparation: repair, bounds, panel choice and region generation.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
function renderPanelStart() {
  $('#inspector').innerHTML =
    `<div class="heading"><span class="section-icon">${icon('paint')}</span><div><strong>Choose your panels</strong><small>${M.LABELS[currentView]} view · Vector artwork</small></div></div><p class="note">Choose the panels you will paint, group them into parts and set the real size, one step at a time.</p><button class="wide primary" data-action="setup-car">${icon('paint')}Choose panels and parts</button><button class="wide quiet" style="margin-top:8px" data-action="repair-template">Detailed panel editor</button><div class="separator"></div><h3>Other preparation tools</h3><button class="wide" data-action="generate-regions">Generate all vector regions</button><p class="note" style="margin-top:8px">Optional: make every object available for Body, Protect, Detail or Hide assignments.</p><select id="trace-role" aria-label="New traced region type"><option value="body">Paintable body</option><option value="protected">Protected area</option><option value="detail">Detail outline</option></select><button class="wide quiet" style="margin-top:8px" data-action="trace">${icon('pen')}Trace with points</button>${drawPoints.length ? `<div class="row" style="margin-top:8px"><button data-action="finish-draw">Finish region</button><button data-action="cancel-draw">Cancel</button></div>` : ''}<p class="note" style="margin-top:8px">For open or incomplete outlines, trace a panel manually. Enter finishes the shape.</p><div class="separator"></div><button class="wide quiet" data-action="replace-view">Replace this view…</button>`;
}
function repairTemplate() {
  if (drawPoints.length) return toast('Finish or cancel your outline first.');
  // only offered in the preparation panel of the open view
  const view = /** @type {Livery.CarView} */ (activeView());
  if (view.vectorSource) return choosePaintablePanels();
  if (view.regions.some(r => r.recovered))
    return toast('Areas have already been recovered. Select a region and change its Body / Protect role.');
  const result = TemplateRepair.inspect(view),
    chosen = new Set();
  let restoring = false;
  if (!result.candidates.length)
    return openDialog(
      'No enclosed panels found',
      'This drawing does not contain recoverable compound outlines.',
      `<p>Use <b>Trace with points</b> to create the body outline, or import an expanded vector illustration. Recovery works with enclosed holes in filled outlines, such as your EPS line drawings.</p>`,
      '',
      'alert'
    );
  openDialog(
    'Recover paintable areas',
    'Click the body panels you want to paint. Click again to deselect.',
    `<p class="note">Coral areas will become paintable. Leave windows, tyres and lights unselected to protect them. The surrounding background will be hidden; the original curves and linework are kept.</p>${result.simplification ? `<div class="note panel-simplification"><span id="repair-simplification-message" role="status">${e(TemplateRepair.summary(result))}</span><button id="repair-add-filtered" class="primary" aria-pressed="false">Add filtered areas</button></div>` : ''}<svg id="repair-preview" viewBox="0 0 1000 600" aria-label="Select paintable car panels"></svg><div id="repair-choices" class="repair-choices"></div><p id="repair-count" class="note"></p>`,
    `<button data-action="close-dialog">Cancel</button><button class="primary" id="apply-repair" disabled>Use selected areas</button>`
  );
  const refresh = () => {
    if ($('#repair-add-filtered')) {
      const b = $('#repair-add-filtered');
      b.textContent = restoring ? 'Done adding areas' : 'Add filtered areas';
      b.setAttribute('aria-pressed', String(restoring));
      b.disabled = !result.excluded.length && !restoring;
      $('#repair-simplification-message').textContent = restoring
        ? 'Hover over a filtered area, then click to restore it as paintable.'
        : TemplateRepair.summary(result);
    }
    const preview = M.snapshotCopy(openProject());
    preview.template.views[currentView] = TemplateRepair.apply(view, result, chosen);
    preview.base = '#ed7877';
    preview.views[currentView] = [];
    $('#repair-preview').innerHTML =
      V.renderView(preview, currentView, { id: 'repair-preview' }) +
      result.candidates
        .map(
          r =>
            `<g data-repair-area="${r.id}" style="opacity:0;cursor:pointer;pointer-events:fill">${V.geometryMarkup(r)}</g>`
        )
        .join('') +
      (restoring
        ? result.excluded
            .slice()
            .sort((a, b) => b.bounds.w * b.bounds.h - a.bounds.w * a.bounds.h)
            .map(
              r =>
                `<g data-filtered-area="${r.id}" style="opacity:0;cursor:crosshair;pointer-events:fill">${V.geometryMarkup(r, 'mask')}</g>`
            )
            .join('')
        : '') +
      '<g id="repair-hover" pointer-events="none"></g>';
    $('#repair-choices').innerHTML = result.candidates
      .map(
        (r, i) =>
          `<label><input type="checkbox" data-repair-check="${r.id}" ${chosen.has(r.id) ? 'checked' : ''}>Area ${i + 1}</label>`
      )
      .join('');
    $('#repair-count').textContent =
      `${chosen.size} of ${result.candidates.length} areas selected · You can change Body / Protect assignments afterwards.`;
    $('#apply-repair').disabled = !chosen.size;
    $('#apply-repair').textContent = chosen.size
      ? `Use ${chosen.size} selected ${chosen.size === 1 ? 'area' : 'areas'}`
      : 'Use selected areas';
  };
  // outlines the area with this id; none clears the outline
  /** @type {(id: string | null | undefined) => void} */
  const highlight = id => {
    const r = [...result.candidates, ...result.excluded].find(c => c.id === id),
      target = $('#repair-hover');
    if (!target) return;
    target.innerHTML = r ? V.geometryMarkup(r, 'outline') : '';
    for (const shape of target.querySelectorAll('[data-geometry]')) {
      shape.setAttribute('stroke', '#e5484d');
      shape.setAttribute('stroke-width', '2.5');
    }
  };
  /** @type {(id: string) => void} */
  const toggle = id => {
    chosen.has(id) ? chosen.delete(id) : chosen.add(id);
    refresh();
  };
  $('#repair-preview').onclick = ev => {
    if (restoring) {
      const id = eventClosest(ev, '[data-filtered-area]')?.dataset.filteredArea;
      if (!id) return;
      try {
        const next = TemplateRepair.restoreFiltered(result.candidates, result.excluded, id, chosen);
        if (next) {
          result.candidates = next.candidates;
          result.excluded = next.excluded;
          // recovered areas always record their source region
          result.sources = [
            ...new Set(result.candidates.filter(r => r.recovered).map(r => /** @type {string} */ (r.sourceRegionId)))
          ];
          chosen.add(next.added.id);
          refresh();
        }
      } catch (error) {
        reportError(error);
      }
      return;
    }
    const id = eventClosest(ev, '[data-repair-area]')?.dataset.repairArea;
    if (id) toggle(id);
  };
  if ($('#repair-add-filtered'))
    $('#repair-add-filtered').onclick = () => {
      restoring = !restoring;
      refresh();
    };
  $('#repair-preview').onpointermove = ev =>
    highlight(
      restoring
        ? eventClosest(ev, '[data-filtered-area]')?.dataset.filteredArea
        : eventClosest(ev, '[data-repair-area]')?.dataset.repairArea
    );
  $('#repair-preview').onpointerleave = () => highlight(null);
  $('#repair-choices').onchange = ev => {
    const id = eventField(ev).dataset.repairCheck;
    if (id) toggle(id);
  };
  $('#repair-choices').onmouseover = ev =>
    highlight(eventClosest(ev, 'label')?.querySelector('input')?.dataset.repairCheck);
  $('#repair-choices').addEventListener('focusin', ev => highlight(eventField(ev).dataset.repairCheck));
  $('#repair-choices').onmouseleave = () => highlight(null);
  $('#apply-repair').onclick = () => {
    if (!chosen.size) return;
    record();
    openProject().template.views[currentView] = TemplateRepair.apply(view, result, chosen);
    selectedRegion = [...chosen][0];
    tool = 'select';
    updateBounds();
    closeDialog();
    changed();
    render();
    toast(`${chosen.size} paintable areas recovered. Save the template when ready.`);
  };
  refresh();
}
function updateBounds() {
  const v = activeView();
  if (!v) return;
  const body = v.regions.filter(r => r.role === 'body');
  if (body.length)
    v.bounds = M.boundsOfPoints(
      body.flatMap(r => [
        { x: r.bounds.x, y: r.bounds.y },
        { x: r.bounds.x + r.bounds.w, y: r.bounds.y + r.bounds.h }
      ])
    );
}
function choosePaintablePanels() {
  PanelStudio.open({
    project: openProject(),
    viewKey: currentView,
    openDialog,
    closeDialog,
    reportError,
    onApply: next => {
      record();
      openProject().template.views[currentView] = next;
      selectedRegion = null;
      updateBounds();
      defaultPaintSelection();
      if (next.regions.some(r => r.role === 'body')) actions['finish-preparation']();
      else {
        preparing = true;
        changed();
        render();
        toast('Draft saved. Label an area to make it paintable.');
      }
    }
  });
}
function generateVectorRegions() {
  const view = activeView();
  const source = view?.vectorSource;
  if (!view || !source) return;
  const run = () => {
    record();
    const existing = M.clone(view.regions);
    const generated = M.clone(source);
    const selectedSources = new Set(existing.filter(r => r.contourIndex === -1).map(r => r.sourceRegionId));
    generated.regions = generated.regions.filter(r => !selectedSources.has(r.id));
    if (existing.length) {
      for (const r of generated.regions)
        if (r.role === 'body') {
          r.role = 'protected';
          delete r.colour;
        }
    }
    generated.regions.push(...existing);
    // Every vector object becomes an explicit region (the source is no longer needed); the real
    // size you set for this view is kept.
    if (view.realWidthMm) generated.realWidthMm = view.realWidthMm;
    openProject().template.views[currentView] = generated;
    selectedRegion = null;
    changed();
    render();
    toast('All vector objects are now available as regions.');
  };
  if (view.regions.length)
    confirmAction(
      'Generate all vector regions?',
      'This adds the original vector objects to your region list. Your chosen panels and artwork are kept.',
      run,
      'Generate regions'
    );
  else run();
}
