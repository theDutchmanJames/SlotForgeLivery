// Livery renderer · Toasts, view/layer accessors, undo, saving, project and tool switching.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
// Messages stay long enough to read (about 2–7 s by length) and clear when
// the user moves to another section or project. They never block clicks.
/** @type {ReturnType<typeof setTimeout>} */
let toastTimer;
/** @param {any} message Shown as text. */
function toast(message) {
  message = String(message);
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, Math.min(7000, 1800 + message.length * 45));
}
function hideToast() {
  clearTimeout(toastTimer);
  $('#toast').classList.remove('show');
}
/** @param {any} error An Error, or whatever was thrown. */
function reportError(error) {
  console.error(error);
  toast(error.message || String(error));
}
/**
 * The open project, for code that only runs while a car is open (the Paint
 * Studio, its dialogs and tools). Throws a clear error when none is open.
 * @returns {Livery.Project}
 */
function openProject() {
  if (!project) throw new Error('Open or create a car project first.');
  return project;
}
function activeView() {
  return project?.template.views[currentView];
}
function layers() {
  return project?.views[currentView] || [];
}
function selection() {
  if (multiSelected.size > 1 && selected !== null && multiSelected.has(selected)) return undefined;
  return layers().find(l => l.id === selected);
}
function region() {
  return activeView()?.regions.find(r => r.id === selectedRegion);
}
function snapshot() {
  return M.snapshotCopy(openProject());
}
function record() {
  if (project) {
    undo.push(snapshot());
    while (undo.length > undoLimit()) undo.shift();
    redo = [];
  }
}
function changed() {
  if (project) {
    syncPairs();
    project.updated = new Date().toISOString();
    const open = project,
      i = store.projects.findIndex(p => p.id === open.id);
    if (i >= 0) store.projects[i] = open;
    else store.projects.push(open);
    store.current = open.id;
  }
  scheduleSave();
}
// The saved state beside Undo / Redo in the Pit Board: local, saving, saved, failed or paused.
/**
 * @param {string} state
 * @param {string} text
 */
function saveStatus(state, text) {
  const el = $('#save-status');
  el.dataset.state = state;
  el.textContent = text;
}
function scheduleSave() {
  clearTimeout(saveTimer);
  if (loadBlocked) {
    saveStatus('paused', 'Recovery required — saving paused');
    return;
  }
  saveStatus('saving', 'Saving…');
  saveTimer = setTimeout(() => flushSave().catch(() => {}), 350);
}
async function flushSave() {
  clearTimeout(saveTimer);
  if (loadBlocked) return undefined;
  savePromise = savePromise
    .catch(() => {})
    .then(async () => {
      try {
        if (window.desktop) await libraryClient.save(store, { keepLoaded: $('#dialog').open });
        else localStorage.setItem('slotforge-paintshop-v1', JSON.stringify(store));
        saveStatus('saved', 'Saved on this computer');
      } catch (error) {
        saveStatus('failed', 'Save failed — export a backup');
        reportError(error);
        throw error;
      }
    });
  return savePromise;
}
/** @param {Livery.CarView | undefined} view */
function needsPreparation(view) {
  return !!view && !view.regions.some(r => r.role === 'body');
}
/** @param {Livery.Project} p */
function setProject(p) {
  hideToast();
  hideGarage();
  leavePack();
  project = p;
  store.current = p.id;
  currentView = /** @type {Livery.ViewName} */ (Object.keys(p.template.views)[0] || 'left');
  selected = null;
  selectedRegion = null;
  preparing = needsPreparation(p.template.views[currentView]);
  drawPoints = [];
  undo = [];
  redo = [];
  defaultPaintSelection();
  fit();
  changed();
  render();
}
function fit() {
  viewBox = { x: 0, y: 0, w: 1000, h: 600 };
  renderCanvas();
}
/** @param {string} t */
function setTool(t) {
  if (!project && t !== 'select') return toast('Add your own car first.');
  if (['rect', 'ellipse', 'polygon', 'line'].includes(t)) {
    if (!activeView()?.regions.some(r => r.role === 'body'))
      return toast('Label a paintable area before drawing artwork.');
    preparing = false;
  }
  if (drawPoints.length) toast('Unfinished outline discarded.');
  drawPoints = [];
  penCursor = null;
  closeSnap = false;
  selectedNode = null;
  tool = t;
  if (t === 'line') {
    lineSettings.fill = colour;
    selected = null;
    selectedPaint = null;
    multiSelected.clear();
  }
  if (t === 'polygon') {
    selected = null;
    selectedPaint = null;
    multiSelected.clear();
  }
  renderTools();
  renderCanvas();
  renderInspector();
}
