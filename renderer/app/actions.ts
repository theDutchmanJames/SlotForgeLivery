// Livery renderer · The data-action command map.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
const actions = {
  'close-dialog': closeDialog,
  help: () => openHelpWindow(),
  'help-page': () => toggleHelp(true),
  keys: () => toggleKeys(true),
  studio: () => showSettings(false),
  settings: () => showSettings(),
  'start-page': () => goToStart().catch(reportError),
  showroom: () => showShowroom(),
  projects: () => {
    if (settingsOpen) showSettings(false);
    openProjects();
  },
  library: () => {
    if (settingsOpen) showSettings(false);
    openLibrary();
  },
  sharing: () => {
    if (settingsOpen) showSettings(false);
    openSharing();
  },
  'add-car': () => addCarDialog(),
  'sample-car': () => trySampleCar().catch(reportError),
  'mirror-view': () => mirrorWholeSide(),
  'paint-catalogue': () => openPaintCatalogue(),
  'true-size': () => trueSizeDialog(),
  'send-decals': () => sendToDecals().catch(reportError),
  'centre-guide': () => addCentreGuide(),
  'add-view': () => project && addCarDialog(currentView || 'left'),
  import: () => $('#package-file').click(),
  'confirm-import': importConfirmed,
  'export-selection': () => openPackageExport(),
  'export-all': () => exportPackage('library', store, 'SlotForge Livery Library'),
  'export-project': () => project && exportPackage('project', project, project.name),
  rename: () => project && askName('Name this livery', project.name, n => mutate(() => (openProject().name = n))),
  'save-livery': () => {
    if (!project) return toast('Start a livery first.');
    askName('Save a reusable livery', project.name, n => {
      store.liveries.push(M.liveryFromProject(openProject(), n));
      scheduleSave();
      toast('Livery saved to your library.');
    });
  },
  'copy-appearance': copyAppearance,
  'paste-appearance': pasteAppearance,
  'reset-fit': () => mutateFit(() => applyFit({ ...M.fitValues(), ...M.pinchValues() })),
  'reset-pinch': () => mutateFit(() => applyFit({ ...M.fitValues(fitTarget()), ...M.pinchValues() })),
  'save-asset': saveArtworkAsset,
  'edit-curve': () => {
    const l = selection();
    if (l?.kind === 'line' && !l.points)
      mutate(() => {
        const style = M.lineStyle(l);
        l.points = [
          { x: 0, y: 0.5 },
          { x: 1, y: 0.5 }
        ];
        M.setLineStyle(l, style);
      });
    setTool('nodes');
  },
  'smooth-point': () => changePointType(true),
  'corner-point': () => changePointType(false),
  'scale-artwork': () => scaleSelectedArtwork(Number($('#group-scale').value) / 100),
  'upload-image': () => $('#image-file').click(),
  'upload-font': () => $('#font-file').click(),
  pdf: exportPDF,
  png: exportPNGDialog,
  notes: notesDialog,
  shapes: shapesDialog,
  'shapes-join': () => combineShapes('join').catch(reportError),
  'shapes-cut': () => combineShapes('cut').catch(reportError),
  'shapes-overlap': () => combineShapes('overlap').catch(reportError),
  'to-shape': () => combineShapes('shape').catch(reportError),
  'edge-line': () => edgeLineDialog().catch(reportError),
  'grow-shape': () => growShapeDialog().catch(reportError),
  base: () => {
    selected = null;
    selectedPaint = null;
    tool = 'paint';
    render();
  },
  prepare: () => {
    if (!activeView()) return toast('Add a view first.');
    preparing = !preparing;
    selected = null;
    selectedRegion = activeView()?.regions[0]?.id || null;
    drawPoints = [];
    tool = 'select';
    render();
  },
  'setup-car': () => openSetup(currentView),
  'photo-panels': () => openSetup(currentView, { photo: true }),
  'print-pack': () => showPack(),
  entries: () => openEntries(),
  'repair-template': repairTemplate,
  'generate-regions': generateVectorRegions,
  trace: () => {
    tool = 'polygon';
    drawPoints = [];
    render();
  },
  'finish-draw': finishDrawing,
  'cancel-draw': () => {
    drawPoints = [];
    penCursor = null;
    closeSnap = false;
    render();
  },
  'finish-preparation': () => {
    if (drawPoints.length) return toast('Finish or cancel your outline first.');
    const view = activeView();
    if (!view) return;
    const p = openProject();
    if (!view.regions.some(r => r.role === 'body')) return toast('Mark or trace at least one paintable body region.');
    updateBounds();
    view.showPhoto = false;
    p.template.updated = new Date().toISOString();
    const i = store.templates.findIndex(t => t.id === p.template.id);
    if (i >= 0)
      store.templates[i] = {
        ...M.clone(p.template),
        name: store.templates[i].name,
        scale: store.templates[i].scale,
        ...libraryMetadata(store.templates[i])
      };
    else store.templates.push(M.clone(p.template));
    preparing = false;
    tool = 'select';
    selectedRegion = null;
    changed();
    render();
    toast('Car template saved to your library.');
  },
  'replace-view': () =>
    confirmAction(
      'Replace this view?',
      'Its geometry and artwork will be replaced. Other views are kept.',
      () => addCarDialog(currentView, true),
      'Choose new image',
      'danger'
    ),
  'delete-region': () => {
    const view = activeView();
    if (view && region())
      mutate(() => {
        view.regions = view.regions.filter(r => r.id !== selectedRegion);
        selectedRegion = null;
        updateBounds();
      });
  },
  'region-reset': () => {
    const r = region();
    if (r) mutate(() => delete r.colour);
  },
  'custom-shape': () => {
    closeDialog();
    setTool('polygon');
  },
  undo: () => {
    if (undo.length) {
      redo.push(snapshot());
      project = undo.pop() as Livery.Project;
      selected = null;
      selectedRegion = null;
      drawPoints = [];
      resetViewSelection(true);
      changed();
      render();
    }
  },
  redo: () => {
    if (redo.length) {
      undo.push(snapshot());
      project = redo.pop() as Livery.Project;
      selected = null;
      selectedRegion = null;
      drawPoints = [];
      resetViewSelection(true);
      changed();
      render();
    }
  },
  'group-artwork': groupArtwork,
  'ungroup-artwork': ungroupArtwork,
  duplicate: duplicateArtwork,
  delete: () => {
    const ids = new Set(artworkSelection().map(l => l.id));
    if (ids.size)
      mutate(() => {
        openProject().views[currentView] = layers().filter(l => !ids.has(l.id));
        selected = null;
        multiSelected.clear();
      });
  },
  'layer-up': () => reorder('forward'),
  'layer-down': () => reorder('backward'),
  'layer-front': () => reorder('front'),
  'layer-back': () => reorder('back'),
  'copy-view': () => copyToViewDialog(),
  pair: () => choosePair(true),

  fit,
  'zoom-in': () => zoom(1.2),
  'zoom-out': () => zoom(1 / 1.2)
};
