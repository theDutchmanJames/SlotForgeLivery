// DecalArtworkExports is the same object as window.DecalArtwork; it lets type checking see its shape.
/** @typedef {ReturnType<typeof DecalsArtExports.sanitize>} DecalArtworkClean A checked SVG and its measurements. */
/**
 * @typedef {object} DecalImportEntry One decal offered in the import dialog.
 * @property {string} name
 * @property {string} svg
 * @property {boolean} selected
 * @property {string} [sheet] The Decals sheet it came from.
 * @property {number} [page]
 * @property {Livery.Box} [crop] The marked area of a larger sheet.
 */
const DecalArtworkExports = (function () {
  'use strict';
  const M = window.Model,
    A = window.DecalsArt,
    D = window.DecalsModel;
  /** @type {Map<string, DecalArtworkClean>} */
  const cache = new Map();
  let bytes = 0,
    sequence = 0;
  /**
   * @param {string} source
   * @returns {DecalArtworkClean}
   */
  function sanitize(source) {
    if (cache.has(source)) {
      // Present: has() was checked just above.
      const value = /** @type {DecalArtworkClean} */ (cache.get(source));
      cache.delete(source);
      cache.set(source, value);
      return value;
    }
    const clean = A.sanitize(source);
    cache.set(source, clean);
    bytes += source.length + clean.svg.length;
    while (bytes > 24e6 && cache.size > 1) {
      // The cache holds more than one entry here, so the oldest key exists.
      const key = /** @type {string} */ (cache.keys().next().value);
      bytes -= key.length + /** @type {DecalArtworkClean} */ (cache.get(key)).svg.length;
      cache.delete(key);
    }
    return clean;
  }
  /**
   * @param {string} source
   * @param {Livery.Box} [box]
   * @returns {string}
   */
  function markup(source, box) {
    return A.svgBody(box ? crop(source, box) : sanitize(source).svg, 'decal-' + ++sequence);
  }
  /**
   * @param {string} source
   * @param {Livery.Box} [box]
   * @returns {number[]} The viewBox: x, y, width, height.
   */
  function dimensions(source, box) {
    if (box) {
      validateCrop(source, box);
      return [box.x, box.y, box.w, box.h];
    }
    return sanitize(source).viewBox;
  }
  /**
   * @param {string} source
   * @param {string} name
   * @param {number} [width]
   * @param {Livery.Box} [box]
   * @returns {Livery.Layer}
   */
  function layer(source, name, width = 240, box) {
    const clean = sanitize(source),
      v = dimensions(source, box),
      h = (width * v[3]) / v[2];
    if (width < 0.01 || h < 0.01 || width > 10000 || h > 10000)
      throw Error('This decal is too small or too large to import at this scale. Import it separately.');
    return M.layer('vector', {
      name: M.name(name, 'Vector decal'),
      svg: clean.svg,
      ...(box ? { crop: { ...box } } : {}),
      w: width,
      h,
      x: 500 - width / 2,
      y: 300 - h / 2
    });
  }
  /**
   * @param {string} source
   * @param {Livery.Box} box
   * @returns {Livery.Box}
   */
  function validateCrop(source, box) {
    const clean = sanitize(source),
      [x, y, w, h] = clean.viewBox;
    if (
      !box ||
      ![box.x, box.y, box.w, box.h].every(Number.isFinite) ||
      box.w <= 0 ||
      box.h <= 0 ||
      box.x < x - 0.01 ||
      box.y < y - 0.01 ||
      box.x + box.w > x + w + 0.01 ||
      box.y + box.h > y + h + 0.01
    )
      throw Error('Select an area inside the sheet.');
    return box;
  }
  /**
   * @param {string} source
   * @param {Livery.Box} box
   * @returns {string}
   */
  function crop(source, box) {
    validateCrop(source, box);
    const clean = sanitize(source);
    const doc = new DOMParser().parseFromString(clean.svg, 'image/svg+xml'),
      svg = doc.documentElement;
    svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
    svg.setAttribute('width', String(box.w));
    svg.setAttribute('height', String(box.h));
    svg.setAttribute('overflow', 'hidden');
    return new XMLSerializer().serializeToString(svg);
  }
  /**
   * @param {string} source
   * @returns {string}
   */
  function removePageBackground(source) {
    const clean = sanitize(source),
      doc = new DOMParser().parseFromString(clean.svg, 'image/svg+xml'),
      svg = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (document.importNode(doc.documentElement, true)));
    const [x, y, w, h] = clean.viewBox;
    svg.style.position = 'absolute';
    svg.style.left = '-100000px';
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    document.body.append(svg);
    try {
      // Remove only a first, solid white shape covering the page. White artwork stays.
      const first = /** @type {SVGGeometryElement[]} */ (
        /** @type {unknown} */ ([
          ...svg.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line,text,image,use')
        ])
      ).find(n => !n.closest('defs,clipPath,mask,pattern,symbol'));
      const d = first?.getAttribute('d') || '',
        // Only read below once first is known to be a path.
        b0 = /** @type {DOMRect} */ (first?.getBBox()),
        rectangular =
          first?.localName === 'rect' ||
          (first?.localName === 'path' &&
            /^[MmLlHhVvZz+\-.\deE,\s]+$/.test(d) &&
            /[zZ]\s*$/.test(d) &&
            Math.abs(first.getTotalLength() - 2 * (b0.width + b0.height)) < 0.01);
      if (
        first &&
        rectangular &&
        getComputedStyle(first).fill === 'rgb(255, 255, 255)' &&
        getComputedStyle(first).opacity === '1'
      ) {
        const b = first.getBBox(),
          // The svg is attached to the page, so it has a matrix.
          m = /** @type {DOMMatrix} */ (svg.getCTM()).inverse().multiply(first.getCTM() ?? undefined),
          points = [
            [b.x, b.y],
            [b.x + b.width, b.y],
            [b.x + b.width, b.y + b.height],
            [b.x, b.y + b.height]
          ].map(([a, b]) => new DOMPoint(a, b).matrixTransform(m));
        const bb = M.boundsOfPoints(points);
        const inverse = m.inverse(),
          inside = [
            [x + w * 0.001, y + h * 0.001],
            [x + w * 0.999, y + h * 0.001],
            [x + w * 0.999, y + h * 0.999],
            [x + w * 0.001, y + h * 0.999],
            [x + w / 2, y + h / 2]
          ].every(([a, b]) => first.isPointInFill(new DOMPoint(a, b).matrixTransform(inverse)));
        if (
          inside &&
          bb.x <= x + 0.01 &&
          bb.y <= y + 0.01 &&
          bb.x + bb.w >= x + w - 0.01 &&
          bb.y + bb.h >= y + h - 0.01
        )
          first.remove();
      }
    } finally {
      svg.remove();
      svg.style.removeProperty('position');
      svg.style.removeProperty('left');
      if (!svg.getAttribute('style')) svg.removeAttribute('style');
    }
    return sanitize(new XMLSerializer().serializeToString(svg)).svg;
  }
  /**
   * @param {any} raw An untrusted .sfsheet or .sfdecal file; checked by the Decals model.
   * @returns {Promise<DecalImportEntry[]>}
   */
  async function readPackage(raw) {
    /** @type {DecalsSheet[]} */
    let sheets;
    if (raw?.format === 'slotforge-decals-sheet' && [1, 2].includes(raw.version))
      sheets = [D.validateProject(raw.project)];
    else if (
      raw?.format === 'slotforge-decals-sheets' &&
      raw.version === 1 &&
      Array.isArray(raw.sheets) &&
      raw.sheets.length &&
      raw.sheets.length <= 100
    )
      sheets = raw.sheets.map((/** @type {any} */ s) => D.validateProject(s.project));
    else if (raw?.format === 'slotforge-decals') {
      const pack = D.readPack(raw);
      sheets = [
        D.validateProject({
          ...D.project('Decal pack'),
          fonts: pack.fonts,
          items: pack.decals.map(d => ({ ...d.art, name: d.name, page: 0 }))
        })
      ];
    } else throw Error('Choose a supported .sfsheet or .sfdecal file exported by SlotForge Decals.');
    if (sheets.reduce((n, p) => n + p.items.length, 0) > 2000)
      throw Error('Import up to 2,000 decals at a time. Export a smaller selection from Decals.');
    // Validate the complete selection before producing any importable objects.
    for (const p of sheets) A.inspectItems(p.items);
    /** @type {DecalImportEntry[]} */
    const entries = [];
    for (const p of sheets) {
      await A.loadFonts(p.fonts);
      for (const item of p.items) {
        const fonts = D.fontsFor([item], p.fonts),
          svg = sanitize(A.standalone(item, fonts)).svg;
        entries.push({ name: item.name, sheet: p.name, page: item.page + 1, svg, selected: true });
      }
    }
    if (!entries.length) throw Error('This file contains no decals.');
    return entries;
  }
  const DecalArtworkAPI = { sanitize, markup, layer, crop, dimensions, removePageBackground, readPackage };
  globalThis.DecalArtwork = DecalArtworkAPI;
  return DecalArtworkAPI;
})();
