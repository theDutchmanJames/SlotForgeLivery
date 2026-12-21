type MaskPreviewEntry = {
  status: 'loading' | 'ready' | 'failed';
  /** The bodywork as one exact outline, sharp at every zoom. */
  path?: string;
  /** Or as a picture, without the geometry engine. */
  href?: string;
  image?: HTMLImageElement;
};
// MaskPreviewExports is the same object as window.MaskPreview; it lets type checking see its shape.
const MaskPreviewExports = (function () {
  'use strict';
  /**
   * A mask drawn to a picture: loading, ready (href and image set) or failed.
   */
  const M = window.Model,
    entries = new Map() as Map<string, MaskPreviewEntry>,
    width = 3000,
    height = 1800;
  let revision = 0;
  /**
   * The mask as one simple outline (or a picture) once it is made, until then the full vector mask.
   * @param markup SVG markup that defines the mask
   * @param id the mask's id
   * @param key what the markup was made from; the same key reuses the picture
   * @param view the view the mask is of, for its exact outline
   */
  function render(markup: string, id: string, key: string, view?: Livery.CarView): string {
    let entry = entries.get(key);
    if (!entry) {
      entry = { status: 'loading' };
      entries.set(key, entry);
      // Only the active canvas uses this cache. Keep at most two geometry snapshots.
      while (entries.size > 2) entries.delete(entries.keys().next().value as string);
      build(markup, id, key, entry, view);
    } else {
      entries.delete(key);
      entries.set(key, entry);
    }
    if (entry.status !== 'ready') return markup;
    if (entry.path)
      return `<defs><mask id="${id}" data-preview-mask="true" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="600"><path fill="white" fill-rule="evenodd" d="${entry.path}"/></mask></defs>`;
    return `<defs><mask id="${id}" data-preview-mask="true" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="600"><image href="${entry.href}" x="0" y="0" width="1000" height="600"/></mask></defs>`;
  }
  /**
   * @param entry filled in when the picture is ready
   */
  async function build(markup: string, id: string, key: string, entry: MaskPreviewEntry, view?: Livery.CarView) {
    if (view && window.Geometry) {
      try {
        const copy = M.clone(view);
        if ((await window.Geometry.status()).available) {
          const path = window.Geometry.path(await window.Geometry.bodyShape(copy));
          if (entries.get(key) !== entry) return;
          if (path) {
            Object.assign(entry, { status: 'ready', path });
            revision++;
            window.dispatchEvent(new Event('mask-preview-ready'));
            return;
          }
        }
      } catch {
        // The picture below does the job.
      }
    }
    let canvas;
    try {
      const source = new Image();
      source.src =
        'data:image/svg+xml;base64,' +
        btoa(
          unescape(
            encodeURIComponent(
              `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1000 600">${markup}<rect width="1000" height="600" fill="white" mask="url(#${id})"/></svg>`
            )
          )
        );
      await source.decode();
      if (entries.get(key) !== entry) return;
      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      (canvas.getContext('2d') as CanvasRenderingContext2D).drawImage(source, 0, 0);
      const href = canvas.toDataURL('image/png'),
        image = new Image();
      image.src = href;
      await image.decode();
      if (entries.get(key) !== entry) return;
      Object.assign(entry, { status: 'ready', href, image });
      revision++;
      window.dispatchEvent(new Event('mask-preview-ready'));
    } catch {
      entry.status = 'failed';
    } finally {
      // Retain the original vector mask if preview generation fails.
      if (canvas) {
        canvas.width = 1;
        canvas.height = 1;
      }
    }
  }
  const MaskPreviewAPI = {
    render,
    revision: () => revision,
    stats: () => ({
      entries: entries.size,
      ready: [...entries.values()].filter(e => e.status === 'ready').length,
      pixelsPerMask: width * height
    })
  };
  globalThis.MaskPreview = MaskPreviewAPI;
  return MaskPreviewAPI;
})();
