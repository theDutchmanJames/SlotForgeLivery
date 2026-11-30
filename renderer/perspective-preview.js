/**
 * A warped layer drawn to a picture, placed at bounds.
 * @typedef {{ bounds: Livery.Box, href: string }} PerspectiveOutput
 */
/**
 * A layer's artwork as a WebGL texture, and its last two warped pictures.
 * @typedef {object} PerspectiveSource
 * @property {Livery.Box} bounds the artwork's own bounds
 * @property {'loading' | 'ready' | 'failed'} status
 * @property {Map<string, PerspectiveOutput>} outputs pictures by the JSON of their matrix
 * @property {number} bytes the texture's estimated size
 * @property {number} lastUse when it was last asked for (performance.now())
 * @property {WebGLTexture} [texture] set once it is ready
 */
// PerspectivePreviewExports is the same object as window.PerspectivePreview; it lets type checking see its shape.
const PerspectivePreviewExports = (function () {
  'use strict';
  const M = window.Model,
    canvas = document.createElement('canvas'),
    /** @type {Map<string, PerspectiveSource>} by the JSON of the plain layer */
    entries = new Map(),
    /** @type {Map<string, string>} each layer's current entry key */
    owners = new Map();
  let /** @type {WebGLRenderingContext | null} */ gl,
    /** @type {WebGLProgram | null} */
    program,
    /** @type {number} */
    position,
    /** @type {number} */
    uv,
    // null when the shader does not use it; WebGL then ignores the value
    /** @type {WebGLUniformLocation | null} */
    matrix,
    /** @type {WebGLUniformLocation | null} */
    box,
    /** @type {WebGLUniformLocation | null} */
    textureUniform,
    failed = false,
    notification = 0,
    totalBytes = 0;
  function notify() {
    if (notification) return;
    notification = requestAnimationFrame(() => {
      notification = 0;
      window.dispatchEvent(new Event('perspective-ready'));
    });
  }
  function init() {
    if (gl) return true;
    if (failed) return false;
    try {
      const ctx = canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: true,
        preserveDrawingBuffer: true
      });
      if (!ctx) throw new Error('No WebGL');
      gl = ctx;
      /** @type {(type: number, source: string) => WebGLShader} */
      const shader = (type, source) => {
        const s = ctx.createShader(type);
        if (!s) throw new Error('Cannot create perspective shader');
        ctx.shaderSource(s, source);
        ctx.compileShader(s);
        if (!ctx.getShaderParameter(s, ctx.COMPILE_STATUS))
          throw new Error(ctx.getShaderInfoLog(s) || 'Cannot compile perspective shader');
        return s;
      };
      const prog = ctx.createProgram();
      if (!prog) throw new Error('Cannot create perspective preview');
      program = prog;
      ctx.attachShader(
        prog,
        shader(
          ctx.VERTEX_SHADER,
          'attribute vec2 position;attribute vec2 uv;uniform mat3 matrix;uniform vec4 box;varying vec2 tex;void main(){vec3 p=matrix*vec3(position,1.0);gl_Position=vec4(2.0*(p.x-box.x*p.z)/box.z-p.z,p.z-2.0*(p.y-box.y*p.z)/box.w,0.0,p.z);tex=uv;}'
        )
      );
      ctx.attachShader(
        prog,
        shader(
          ctx.FRAGMENT_SHADER,
          'precision highp float;varying vec2 tex;uniform sampler2D image;void main(){gl_FragColor=texture2D(image,tex);}'
        )
      );
      ctx.linkProgram(prog);
      if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) throw new Error('Cannot link perspective preview');
      position = ctx.getAttribLocation(prog, 'position');
      uv = ctx.getAttribLocation(prog, 'uv');
      matrix = ctx.getUniformLocation(prog, 'matrix');
      box = ctx.getUniformLocation(prog, 'box');
      textureUniform = ctx.getUniformLocation(prog, 'image');
      const buffer = ctx.createBuffer();
      ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
      ctx.enableVertexAttribArray(position);
      ctx.enableVertexAttribArray(uv);
      ctx.vertexAttribPointer(position, 2, ctx.FLOAT, false, 16, 0);
      ctx.vertexAttribPointer(uv, 2, ctx.FLOAT, false, 16, 8);
      canvas.addEventListener('webglcontextlost', ev => {
        ev.preventDefault();
        failed = true;
        gl = null;
        entries.clear();
        owners.clear();
        totalBytes = 0;
        notify();
      });
      return true;
    } catch {
      failed = true;
      gl = null;
      return false;
    }
  }

  /**
   * @param {Livery.Layer} l
   * @param {{ effects?: boolean }} opts
   * @param {(plain: Livery.Layer) => string} markup draws the layer unplaced, as SVG
   * @returns {PerspectiveSource | { status: 'fallback' }} fallback when the texture memory is full
   */
  function getSource(l, opts, markup) {
    // the layer at the origin, without its identity, placement or warp
    // id and name are left out on purpose (JSON drops undefined)
    const plain = /** @type {Livery.Layer} */ (
      /** @type {unknown} */ ({
        ...l,
        id: undefined,
        name: undefined,
        x: 0,
        y: 0,
        rotation: 0,
        ...M.fitValues(),
        ...M.pinchValues(),
        affine: undefined,
        projective: undefined,
        groupPose: undefined,
        groupId: undefined,
        groupName: undefined,
        opacity: 1
      })
    );
    const key = JSON.stringify([plain, !!opts.effects]),
      owner = (l.id || 'draft') + ':' + !!opts.effects,
      previous = owners.get(owner);
    if (previous && previous !== key) {
      const obsolete = entries.get(previous);
      if (obsolete) {
        entries.delete(previous);
        if (obsolete.texture) gl?.deleteTexture(obsolete.texture);
        totalBytes -= obsolete.bytes || 0;
      }
    }
    owners.delete(owner);
    owners.set(owner, key);
    while (owners.size > 32) owners.delete(/** @type {string} */ (owners.keys().next().value));
    let entry = entries.get(key);
    if (entry) {
      entry.lastUse = performance.now();
      entries.delete(key);
      entries.set(key, entry);
      return entry;
    }
    const b = M.layerLocalBounds(l),
      scale = Math.min(2, 2048 / Math.max(b.w, b.h)),
      width = Math.max(2, Math.ceil(b.w * scale)),
      height = Math.max(2, Math.ceil(b.h * scale));
    const bytes = width * height * 4;
    while (entries.size >= 16 || totalBytes + bytes > 48 * 1024 * 1024) {
      const oldest = entries.entries().next().value;
      if (!oldest || performance.now() - oldest[1].lastUse < 2000) return { status: 'fallback' };
      entries.delete(oldest[0]);
      if (oldest[1].texture) gl?.deleteTexture(oldest[1].texture);
      totalBytes -= oldest[1].bytes || 0;
    }
    entry = { bounds: b, status: 'loading', outputs: new Map(), bytes, lastUse: performance.now() };
    totalBytes += bytes;
    entries.set(key, entry);
    const image = new Image();
    image.src =
      'data:image/svg+xml;base64,' +
      btoa(
        unescape(
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${b.x} ${b.y} ${b.w} ${b.h}">${markup(plain)}</svg>`
          )
        )
      );
    image
      .decode()
      .then(() => {
        // a lost context sets failed and clears gl
        const context = gl;
        if (failed || !context || entries.get(key) !== entry) return;
        const texture = context.createTexture();
        if (!texture) throw new Error('No texture'); // reported as failed below
        context.bindTexture(context.TEXTURE_2D, texture);
        context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, context.RGBA, context.UNSIGNED_BYTE, image);
        for (const [param, value] of [
          [context.TEXTURE_MIN_FILTER, context.LINEAR],
          [context.TEXTURE_MAG_FILTER, context.LINEAR],
          [context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE],
          [context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE]
        ])
          context.texParameteri(context.TEXTURE_2D, param, value);
        entry.texture = texture;
        entry.status = 'ready';
        notify();
      })
      .catch(() => {
        entry.status = 'failed';
        notify();
      });
    return entry;
  }
  /**
   * The layer warped by m as a picture, or null until it is ready (or if WebGL fails).
   * @param {Livery.Layer} l
   * @param {Livery.Matrix} m
   * @param {{ effects?: boolean }} opts
   * @param {(plain: Livery.Layer) => string} markup
   * @returns {PerspectiveOutput | null}
   */
  function render(l, m, opts, markup) {
    if (!init()) return null;
    // init() succeeded, so the context is set
    const context = /** @type {WebGLRenderingContext} */ (gl);
    const entry = getSource(l, opts, markup);
    if (entry.status !== 'ready') return null;
    const key = JSON.stringify(m);
    if (entry.outputs.has(key)) return /** @type {PerspectiveOutput} */ (entry.outputs.get(key));
    try {
      const b = entry.bounds,
        corners = [
          { x: b.x, y: b.y },
          { x: b.x + b.w, y: b.y },
          { x: b.x + b.w, y: b.y + b.h },
          { x: b.x, y: b.y + b.h }
        ].map(p => M.transformPoint(m, p)),
        bounds = M.boundsOfPoints(corners);
      if (![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) return null;
      const scale = Math.min(2, 2048 / Math.max(bounds.w, bounds.h));
      canvas.width = Math.max(2, Math.ceil(bounds.w * scale));
      canvas.height = Math.max(2, Math.ceil(bounds.h * scale));
      context.viewport(0, 0, canvas.width, canvas.height);
      context.useProgram(program);
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
      // Perspective-correct texture interpolation maps the original editable artwork in one draw.
      context.bufferData(
        context.ARRAY_BUFFER,
        new Float32Array([b.x, b.y, 0, 0, b.x + b.w, b.y, 1, 0, b.x, b.y + b.h, 0, 1, b.x + b.w, b.y + b.h, 1, 1]),
        context.DYNAMIC_DRAW
      );
      const h = M.homogeneous(m),
        sign = h[6] * (b.x + b.w / 2) + h[7] * (b.y + b.h / 2) + h[8] < 0 ? -1 : 1;
      context.uniformMatrix3fv(
        matrix,
        false,
        new Float32Array([h[0], h[3], h[6], h[1], h[4], h[7], h[2], h[5], h[8]].map(v => v * sign))
      );
      context.uniform4f(box, bounds.x, bounds.y, bounds.w, bounds.h);
      context.activeTexture(context.TEXTURE0);
      // a ready entry always has its texture
      context.bindTexture(context.TEXTURE_2D, /** @type {WebGLTexture} */ (entry.texture));
      context.uniform1i(textureUniform, 0);
      context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
      const result = { bounds, href: canvas.toDataURL('image/png') };
      entry.outputs.set(key, result);
      while (entry.outputs.size > 2) entry.outputs.delete(/** @type {string} */ (entry.outputs.keys().next().value));
      return result;
    } catch {
      return null;
    }
  }
  const PerspectivePreviewAPI = {
    render,
    stats: () => ({
      sources: entries.size,
      bytes: totalBytes,
      ready: [...entries.values()].filter(e => e.status === 'ready').length,
      available: !!gl && !failed
    })
  };
  globalThis.PerspectivePreview = PerspectivePreviewAPI;
  return PerspectivePreviewAPI;
})();
