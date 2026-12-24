// Exact shapes of a livery, for masks and measurements. The native engine (src/geometry.cts,
// Manifold's CrossSection) does the geometry; this file turns Livery's own drawing into the
// outlines it works on, with the same places and warps as the screen (Model.layerMatrix).
type GeometryShape = Float64Array[];
type GeometryStatus = { available: boolean; reason: string; manifold?: string };
type GeometryAreas = { body: GeometryShape; colours: Map<string, GeometryShape> };
/** One mask of a cut file: what is sprayed in one step, in one view. */
type GeometryMask = {
  colour: string;
  title: string;
  shape: GeometryShape;
  /** mm per drawing unit */ scale: number;
  /** The bodywork, to cut the mask in the car's outline. */ frame?: GeometryShape;
};
// GeometryExports is the same object as window.Geometry; it lets type checking see its shape.
const GeometryExports = (function () {
  'use strict';
  const M = window.Model,
    V = window.Vector,
    NS = 'http://www.w3.org/2000/svg',
    // Curves are followed to within this distance, in drawing units (a car is 1000 wide):
    // a few thousandths of a millimetre on a 1:32 model.
    TOLERANCE = 0.02;

  // ----------------------------------------------------------------- The engine
  let state: Promise<GeometryStatus> | null = null;
  function status(): Promise<GeometryStatus> {
    if (!window.desktop?.geometry)
      return Promise.resolve({ available: false, reason: 'Exact shapes need the desktop app.' });
    state ??= window.desktop
      .geometry('available', [])
      .then(r => r.value || { available: false, reason: r.error || '' })
      .catch((error: Error) => ({ available: false, reason: error.message }));
    return state;
  }
  async function run<T = GeometryShape>(op: string, ...args: unknown[]): Promise<T> {
    const r = await window.desktop.geometry(op, args);
    if (!r.ok) throw new Error(r.error || 'The exact geometry engine did not answer.');
    return r.value as T;
  }
  const union = (shapes: GeometryShape[], fill = 'nonzero') =>
    shapes.length ? run('union', shapes, fill) : Promise.resolve([] as GeometryShape);
  const boolean = (a: GeometryShape, b: GeometryShape, op: 'union' | 'difference' | 'intersection') =>
    !a.length && op !== 'union'
      ? Promise.resolve([] as GeometryShape)
      : !b.length && op !== 'intersection'
        ? Promise.resolve(a)
        : run('boolean', a, b, op);
  const bounds = (shape: GeometryShape): Livery.Box | null => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const c of shape)
      for (let i = 0; i < c.length; i += 2) {
        x0 = Math.min(x0, c[i]);
        x1 = Math.max(x1, c[i]);
        y0 = Math.min(y0, c[i + 1]);
        y1 = Math.max(y1, c[i + 1]);
      }
    return x0 > x1 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  const apart = (a: Livery.Box | null, b: Livery.Box | null) =>
    !a || !b || a.x > b.x + b.w || b.x > a.x + a.w || a.y > b.y + b.h || b.y > a.y + a.h;

  // ------------------------------------------------------------------- Outlines
  /** An SVG path as lines: every subpath as x0 y0 x1 y1 …, curves followed to within tolerance. */
  function flatten(d: string, tolerance = TOLERANCE): Float64Array[] {
    const token = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g,
      out: number[][] = [];
    let list: (string | number)[] = [],
      match;
    while ((match = token.exec(d))) list.push(match[1] || Number(match[2]));
    // An arc's two flags are single digits that may be written together: "0 01 10" is 0 0 1 10.
    list = splitArcFlags(d, list);
    let i = 0,
      cmd = '',
      x = 0,
      y = 0,
      sx = 0,
      sy = 0,
      cx = 0,
      cy = 0,
      last = '',
      path: number[] = [];
    const num = () => {
        const v = list[i++];
        if (typeof v !== 'number') throw new Error('A shape in this car could not be read.');
        return v;
      },
      to = (px: number, py: number) => {
        path.push(px, py);
        x = px;
        y = py;
      },
      start = () => {
        if (path.length >= 4) out.push(path);
        path = [];
      },
      curve = (points: [number, number][]) => {
        // Points of the control polygon after the start; the number of steps follows the bend.
        const all: [number, number][] = [[x, y], ...points];
        let bend = 0;
        for (let k = 0; k + 2 < all.length; k++)
          bend = Math.max(
            bend,
            Math.hypot(all[k][0] - 2 * all[k + 1][0] + all[k + 2][0], all[k][1] - 2 * all[k + 1][1] + all[k + 2][1])
          );
        const n = Math.max(
          1,
          Math.min(400, Math.ceil(Math.sqrt((all.length === 4 ? 0.75 : 0.25) * (bend / tolerance))))
        );
        for (let s = 1; s <= n; s++) {
          const t = s / n;
          let w = all.map(p => [...p]);
          while (w.length > 1)
            w = w.slice(1).map((p, k) => [w[k][0] + (p[0] - w[k][0]) * t, w[k][1] + (p[1] - w[k][1]) * t]);
          path.push(w[0][0], w[0][1]);
        }
        const end = points[points.length - 1];
        x = end[0];
        y = end[1];
      };
    while (i < list.length) {
      if (typeof list[i] === 'string') cmd = list[i++] as string;
      else if (!cmd) throw new Error('A shape in this car could not be read.');
      const rel = cmd === cmd.toLowerCase(),
        ox = rel ? x : 0,
        oy = rel ? y : 0;
      switch (cmd.toUpperCase()) {
        case 'M':
          start();
          to(ox + num(), oy + num());
          sx = x;
          sy = y;
          // More pairs after a move are lines.
          cmd = rel ? 'l' : 'L';
          break;
        case 'L':
          to(ox + num(), oy + num());
          break;
        case 'H':
          to(ox + num(), y);
          break;
        case 'V':
          to(x, oy + num());
          break;
        case 'C': {
          const [a, b, c, e, f, g] = [num(), num(), num(), num(), num(), num()];
          cx = ox + c;
          cy = oy + e;
          curve([
            [ox + a, oy + b],
            [cx, cy],
            [ox + f, oy + g]
          ]);
          break;
        }
        case 'S': {
          const smooth = /[CcSs]/.test(last),
            px = smooth ? 2 * x - cx : x,
            py = smooth ? 2 * y - cy : y,
            [c, e, f, g] = [num(), num(), num(), num()];
          cx = ox + c;
          cy = oy + e;
          curve([
            [px, py],
            [cx, cy],
            [ox + f, oy + g]
          ]);
          break;
        }
        case 'Q': {
          const [c, e, f, g] = [num(), num(), num(), num()];
          cx = ox + c;
          cy = oy + e;
          curve([
            [cx, cy],
            [ox + f, oy + g]
          ]);
          break;
        }
        case 'T': {
          const smooth = /[QqTt]/.test(last);
          cx = smooth ? 2 * x - cx : x;
          cy = smooth ? 2 * y - cy : y;
          curve([
            [cx, cy],
            [ox + num(), oy + num()]
          ]);
          break;
        }
        case 'A':
          arc(num(), num(), num(), num(), num(), ox + num(), oy + num());
          break;
        case 'Z':
          x = sx;
          y = sy;
          start();
          path = [x, y];
          break;
      }
      last = cmd;
      if (cmd === 'z' || cmd === 'Z') cmd = '';
    }
    start();
    return out.map(p => Float64Array.from(p));

    function arc(rx: number, ry: number, turn: number, large: number, sweep: number, ex: number, ey: number) {
      rx = Math.abs(rx);
      ry = Math.abs(ry);
      if (!rx || !ry || (ex === x && ey === y)) return to(ex, ey);
      const phi = (turn * Math.PI) / 180,
        cos = Math.cos(phi),
        sin = Math.sin(phi),
        x1 = (cos * (x - ex)) / 2 + (sin * (y - ey)) / 2,
        y1 = (-sin * (x - ex)) / 2 + (cos * (y - ey)) / 2,
        grow = Math.sqrt((x1 / rx) ** 2 + (y1 / ry) ** 2);
      if (grow > 1) {
        rx *= grow;
        ry *= grow;
      }
      const under = Math.max(0, (rx * ry) ** 2 - (rx * y1) ** 2 - (ry * x1) ** 2),
        f = ((large === sweep ? -1 : 1) * Math.sqrt(under)) / Math.sqrt((rx * y1) ** 2 + (ry * x1) ** 2) || 0,
        mx = (f * rx * y1) / ry,
        my = (-f * ry * x1) / rx,
        px = cos * mx - sin * my + (x + ex) / 2,
        py = sin * mx + cos * my + (y + ey) / 2,
        from = Math.atan2((y1 - my) / ry, (x1 - mx) / rx),
        to0 = Math.atan2((-y1 - my) / ry, (-x1 - mx) / rx);
      let sweepBy = to0 - from;
      if (sweep && sweepBy < 0) sweepBy += 2 * Math.PI;
      if (!sweep && sweepBy > 0) sweepBy -= 2 * Math.PI;
      const step = 2 * Math.acos(Math.max(-1, 1 - tolerance / Math.max(rx, ry))) || 0.1,
        n = Math.max(1, Math.min(720, Math.ceil(Math.abs(sweepBy) / step)));
      for (let s = 1; s < n; s++) {
        const a = from + (sweepBy * s) / n;
        path.push(
          px + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin,
          py + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos
        );
      }
      to(ex, ey);
    }
  }
  // Reads an arc's flags as single digits, which the number pattern above may have joined.
  function splitArcFlags(d: string, list: (string | number)[]): (string | number)[] {
    if (!/[Aa]/.test(d)) return list;
    const out: (string | number)[] = [],
      parts = d.match(/[MmLlHhVvCcSsQqTtAaZz][^MmLlHhVvCcSsQqTtAaZz]*/g) || [];
    for (const part of parts) {
      out.push(part[0]);
      const text = part.slice(1);
      if (part[0] !== 'A' && part[0] !== 'a') {
        for (const n of text.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || []) out.push(Number(n));
        continue;
      }
      let rest = text.trim(),
        k = 0;
      while (rest) {
        const flag = k % 7 === 3 || k % 7 === 4,
          m = rest.match(flag ? /^[\s,]*([01])/ : /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/);
        if (!m) break;
        out.push(Number(m[1]));
        rest = rest.slice(m[0].length);
        k++;
      }
    }
    return out;
  }
  const map = (shape: GeometryShape, f: (x: number, y: number) => Livery.Point): GeometryShape =>
    shape.map(c => {
      const out = new Float64Array(c.length);
      for (let i = 0; i < c.length; i += 2) {
        const p = f(c[i], c[i + 1]);
        out[i] = p.x;
        out[i + 1] = p.y;
      }
      return out;
    });
  /** A rectangle, with rounded corners when rx or ry is set, as a path. */
  const rectPath = (x: number, y: number, w: number, h: number, rx = 0, ry = rx) => {
    rx = Math.min(Math.abs(rx), w / 2);
    ry = Math.min(Math.abs(ry), h / 2);
    if (w <= 0 || h <= 0) return '';
    return rx && ry
      ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
      : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  };
  const ellipsePath = (cx: number, cy: number, rx: number, ry: number) =>
    rx > 0 && ry > 0 ? `M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z` : '';

  // ---------------------------------------------------------- The car's own drawing
  const attr = (el: Element, name: string) => Number.parseFloat(el.getAttribute(name) || '') || 0;
  function elementPath(el: Element): string {
    switch (el.localName) {
      case 'path':
        return el.getAttribute('d') || '';
      case 'rect': {
        const rx = el.hasAttribute('rx') ? attr(el, 'rx') : attr(el, 'ry'),
          ry = el.hasAttribute('ry') ? attr(el, 'ry') : rx;
        return rectPath(attr(el, 'x'), attr(el, 'y'), attr(el, 'width'), attr(el, 'height'), rx, ry);
      }
      case 'circle':
        return ellipsePath(attr(el, 'cx'), attr(el, 'cy'), attr(el, 'r'), attr(el, 'r'));
      case 'ellipse':
        return ellipsePath(attr(el, 'cx'), attr(el, 'cy'), attr(el, 'rx'), attr(el, 'ry'));
      case 'polygon':
      case 'polyline':
        return 'M' + (el.getAttribute('points') || '').trim().replace(/[\s,]+/g, ' ') + 'Z';
    }
    return '';
  }
  // The transform of an element and everything round it, up to its svg (or up to `within`).
  function placeOf(el: Element, within: Element | null = null): DOMMatrix {
    let m = new DOMMatrix();
    for (let n: Element | null = el; n && n.localName !== 'svg' && n !== within; n = n.parentElement) {
      const t = (n as SVGGraphicsElement).transform?.baseVal?.consolidate?.();
      if (t) m = new DOMMatrix([t.matrix.a, t.matrix.b, t.matrix.c, t.matrix.d, t.matrix.e, t.matrix.f]).multiply(m);
    }
    return m;
  }
  const ruleOf = (el: Element, name: string) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const v = n.getAttribute(name) || (n as SVGElement).style?.getPropertyValue(name);
      if (v) return v.trim() === 'evenodd' ? 'evenodd' : 'nonzero';
    }
    return 'nonzero';
  };
  async function outlineOf(el: Element, rule: string, at?: DOMMatrix, within?: Element): Promise<GeometryShape> {
    const m = at ? at.multiply(placeOf(el, within)) : placeOf(el),
      scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1,
      shape = map(flatten(elementPath(el), TOLERANCE / scale), (x, y) => {
        const p = m.transformPoint(new DOMPoint(x, y));
        return { x: p.x, y: p.y };
      });
    return union([shape], rule);
  }
  /** What is left of a shape after the clip paths on its element and the groups round it. */
  async function clipped(shape: GeometryShape, el: Element, doc: Document): Promise<GeometryShape> {
    for (let n: Element | null = el; n && shape.length; n = n.parentElement) {
      const ref = n.getAttribute('clip-path')?.match(/^url\(["']?#([^"')]*)["']?\)$/)?.[1],
        clip = ref ? [...doc.querySelectorAll('clipPath')].find(c => c.id === ref) : null;
      if (!clip) continue;
      // A clip path's coordinates are those of the element it clips, not of the group it is
      // written in; only its own transform counts.
      const own = (clip as SVGClipPathElement).transform?.baseVal?.consolidate?.()?.matrix,
        at = own ? placeOf(n).multiply(new DOMMatrix([own.a, own.b, own.c, own.d, own.e, own.f])) : placeOf(n),
        inside = await Promise.all(
          [...clip.querySelectorAll('path,rect,circle,ellipse,polygon,polyline')].map(c =>
            outlineOf(c, ruleOf(c, 'clip-rule'), at, clip)
          )
        );
      shape = await boolean(shape, await union(inside), 'intersection');
    }
    return shape;
  }
  const readMarkup = (markup: string) =>
      new DOMParser().parseFromString(`<svg xmlns="${NS}">${markup}</svg>`, 'image/svg+xml'),
    leavesOf = (doc: Document, kinds: string) =>
      [...doc.querySelectorAll(kinds)].filter(el => !el.closest('clipPath,defs'));
  /** The filled area of a piece of drawing (a region's markup), clip paths taken into account. */
  async function markupShape(markup: string): Promise<GeometryShape> {
    const doc = readMarkup(markup),
      parts: GeometryShape[] = [];
    for (const el of leavesOf(doc, 'path,rect,circle,ellipse,polygon,polyline'))
      parts.push(await clipped(await outlineOf(el, ruleOf(el, 'fill-rule')), el, doc));
    return union(parts);
  }

  // -------------------------------------------------------------------- Artwork
  /** Where the contour of a picture's alpha crosses half, joined into closed outlines. */
  function trace(alpha: Uint8ClampedArray, w: number, h: number): GeometryShape {
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : alpha[y * w + x]),
      half = 127.5,
      // Every crossing sits on one edge between two pixels: horizontal edges are even, vertical odd.
      next = new Map<number, number[]>(),
      place = new Map<number, [number, number]>(),
      edge = (x: number, y: number, down: boolean) => 2 * ((y + 1) * (w + 2) + x + 1) + (down ? 1 : 0),
      cross = (x0: number, y0: number, x1: number, y1: number, down: boolean) => {
        const key = edge(Math.min(x0, x1), Math.min(y0, y1), down);
        if (!place.has(key)) {
          const a = at(x0, y0),
            b = at(x1, y1),
            t = (half - a) / (b - a);
          place.set(key, [x0 + (x1 - x0) * t + 0.5, y0 + (y1 - y0) * t + 0.5]);
        }
        return key;
      },
      link = (a: number, b: number) => {
        (next.get(a) || next.set(a, []).get(a)!).push(b);
        (next.get(b) || next.set(b, []).get(b)!).push(a);
      };
    for (let y = -1; y < h; y++)
      for (let x = -1; x < w; x++) {
        const a = at(x, y) > half,
          b = at(x + 1, y) > half,
          c = at(x + 1, y + 1) > half,
          d = at(x, y + 1) > half;
        if (a === b && b === c && c === d) continue;
        const top = a !== b ? cross(x, y, x + 1, y, false) : -1,
          right = b !== c ? cross(x + 1, y, x + 1, y + 1, true) : -1,
          bottom = c !== d ? cross(x, y + 1, x + 1, y + 1, false) : -1,
          left = a !== d ? cross(x, y, x, y + 1, true) : -1,
          ends = [top, right, bottom, left].filter(n => n >= 0);
        if (ends.length === 2) link(ends[0], ends[1]);
        else {
          // Two corners across from each other: the middle decides which way they join.
          const middle = (at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)) / 4 > half;
          if (middle === a) {
            link(top, right);
            link(bottom, left);
          } else {
            link(top, left);
            link(bottom, right);
          }
        }
      }
    const out: GeometryShape = [],
      used = new Set<number>();
    for (const start of next.keys()) {
      if (used.has(start)) continue;
      const loop: number[] = [];
      let here = start,
        from = -1;
      do {
        used.add(here);
        loop.push(...(place.get(here) as [number, number]));
        const [p, q] = next.get(here) as number[],
          go = p !== from ? p : q;
        from = here;
        here = go;
      } while (here !== start && !used.has(here));
      if (loop.length >= 6) out.push(Float64Array.from(loop));
    }
    return out;
  }
  /**
   * The outline of a text layer in its own box. Letters are drawn by the browser, with the
   * livery's own fonts, so they are drawn large and traced: finer than any cutter.
   */
  async function textShape(l: Livery.Layer): Promise<GeometryShape> {
    const plain = {
        ...l,
        x: 0,
        y: 0,
        rotation: 0,
        ...M.fitValues(),
        ...M.pinchValues(),
        affine: undefined,
        projective: undefined,
        groupPose: undefined,
        opacity: 1,
        visible: true,
        groupHidden: false,
        fill: '#000000',
        fillType: 'solid',
        gradient: undefined,
        finish: 'Satin',
        effect: 'Solid',
        outlineWidth: 0,
        shadowX: 0,
        shadowY: 0
      } as unknown as Livery.Layer,
      // Room for letters that reach outside the box: below the line, and swashes.
      pad = Math.max(l.w * 0.1, l.h * 0.6),
      w = l.w + 2 * pad,
      h = l.h + 2 * pad,
      zoom = Math.min(24, Math.sqrt(9e6 / (w * h))),
      pw = Math.max(1, Math.ceil(w * zoom)),
      ph = Math.max(1, Math.ceil(h * zoom)),
      svg = `<svg xmlns="${NS}" width="${pw}" height="${ph}" viewBox="${-pad} ${-pad} ${pw / zoom} ${ph / zoom}">${V.layerMarkup(plain, false, {})}</svg>`,
      image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = pw;
    canvas.height = ph;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    ctx.drawImage(image, 0, 0);
    const rgba = ctx.getImageData(0, 0, pw, ph).data,
      alpha = new Uint8ClampedArray(pw * ph);
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[4 * i + 3];
    canvas.width = canvas.height = 1;
    const shape = map(trace(alpha, pw, ph), (x, y) => ({ x: x / zoom - pad, y: y / zoom - pad }));
    // Even-odd: the hole of a 0 or an 8 stays a hole. Half a drawn pixel is all the smoothing takes.
    return run('simplify', await union([shape], 'evenodd'), 0.4 / zoom);
  }
  /** What a layer paints, from back to front: its shadow, outline, and own colours. */
  async function layerShapes(l: Livery.Layer): Promise<{ colour: string; part: string; shape: GeometryShape }[]> {
    if (l.visible === false || l.groupHidden === true || ['image', 'vector'].includes(l.kind)) return [];
    const m = M.layerMatrix(l),
      place = (shape: GeometryShape) => map(shape, (x, y) => M.transformPoint(m, { x, y })),
      scale = m.length === 9 ? 1 : Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1,
      tolerance = TOLERANCE / Math.max(scale, 0.05),
      colour = (hex?: string) => String(hex || '').toLowerCase(),
      scaled = (p: Livery.Point) => ({ x: p.x * l.w, y: p.y * l.h });
    if (l.kind === 'line') {
      const style = M.lineStyle(l),
        samples = l.points ? M.lineSamples(l) : null,
        total = M.lineThickness(l),
        out = [];
      let y = 0;
      for (const stripe of style.stripes) {
        const offset = y + stripe.width / 2 - total / 2,
          shape = samples
            ? await run(
                'stroke',
                flatten(
                  offset
                    ? M.offsetPath(samples, offset)
                    : M.pathData(M.mapPathPoints(l.points as Livery.ShapePoint[], scaled), false),
                  tolerance
                ),
                stripe.width,
                'round',
                style.cap,
                4,
                tolerance
              )
            : await union([
                flatten(
                  rectPath(0, y, l.w, stripe.width, style.cap === 'round' ? Math.min(stripe.width, l.w) / 2 : 0),
                  tolerance
                )
              ]);
        out.push({ colour: colour(stripe.colour || l.fill), part: 'stripe:' + out.length, shape: place(shape) });
        y += stripe.width + style.gap;
      }
      return out;
    }
    const own =
      l.kind === 'rect'
        ? await union([flatten(rectPath(0, 0, l.w, l.h), tolerance)])
        : l.kind === 'ellipse'
          ? await union([flatten(ellipsePath(l.w / 2, l.h / 2, l.w / 2, l.h / 2), tolerance)])
          : l.kind === 'polygon'
            ? await union([flatten(M.pathData(M.mapPathPoints(l.points as Livery.ShapePoint[], scaled)), tolerance)])
            : l.kind === 'text'
              ? await textShape(l)
              : [];
    if (!own.length) return [];
    const outline = M.outlineValues(l),
      shadow = M.shadowValues(l),
      edge = outline.outlineWidth
        ? await run('offset', own, outline.outlineWidth, 'round', 2, Math.max(48, Math.ceil(outline.outlineWidth * 12)))
        : null,
      out = [];
    if (shadow.shadowColour)
      out.push({
        colour: colour(shadow.shadowColour),
        part: 'shadow',
        shape: place(map(edge || own, (x, y) => ({ x: x + (shadow.shadowX || 0), y: y + (shadow.shadowY || 0) })))
      });
    if (edge) out.push({ colour: colour(outline.outlineColour), part: 'outline', shape: place(edge) });
    out.push({ colour: colour(l.fill), part: 'fill', shape: place(own) });
    return out;
  }

  const path = (shape: GeometryShape) =>
    shape.map(c => 'M' + Array.from(c, n => Math.round(n * 1000) / 1000).join(' ') + 'Z').join('');
  // Warped artwork as outlines, by everything that shapes it: colours and names do not count.
  const warps = new Map<string, { part: string; path: string }[]>(),
    warpKey = (l: Livery.Layer) =>
      JSON.stringify(l, (name, value) =>
        /^(id|name|fill|fillType|gradient|finish|effect|effectStrength|colour|outlineColour|shadowColour|paintRef|opacity|visible|locked|groupId|groupName|groupHidden|pair.*)$/.test(
          name
        )
          ? undefined
          : value
      );
  /** Works out the warped artwork of a livery, so its next drawing is exact. True when something was new. */
  async function prepareWarps(project: Livery.Project): Promise<boolean> {
    if (!(await status()).available) return false;
    let made = false;
    for (const list of Object.values(project.views))
      for (const l of list || []) {
        if (['image', 'vector'].includes(l.kind) || M.layerMatrix(l).length !== 9) continue;
        const key = warpKey(l);
        if (warps.has(key)) continue;
        const parts = await layerShapes({ ...l, visible: true, groupHidden: false });
        warps.set(
          key,
          parts.map(p => ({ part: p.part, path: path(p.shape) }))
        );
        made = true;
        if (warps.size > 400) warps.delete(warps.keys().next().value as string);
      }
    return made;
  }
  // A view's bodywork and panels as outlines, by everything that shapes them.
  const views = new Map<string, { body: string; panels: Map<string, string> }>(),
    viewKey = (v: Livery.CarView) => {
      const list = (rs?: Livery.Region[]) =>
        (rs || []).map(r => [r.id, r.role, r.paintVisible !== false, r.sourceRegionId, r.contourIndex, r.markup]);
      return JSON.stringify([list(v.regions), list(v.vectorSource?.regions)]);
    };
  /** Everything a print or picture of a livery needs, as exact outlines: panels, bodywork, warped artwork. */
  async function prepareDrawing(project: Livery.Project): Promise<boolean> {
    let made = await prepareWarps(project);
    if (!(await status()).available) return made;
    for (const v of Object.values(project.template.views)) {
      if (!v?.regions.some(r => r.role === 'body')) continue;
      const key = viewKey(v);
      if (views.has(key)) continue;
      const { panels, body } = await bodyOf(v);
      views.set(key, { body: path(body), panels: new Map(panels.map(p => [p.region.id, path(p.shape)])) });
      made = true;
      if (views.size > 24) views.delete(views.keys().next().value as string);
    }
    return made;
  }
  const preparedView = (v: Livery.CarView) => (views.size ? views.get(viewKey(v)) : undefined);
  const preparedWarp = (l: Livery.Layer) => (warps.size ? warps.get(warpKey(l)) : undefined);

  // ------------------------------------------------------------- What each colour covers
  /** Which panels, protected areas and drawing details a view has, as the screen uses them. */
  function viewRegions(v: Livery.CarView) {
    const regions = v.regions.filter(r => r.role !== 'hidden' && (r.role !== 'body' || r.paintVisible !== false)),
      bodies = regions.filter(r => r.role === 'body'),
      used = new Set(regions.filter(r => r.contourIndex === -1).map(r => r.sourceRegionId)),
      source = v.vectorSource?.regions || [],
      order = new Map(source.map((r, i) => [r.id, i])),
      reference = source.filter(r => r.role !== 'hidden' && !used.has(r.id));
    return {
      bodies,
      protectedRegions: regions.filter(r => r.role === 'protected'),
      // Drawn on top of a panel: a wheel arch, a grille. Those stay as they were drawn.
      over: (body: Livery.Region) => {
        // An exact panel (from the drawing's lines, or a photo) has nothing left to take out.
        if (body.contourIndex === -2) return [];
        const at = body.contourIndex === -1 && body.sourceRegionId ? (order.get(body.sourceRegionId) ?? -1) : -1;
        return reference.filter(
          r => r.role !== 'detail' && (at < 0 || (order.get(r.id) ?? -1) > at) && !apart(body.bounds, r.bounds)
        );
      }
    };
  }
  /** Every panel of a view without what is drawn over it, and the bodywork they make together. */
  async function bodyOf(v: Livery.CarView) {
    const known = new Map<string, Promise<GeometryShape>>(),
      shapeOf = (r: Livery.Region) => {
        if (!known.has(r.markup)) known.set(r.markup, markupShape(r.markup));
        return known.get(r.markup) as Promise<GeometryShape>;
      },
      { bodies, protectedRegions, over } = viewRegions(v),
      panels: { region: Livery.Region; shape: GeometryShape }[] = [];
    for (const region of bodies) {
      let shape = await shapeOf(region);
      if (v.vectorSource)
        shape = await boolean(shape, await union(await Promise.all(over(region).map(shapeOf))), 'difference');
      panels.push({ region, shape });
    }
    const body = await boolean(
      await union(panels.map(p => p.shape)),
      await union(await Promise.all(protectedRegions.map(shapeOf))),
      'difference'
    );
    return { panels, body };
  }
  const bodyShape = async (v: Livery.CarView) => (await bodyOf(v)).body;
  /** The bodywork of a view, and the exact area each colour covers on it, in drawing units. */
  async function colourAreas(project: Livery.Project, key: Livery.ViewName): Promise<GeometryAreas> {
    const v = project.template.views[key];
    if (!v) return { body: [], colours: new Map() };
    const { panels, body } = await bodyOf(v),
      areas = new Map<string, GeometryShape>(),
      // Painting over: what is under the new shape goes, then the shape joins its colour.
      paint = async (colour: string, shape: GeometryShape) => {
        if (!shape.length || !/^#[0-9a-f]{6}$/.test(colour)) return;
        const box = bounds(shape);
        for (const [other, area] of areas)
          if (other !== colour && !apart(box, bounds(area))) areas.set(other, await boolean(area, shape, 'difference'));
        areas.set(colour, await boolean(areas.get(colour) || [], shape, 'union'));
      };
    for (const { region, shape } of panels) await paint(String(region.colour || project.base).toLowerCase(), shape);
    for (const l of project.views[key] || [])
      for (const part of await layerShapes(l)) await paint(part.colour, part.shape);
    for (const [colour, area] of areas)
      areas.set(colour, await run('simplify', await boolean(area, body, 'intersection'), TOLERANCE / 4));
    return { body, colours: areas };
  }

  // ------------------------------------------------------------- Outlines to editable curves
  type Pt = [number, number];
  // One cubic through a run of points, split where it strays (Schneider's method).
  function fitRun(p: Pt[], t0: Pt, t1: Pt, error: number, out: Pt[][]) {
    const n = p.length,
      first = p[0],
      last = p[n - 1],
      span = Math.hypot(last[0] - first[0], last[1] - first[1]);
    // A straight run stays a straight line, without handles.
    const straight = p.every(
      q =>
        Math.abs((last[0] - first[0]) * (q[1] - first[1]) - (last[1] - first[1]) * (q[0] - first[0])) <=
        span * Math.min(error, 0.01)
    );
    if (n === 2 || (span && straight)) return void out.push([first, first, last, last]);
    const u = [0];
    for (let i = 1; i < n; i++) u.push(u[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const length = u[n - 1] || 1;
    for (let i = 0; i < n; i++) u[i] /= length;
    let worst = 0,
      at = n >> 1,
      best: Pt[] = [];
    for (let round = 0; round < 5; round++) {
      let c00 = 0,
        c01 = 0,
        c11 = 0,
        x0 = 0,
        x1 = 0;
      for (let i = 0; i < n; i++) {
        const t = u[i],
          s = 1 - t,
          b0 = s * s * s,
          b1 = 3 * s * s * t,
          b2 = 3 * s * t * t,
          b3 = t * t * t,
          dx = p[i][0] - first[0] * (b0 + b1) - last[0] * (b2 + b3),
          dy = p[i][1] - first[1] * (b0 + b1) - last[1] * (b2 + b3);
        c00 += b1 * b1;
        c01 += b1 * b2 * (t0[0] * t1[0] + t0[1] * t1[1]);
        c11 += b2 * b2;
        x0 += b1 * (t0[0] * dx + t0[1] * dy);
        x1 += b2 * (t1[0] * dx + t1[1] * dy);
      }
      const det = c00 * c11 - c01 * c01;
      let a = det ? (x0 * c11 - x1 * c01) / det : 0,
        b = det ? (c00 * x1 - c01 * x0) / det : 0;
      // Handles that turn back or run away: a third of the way is always sane.
      if (a < span * 1e-3 || b < span * 1e-3 || a > length || b > length) a = b = length / 3;
      const c: Pt[] = [
        first,
        [first[0] + t0[0] * a, first[1] + t0[1] * a],
        [last[0] + t1[0] * b, last[1] + t1[1] * b],
        last
      ];
      const spot = (t: number): Pt => {
        const s = 1 - t;
        return [0, 1].map(
          k => s * s * s * c[0][k] + 3 * s * s * t * c[1][k] + 3 * s * t * t * c[2][k] + t * t * t * c[3][k]
        ) as Pt;
      };
      worst = 0;
      for (let i = 1; i < n - 1; i++) {
        const q = spot(u[i]),
          off = Math.hypot(q[0] - p[i][0], q[1] - p[i][1]);
        if (off > worst) {
          worst = off;
          at = i;
        }
      }
      best = c;
      if (worst <= error) return void out.push(best);
      if (worst > error * 12) break;
      // Newton's step moves each point to its nearest place on the curve.
      for (let i = 1; i < n - 1; i++) {
        const t = u[i],
          s = 1 - t,
          q = spot(t),
          d = [0, 1].map(
            k => 3 * (s * s * (c[1][k] - c[0][k]) + 2 * s * t * (c[2][k] - c[1][k]) + t * t * (c[3][k] - c[2][k]))
          ),
          dd = [0, 1].map(k => 6 * (s * (c[2][k] - 2 * c[1][k] + c[0][k]) + t * (c[3][k] - 2 * c[2][k] + c[1][k]))),
          e0 = q[0] - p[i][0],
          e1 = q[1] - p[i][1],
          under = d[0] * d[0] + d[1] * d[1] + e0 * dd[0] + e1 * dd[1];
        if (under) u[i] = Math.min(1, Math.max(0, t - (e0 * d[0] + e1 * d[1]) / under));
      }
    }
    const a = p[Math.max(0, at - 1)],
      b = p[Math.min(n - 1, at + 1)],
      l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
      mid: Pt = [(a[0] - b[0]) / l, (a[1] - b[1]) / l];
    fitRun(p.slice(0, at + 1), t0, mid, error, out);
    fitRun(p.slice(at), [-mid[0], -mid[1]], t1, error, out);
  }
  /** A closed contour as a few editable points with curve handles, to within error. */
  function fitContour(contour: Float64Array, error = 0.15): Livery.ShapePoint[] {
    let p: Pt[] = [];
    for (let i = 0; i < contour.length; i += 2) {
      const q: Pt = [contour[i], contour[i + 1]],
        l = p[p.length - 1];
      if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1e-4) p.push(q);
    }
    while (p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) <= 1e-4) p.pop();
    if (p.length < 3) return [];
    // Which points are corners is decided on the outline as it is; then points are added along the
    // long edges, so a curve is checked everywhere and cannot bulge between two far points.
    const around = p.reduce((sum, q, i) => {
        const b = p[(i + 1) % p.length];
        return sum + Math.hypot(b[0] - q[0], b[1] - q[1]);
      }, 0),
      step = Math.max(error * 6, around / 1500),
      dense: Pt[] = [];
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length],
        parts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let k = 0; k < parts; k++)
        dense.push([a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]);
    });
    p = dense;
    const n = p.length;
    const way = (a: Pt, b: Pt): Pt => {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      },
      turn = (i: number) => {
        const a = way(p[(i + n - 1) % n], p[i]),
          b = way(p[i], p[(i + 1) % n]);
        return Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));
      },
      sharp = p.map((_, i) => i).filter(i => turn(i) > 0.5),
      smoothStart = !sharp.length;
    // Without a corner the outline starts anywhere, with the same direction on both sides.
    const starts = smoothStart ? [0] : sharp,
      curves: Pt[][] = [];
    starts.forEach((from, k) => {
      const to = starts[(k + 1) % starts.length],
        run: Pt[] = [];
      for (let i = from, first = true; first || i !== to; i = (i + 1) % n, first = false) run.push(p[i]);
      run.push(p[to]);
      const through = way(p[n - 1], p[1]),
        t0 = smoothStart ? through : way(run[0], run[1]),
        t1: Pt = smoothStart ? [-through[0], -through[1]] : way(run[run.length - 1], run[run.length - 2]);
      fitRun(run, t0, t1, error, curves);
    });
    const at = (q: Pt) => ({ x: q[0], y: q[1] }),
      same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
    return curves.map((c, i) => {
      const before = curves[(i + curves.length - 1) % curves.length],
        point: Livery.ShapePoint = at(c[0]);
      if (!same(c[1], c[0])) point.out = at(c[1]);
      if (!same(before[2], before[3])) point.in = at(before[2]);
      return point;
    });
  }
  /** The painted area of some panels: what is drawn on top of them and protected areas taken out. */
  async function panelShape(v: Livery.CarView, regions: Livery.Region[]): Promise<GeometryShape> {
    const { protectedRegions, over } = viewRegions(v),
      parts: GeometryShape[] = [];
    for (const r of regions) {
      let shape = await markupShape(r.markup);
      if (v.vectorSource)
        shape = await boolean(
          shape,
          await union(await Promise.all(over(r).map(x => markupShape(x.markup)))),
          'difference'
        );
      parts.push(shape);
    }
    const all = await boolean(
      await union(parts),
      await union(await Promise.all(protectedRegions.map(r => markupShape(r.markup)))),
      'difference'
    );
    // Panels side by side have a thin drawn line between them: together they are one shape.
    return regions.length > 1 ? run('offset', await run('offset', all, 1, 'miter', 2), -1, 'miter', 2) : all;
  }

  // ------------------------------------------------------------- Panels from a drawing's lines
  const inks = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
  /** Whether a colour reads as a drawn line (dark), as paper or a filled panel (light), or is not there. */
  function tone(value: string | null, other: string): 'dark' | 'light' | null {
    const v = (value ?? other).trim();
    if (!v || v === 'none' || v === 'transparent') return null;
    if (v.startsWith('url(')) return 'light';
    inks.fillStyle = '#000000';
    inks.fillStyle = v === 'currentColor' ? '#000000' : v;
    const m = /^#(..)(..)(..)/.exec(inks.fillStyle as string);
    if (!m) return 'light';
    const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4 ? 'dark' : 'light';
  }
  /**
   * Every space a drawing's lines close off, as exact outlines: open strokes, overlapping lines
   * and outlines made of several pieces all count, and gaps up to `gap` drawing units are bridged.
   * The drawing is painted as the screen does it: a light shape covers the lines under it.
   */
  async function linePanels(source: Livery.CarView, skip: string[] = [], gap = 3): Promise<GeometryShape[]> {
    let ink: GeometryShape = [],
      dark: GeometryShape[] = [],
      light: GeometryShape[] = [];
    const all: GeometryShape[] = [],
      flush = async () => {
        if (dark.length) ink = await union([ink, ...dark]);
        if (light.length) ink = await boolean(ink, await union(light), 'difference');
        dark = [];
        light = [];
      },
      // Runs of dark or light shapes go together; the order between the runs is kept.
      add = async (shape: GeometryShape, kind: 'dark' | 'light') => {
        if (!shape.length) return;
        all.push(shape);
        if (kind === 'dark') {
          if (light.length) await flush();
          dark.push(shape);
        } else {
          light.push(shape);
          // Lines drawn before this shape are covered by it.
          if (dark.length) await flush();
        }
      };
    for (const region of source.regions) {
      if (region.role === 'hidden' || skip.includes(region.id)) continue;
      const doc = readMarkup(region.markup),
        leaves = leavesOf(doc, 'path,rect,circle,ellipse,polygon,polyline,line');
      for (const el of leaves) {
        // Shading and reflections, drawn see-through, are no lines and cover none.
        const solid = (name: string) => {
          let o = Number(el.getAttribute(name) ?? 1);
          for (let n: Element | null = el; n; n = n.parentElement) o *= Number(n.getAttribute('opacity') ?? 1);
          return o >= 0.5;
        };
        const fill =
            el.localName === 'line' ? null : solid('fill-opacity') ? tone(el.getAttribute('fill'), '#000000') : null,
          stroke = solid('stroke-opacity') ? tone(el.getAttribute('stroke'), 'none') : null;
        if (fill) await add(await clipped(await outlineOf(el, ruleOf(el, 'fill-rule')), el, doc), fill);
        if (stroke) {
          const m = placeOf(el),
            scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1,
            d =
              el.localName === 'line'
                ? `M${attr(el, 'x1')} ${attr(el, 'y1')}L${attr(el, 'x2')} ${attr(el, 'y2')}`
                : el.localName === 'polyline'
                  ? elementPath(el).slice(0, -1)
                  : elementPath(el),
            // A closed outline is stroked past its start, so the corner there is drawn as well.
            lines = flatten(d, TOLERANCE / scale).map(c => {
              const n = c.length;
              return n > 4 && Math.hypot(c[0] - c[n - 2], c[1] - c[n - 1]) < 1e-6
                ? Float64Array.from([...c, c[2], c[3]])
                : /[zZ]/.test(d)
                  ? Float64Array.from([...c, c[0], c[1], c[2], c[3]])
                  : c;
            }),
            width = el.hasAttribute('stroke-width') ? attr(el, 'stroke-width') : 1;
          // Hairlines still divide panels: at least half a drawing unit wide.
          const drawn = await run('stroke', lines, Math.max(width, 0.5 / scale), 'miter', 'butt', 4, TOLERANCE / scale);
          const placed = map(drawn, (x, y) => {
            const p = m.transformPoint(new DOMPoint(x, y));
            return { x: p.x, y: p.y };
          });
          await add(await clipped(placed, el, doc), stroke);
        }
      }
    }
    await flush();
    if (!ink.length) return [];
    const reach = gap / 2 + 0.05,
      grown = await run('offset', ink, reach, 'round', 2, 24),
      // The car's outline: everything drawn, closed, with its holes filled.
      whole = await run('offset', await union(all), reach, 'round', 2, 24),
      turn = (c: Float64Array) => {
        let s = 0;
        for (let i = 0; i < c.length; i += 2) {
          const j = (i + 2) % c.length;
          s += c[i] * c[j + 1] - c[j] * c[i + 1];
        }
        return s;
      },
      outline = await union(whole.filter(c => turn(c) > 0).map(c => [c])),
      inner = await run('offset', outline, -reach, 'round', 2, 24),
      spaces = await run<GeometryShape[]>('pieces', await boolean(inner, grown, 'difference')),
      free = await boolean(inner, ink, 'difference'),
      sized: { shape: GeometryShape; area: number }[] = [];
    for (const shape of spaces) sized.push({ shape, area: await run<number>('area', shape) });
    sized.sort((a, b) => b.area - a.area);
    const out: GeometryShape[] = [];
    // Each space grows back to its lines; through a bridged gap the larger one has the say.
    let taken: GeometryShape = [];
    for (const { shape } of sized.slice(0, 2500)) {
      let back = await boolean(await run('offset', shape, reach, 'round', 2, 24), free, 'intersection');
      if (gap && taken.length) back = await boolean(back, taken, 'difference');
      const largest = back.length ? await run<GeometryShape[]>('pieces', back) : [],
        areas = await Promise.all(largest.map(p => run<number>('area', p))),
        best = largest[areas.indexOf(Math.max(...areas))],
        box = best && bounds(best);
      if (!box || Math.max(...areas) < 12 || box.w < 2 || box.h < 2) continue;
      out.push(best);
      if (gap) taken = await union([taken, best]);
    }
    return out;
  }
  /** A shape as a panel of a car: smooth curves, holes kept. */
  function regionOf(shape: GeometryShape, name: string): Livery.Region {
    const d = shape
      .map(c => {
        const p = fitContour(c, 0.06),
          r = (q: Livery.Point) => ({ x: Math.round(q.x * 1000) / 1000, y: Math.round(q.y * 1000) / 1000 });
        return p.length > 1 ? M.pathData(M.mapPathPoints(p, r)) : '';
      })
      .join(' ');
    return {
      id: M.uid(),
      name,
      role: 'body',
      recovered: true,
      // Worked out from the lines round it: nothing drawn on top is left to take out.
      contourIndex: -2,
      markup: `<path data-geometry="true" fill-rule="evenodd" d="${d}"/>`,
      bounds: bounds(shape) as Livery.Box
    };
  }

  // ----------------------------------------------------------------- The cut file
  const mm = (n: number) => String(Math.round(n * 1000) / 1000);
  const pathOf = (shape: GeometryShape, f: (x: number, y: number) => Livery.Point) =>
    shape
      .map(c => {
        let d = '';
        for (let i = 0; i < c.length; i += 2) {
          const p = f(c[i], c[i + 1]);
          d += (i ? 'L' : 'M') + mm(p.x) + ' ' + mm(p.y);
        }
        return d + 'Z';
      })
      .join('');
  // The oldest DXF every cutter reads (R12): closed polylines in mm, a layer per mask. DXF's y goes up.
  function dxf(masks: { title: string; shape: GeometryShape }[]) {
    const out: (string | number)[] = [],
      names = new Set<string>(),
      layers = masks.map(({ title }) => {
        // R12 layer names: 31 letters, digits, - and _, and each only once.
        const base =
          title
            .normalize('NFD')
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_')
            .replace(/^_|_$/g, '')
            .slice(0, 27) || 'MASK';
        let name = base;
        for (let i = 2; names.has(name); i++) name = base + '_' + i;
        names.add(name);
        return name;
      }),
      height = Math.max(
        0,
        ...masks.flatMap(m => m.shape.map(c => c.reduce((n, v, i) => (i % 2 ? Math.max(n, v) : n), 0)))
      );
    out.push(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC');
    out.push(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length);
    layers.forEach((name, i) => out.push(0, 'LAYER', 2, name, 70, 0, 62, (i % 7) + 1, 6, 'CONTINUOUS'));
    out.push(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    masks.forEach(({ shape }, i) => {
      for (const c of shape) {
        out.push(0, 'POLYLINE', 8, layers[i], 66, 1, 70, 1, 10, 0, 20, 0, 30, 0);
        for (let j = 0; j < c.length; j += 2)
          out.push(0, 'VERTEX', 8, layers[i], 10, mm(c[j]), 20, mm(height - c[j + 1]), 30, 0);
        out.push(0, 'SEQEND', 8, layers[i]);
      }
    });
    out.push(0, 'ENDSEC', 0, 'EOF');
    return out.join('\r\n') + '\r\n';
  }
  // The mask that stays on the car: its outline, windows filled, with the openings taken out.
  async function framed(frame: GeometryShape, open: GeometryShape, scale: number, thinnest: number, smallest: number) {
    const reach = 1.5 / scale,
      closed = await run('offset', await run('offset', frame, reach, 'round', 2, 32), -reach, 'round', 2, 32),
      solid = await union(
        closed
          .filter(c => {
            let turn = 0;
            for (let i = 0; i < c.length; i += 2) {
              const j = (i + 2) % c.length;
              turn += c[i] * c[j + 1] - c[j] * c[i + 1];
            }
            return turn > 0;
          })
          .map(c => [c])
      ),
      left = await boolean(solid, open, 'difference'),
      step = thinnest / 2 / scale,
      firm = left.length ? await run('offset', await run('offset', left, -step, 'miter', 4), step, 'miter', 4) : [],
      kept = [];
    for (const piece of firm.length ? await run<GeometryShape[]>('pieces', firm) : [])
      if ((await run<number>('area', piece)) * scale * scale >= smallest) kept.push(piece);
    return union(kept);
  }
  /**
   * One group per mask, at the size of the model, packed on a sheet of the given width. With a
   * frame the group is the mask itself: the car's outline with its openings, so it lines up with
   * the edge of the body. Without one it is the openings only. Shapes only: no words,
   * because a cutter would cut them. overlap (mm) grows each opening into the colour beside
   * it, so no gap shows between two colours. Threads and slivers too small to cut are left out.
   */
  async function cutFile(
    masks: GeometryMask[],
    { overlap = 0, format = 'svg', sheet = 305 }: { overlap?: number; format?: 'svg' | 'dxf'; sheet?: number } = {}
  ) {
    const SMALLEST = 0.3, // square mm
      THINNEST = 0.2, // mm
      cells = [];
    for (const mask of masks) {
      const { scale } = mask;
      if (!mask.shape.length) continue;
      // Shrinking and growing back loses what is thinner than twice the step; corners stay sharp.
      const step = THINNEST / 2 / scale,
        solid = await run('offset', await run('offset', mask.shape, -step, 'miter', 4), step, 'miter', 4),
        pieces = solid.length ? await run<GeometryShape[]>('pieces', solid) : [],
        kept = [];
      for (const piece of pieces) if ((await run<number>('area', piece)) * scale * scale >= SMALLEST) kept.push(piece);
      let shape = await union(kept);
      if (overlap && shape.length) shape = await run('offset', shape, overlap / scale, 'round', 2, 64);
      if (mask.frame && shape.length) shape = await framed(mask.frame, shape, scale, THINNEST, SMALLEST);
      const box = bounds(shape);
      if (box) cells.push({ mask, shape, box, scale });
    }
    const gap = 5,
      most = Math.max(sheet, ...cells.map(c => Math.min(c.box.w, c.box.h) * c.scale + 2 * gap)),
      placed: { title: string; shape: GeometryShape }[] = [],
      shelves: { y: number; h: number; x: number }[] = [];
    let y = gap,
      width = 0,
      body = '';
    // Rows on the sheet, the tallest masks first; a mask too wide for the sheet is turned.
    const laid = cells
      .map(c => {
        const w = c.box.w * c.scale,
          h = c.box.h * c.scale,
          turned = w + 2 * gap > most;
        return { ...c, turned, w: turned ? h : w, h: turned ? w : h };
      })
      .sort((p, q) => q.h - p.h);
    for (const { mask, shape, box, scale, turned, w: cw, h: ch } of laid) {
      let shelf = shelves.find(s => s.h >= ch && s.x + cw + gap <= most);
      if (!shelf) {
        shelves.push((shelf = { y, h: ch, x: gap }));
        y += ch + gap;
      }
      const left = shelf.x,
        top = shelf.y,
        put = (px: number, py: number) =>
          turned
            ? { x: left + (box.y + box.h - py) * scale, y: top + (px - box.x) * scale }
            : { x: left + (px - box.x) * scale, y: top + (py - box.y) * scale };
      shelf.x += cw + gap;
      placed.push({ title: mask.title, shape: map(shape, put) });
      body += `<g id="${M.escape(mask.title)}"><path fill="${mask.colour}" fill-rule="evenodd" d="${pathOf(shape, put)}"/></g>`;
      width = Math.max(width, shelf.x);
    }
    if (format === 'dxf') return { count: cells.length, text: dxf(placed) };
    const w = mm(width || 2 * gap),
      h = mm(y);
    return {
      count: cells.length,
      text: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${NS}" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">${body}</svg>\n`
    };
  }

  const GeometryAPI = {
    status,
    run,
    flatten,
    bounds,
    markupShape,
    layerShapes,
    colourAreas,
    bodyShape,
    path,
    prepareDrawing,
    preparedView,
    preparedWarp,
    fitContour,
    panelShape,
    linePanels,
    regionOf,
    trace,
    cutFile,
    area: (shape: GeometryShape) => (shape.length ? run<number>('area', shape) : Promise.resolve(0))
  };
  globalThis.Geometry = GeometryAPI;
  return GeometryAPI;
})();
