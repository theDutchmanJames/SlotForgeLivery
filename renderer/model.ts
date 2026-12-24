// ModelExports is the same object as the module on window; it lets other files see its type.
const ModelExports = (function (root: typeof globalThis & { DecalArtwork?: Livery.DecalArtworkApi; Model?: unknown }) {
  'use strict';
  // Typed as plain strings: the app keeps view names in string variables (currentView).
  const VIEWS = ['front', 'top', 'left', 'right', 'rear', 'angled'];
  const LABELS: Record<Livery.ViewName, string> = {
    front: 'Front',
    top: 'Top',
    left: 'Left',
    right: 'Right',
    rear: 'Rear',
    angled: 'Angled'
  };
  const FINISHES = ['Matte', 'Satin', 'Gloss'];
  const PART_LABELS = ['Bodywork', 'Windows', 'Lights', 'Wheels', 'Tyres', 'Trim', 'Interior', 'Chassis'];
  // Part names: the suggested ones above, or the user's own (Bonnet, Doors…), up to 40 characters.
  const partLabel = (value: unknown) => {
    return typeof value === 'string'
      ? value
          .replace(/[\u0000-\u001f\u007f]/g, '')
          .trim()
          .slice(0, 40)
      : '';
  };
  const EFFECTS = [
    'Solid',
    'Metallic',
    'Metal flake',
    'Pearl',
    'Candy',
    'Colour shift',
    'Chrome',
    'Brushed metal',
    'Carbon fibre',
    'Fluorescent'
  ];
  // How strongly an effect and finish show, 0.1 to 1, when a paint does not say.
  const EFFECT_STRENGTH = 0.6;
  const uid = () => globalThis.crypto.randomUUID();
  /**
   * A deep copy through JSON.
   */
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  // An independent copy for undo snapshots. Unlike clone(), strings are not
  // re-created: large embedded images, fonts and outlines stay shared between
  // the project and every snapshot (strings are immutable, so this is safe).
  // Undefined object values are dropped and non-finite numbers become null,
  // exactly as with clone().
  function snapshotCopy<T>(value: T): T {
    if (Array.isArray(value))
      return value.map(v => (v === undefined || typeof v === 'function' ? null : snapshotCopy(v))) as T;
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value)) {
        const v = (value as Record<string, unknown>)[key];
        if (v !== undefined && typeof v !== 'function') out[key] = snapshotCopy(v);
      }
      return out as T;
    }
    return typeof value === 'number' && !Number.isFinite(value) ? (null as T) : value;
  }
  const escape = (value: unknown) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<string, string>)[c]
    );
  /**
   * A #rrggbb colour, or the fallback.
   */
  const colour = (v: string, fallback: string = '#f28a35'): string => (/^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
  /**
   * A finite number clamped to min..max, or the fallback.
   */
  const number = (v: unknown, fallback: number = 0, min: number = -10000, max: number = 10000): number =>
    Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Number(v))) : fallback;
  const BUILTIN_FONTS = ['Arial', 'Impact', 'Georgia', 'Verdana', 'Courier New'];
  /**
   * @param value An embedded font from an imported file, checked here.
   */
  function validateFontData(value: any): Livery.FontData {
    if (
      !value ||
      !/^sf-font-[a-f0-9]{64}$/.test(value.family) ||
      typeof value.src !== 'string' ||
      value.src.length > 14 * 1024 * 1024 ||
      !/^data:font\/(ttf|otf|woff|woff2);base64,[A-Za-z0-9+/]+={0,2}$/.test(value.src)
    )
      throw new Error('Invalid embedded font.');
    return { name: name(value.name, 'Imported font'), family: value.family, src: value.src };
  }
  const angle = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) % 360 : 0);
  const name = (v: unknown, fallback: string = 'Untitled') => String(v || fallback).slice(0, 180);
  function defaultGradient(fill: string = '#f28a35'): Livery.Gradient {
    return {
      angle: 0,
      strength: 1,
      scope: 'view',
      stops: [
        { offset: 0, colour: colour(fill) },
        { offset: 1, colour: '#ffffff' }
      ]
    };
  }
  /**
   * @param g A gradient from an imported file or the inspector, checked here.
   */
  function validateGradient(g: any): Livery.Gradient {
    if (!g || !Array.isArray(g.stops) || g.stops.length < 2 || g.stops.length > 8)
      throw new Error('A gradient needs between 2 and 8 colour stops.');
    return {
      angle: number(g.angle, 0, 0, 360),
      strength: number(g.strength, 1, 0, 1),
      scope: ['view', 'label', 'area'].includes(g.scope) ? g.scope : 'view',
      stops: g.stops
        .map((s: any) => ({ offset: number(s.offset, 0, 0, 1), colour: colour(s.colour, '#ffffff') }))
        .sort((a: Livery.GradientStop, b: Livery.GradientStop) => a.offset - b.offset)
    };
  }
  function fillSettings(item: {
    fillType?: unknown;
    gradient?: unknown;
    effectStrength?: unknown;
  }): Livery.FillSettings {
    const result: Livery.FillSettings = {};
    if (item.fillType !== undefined) result.fillType = item.fillType === 'gradient' ? 'gradient' : 'solid';
    if (item.gradient) result.gradient = validateGradient(item.gradient);
    if (item.effectStrength !== undefined) result.effectStrength = number(item.effectStrength, EFFECT_STRENGTH, 0.1, 1);
    return result;
  }
  /**
   * The paint of p, or of r (a region or layer) painted on p.
   */
  function paintOf(p: Livery.Paintable, r?: Livery.Paintable): Livery.Paint {
    return {
      fill: r?.colour || p.base || p.fill || '#ffffff',
      fillType: r?.fillType || (r?.colour ? 'solid' : p.fillType || 'solid'),
      gradient: r?.gradient || p.gradient,
      finish: r?.finish || p.finish || 'Gloss',
      effect: r?.effect || p.effect || 'Solid',
      effectStrength: r?.effectStrength ?? p.effectStrength ?? EFFECT_STRENGTH
    };
  }
  // Outlines sit behind the fill (paint-order stroke), so `outlineWidth` is the
  // visible width outside the shape edge, in artwork units.
  const OUTLINE_KINDS = ['rect', 'ellipse', 'polygon', 'text'] as (string | undefined)[];
  // Team colours: a short list of distinct hex colours saved with a design.
  const PALETTE_SIZE = 12;
  function validatePalette(list: unknown): string[] {
    if (!Array.isArray(list)) return [];
    return [...new Set(list.filter(c => /^#[0-9a-f]{6}$/i.test(c)).map(c => c.toLowerCase()))].slice(0, PALETTE_SIZE);
  }
  // Entries: one livery, many cars (race number, driver, team; an optional number colour).
  const TEXT_FIELDS = ['number', 'driver', 'team'];
  function validateEntries(list: unknown): Livery.Entry[] {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 200).map(x => {
      const entry: Livery.Entry = {
        id: typeof x?.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(x.id) ? x.id : uid(),
        number: String(x?.number ?? '')
          .replace(/[\u0000-\u001f]/g, '')
          .trim()
          .slice(0, 12),
        driver: String(x?.driver ?? '')
          .replace(/[\u0000-\u001f]/g, '')
          .trim()
          .slice(0, 80),
        team: String(x?.team ?? '')
          .replace(/[\u0000-\u001f]/g, '')
          .trim()
          .slice(0, 80)
      };
      if (/^#[0-9a-f]{6}$/i.test(x?.numberColour || '')) entry.numberColour = x.numberColour.toLowerCase();
      return entry;
    });
  }
  // Livery colours: the named colours of a design (Gulf blue, Race white…), each with an
  // optional real paint. Everything painted in a colour's exact hex uses it. Up to PALETTE_SIZE.
  function validateLiveryColours(list: unknown): Livery.LiveryColour[] {
    if (!Array.isArray(list)) return [];
    const seen = new Set(),
      out = [] as Livery.LiveryColour[];
    for (const c of list) {
      const hex = typeof c?.hex === 'string' && /^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex.toLowerCase() : null;
      if (!hex || seen.has(hex) || out.length >= PALETTE_SIZE) continue;
      seen.add(hex);
      const entry: Livery.LiveryColour = {
        name: name(String(c.name || '').trim(), 'Colour ' + (out.length + 1)).slice(0, 40),
        hex
      };
      if (paintRef(c.ref)) entry.ref = paintRef(c.ref);
      out.push(entry);
    }
    return out;
  }
  function outlineValues(item: {
    kind?: string;
    outlineWidth?: unknown;
    outlineColour?: string;
  }): Partial<Livery.OutlineValues> {
    const width = OUTLINE_KINDS.includes(item?.kind) ? number(item.outlineWidth, 0, 0, 500) : 0;
    return width > 0 ? { outlineWidth: width, outlineColour: colour(item.outlineColour as string, '#ffffff') } : {};
  }
  // Real-world scale: each view can record how wide the car is on the real
  // shell, in mm. That gives millimetres per artboard unit for the view.
  /**
   * Where the car sits on the artboard in a view: its bounds, or the standard car
   * box for a view saved without them. Always a new object, safe to change.
   */
  function viewBounds(view?: Livery.CarView | null): Livery.Box {
    const b = view?.bounds;
    return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : { x: 50, y: 50, w: 900, h: 500 };
  }
  function mmPerUnit(view?: Livery.CarView): number | null {
    const mm = Number(view?.realWidthMm),
      w = Number(view?.bounds?.w);
    return mm > 0 && w > 0 ? mm / w : null;
  }
  // A paint product reference, e.g. "Tamiya TS-8 Italian Red".
  function paintRef(value: unknown): string | undefined {
    const text = String(value || '')
      .replace(/[\u0000-\u001f]/g, ' ')
      .trim()
      .slice(0, 120);
    return text || undefined;
  }
  // Hard drop shadow: an offset copy of the shape (and its outline) behind it.
  function shadowValues(item: {
    kind?: string;
    shadowX?: unknown;
    shadowY?: unknown;
    shadowColour?: string;
  }): Partial<Livery.ShadowValues> {
    if (!OUTLINE_KINDS.includes(item?.kind)) return {};
    const x = number(item.shadowX, 0, -200, 200),
      y = number(item.shadowY, 0, -200, 200);
    return x || y ? { shadowX: x, shadowY: y, shadowColour: colour(item.shadowColour as string, '#000000') } : {};
  }
  // Text: 'stretch' fits letters to the box; 'space' keeps letter shapes and
  // spreads the spacing. Bend arches the baseline (-1 dips, +1 arches up).
  function textValues(item: { kind?: string; textFit?: unknown; textBend?: unknown }): Livery.TextValues {
    if (item?.kind !== 'text') return {};
    const out = {} as Livery.TextValues,
      bend = number(item.textBend, 0, -1, 1);
    if (item.textFit === 'space') out.textFit = 'space';
    if (bend) out.textBend = bend;
    return out;
  }
  // A detached style snapshot: geometry, content, visibility and grouping never enter it.
  /**
   * @param item A layer, a region (with its project) or a project.
   */
  function appearanceOf(item: Livery.Paintable, project: Livery.Paintable | null = null): Livery.Appearance {
    const result: Livery.Appearance = {};
    if (!['image', 'vector'].includes(item.kind as string)) {
      const paint = project ? paintOf(project, item) : paintOf(item);
      result.paint = {
        fill: paint.fill,
        fillType: paint.fillType,
        finish: paint.finish,
        effect: paint.effect,
        effectStrength: paint.effectStrength
      };
      if (paint.gradient) result.paint.gradient = clone(paint.gradient);
    }
    if (item.kind) result.opacity = item.opacity ?? 1;
    if (item.kind === 'line') result.line = clone(lineStyle(item as Livery.Layer));
    if (OUTLINE_KINDS.includes(item.kind)) {
      result.outline = outlineValues(item);
      result.shadow = shadowValues(item);
    }
    if (item.kind === 'text') result.text = textValues(item);
    if (item.kind === 'text') {
      result.font = item.font || 'Arial';
      if (item.fontData) result.fontData = clone(item.fontData);
    }
    return result;
  }
  /**
   * Paints item with a copied appearance. mode says what item is: a layer, a
   * region ('panel', painted through colour) or a project ('base').
   */
  function applyAppearance(
    item: Livery.Paintable,
    appearance: Livery.Appearance,
    mode: 'layer' | 'panel' | 'base' = 'layer'
  ): Livery.Paintable {
    if (appearance.paint && !['image', 'vector'].includes(item.kind as string)) {
      const p = clone(appearance.paint);
      item[mode === 'panel' ? 'colour' : mode === 'base' ? 'base' : 'fill'] = p.fill;
      item.fillType = p.fillType;
      item.finish = p.finish;
      item.effect = p.effect;
      item.effectStrength = p.effectStrength;
      delete item.gradient;
      if (p.gradient) item.gradient = p.gradient;
    }
    if (mode === 'layer' && appearance.opacity !== undefined) item.opacity = appearance.opacity;
    if (item.kind === 'line' && appearance.line) setLineStyle(item as Livery.Layer, appearance.line);
    if (mode === 'layer' && OUTLINE_KINDS.includes(item.kind) && appearance.outline) {
      delete item.outlineWidth;
      delete item.outlineColour;
      Object.assign(item, appearance.outline);
    }
    if (mode === 'layer' && OUTLINE_KINDS.includes(item.kind) && appearance.shadow) {
      delete item.shadowX;
      delete item.shadowY;
      delete item.shadowColour;
      Object.assign(item, appearance.shadow);
    }
    if (mode === 'layer' && item.kind === 'text' && appearance.text) {
      delete item.textFit;
      delete item.textBend;
      Object.assign(item, appearance.text);
    }
    if (item.kind === 'text' && appearance.font) {
      item.font = appearance.font;
      delete item.fontData;
      if (appearance.fontData) item.fontData = clone(appearance.fontData);
    }
    return item;
  }
  /**
   * @param t 0 gives a, 1 gives b.
   */
  function mixColour(a: string, b: string, t: number): string {
    const channel = (s: string, i: number) => parseInt(colour(s).slice(i, i + 2), 16);
    return (
      '#' +
      [1, 3, 5]
        .map(i =>
          Math.round(channel(a, i) * (1 - t) + channel(b, i) * t)
            .toString(16)
            .padStart(2, '0')
        )
        .join('')
    );
  }
  function emptyStore() {
    return {
      schema: 1,
      templates: [] as Livery.Template[],
      liveries: [] as Livery.SavedLivery[],
      assets: [] as Livery.Asset[],
      fonts: [] as Livery.FontAsset[],
      projects: [] as Livery.Project[],
      /** The id of the open project. */
      current: null as string | null
    };
  }
  // "Club GT · Livery 3": the lowest number not yet used by an existing name.
  function nextLiveryName(carName: unknown, existingNames: unknown[] = []): string {
    const base = name(carName, 'Car') + ' · Livery ',
      used = new Set(
        existingNames.map(n => (String(n).startsWith(base) ? Number(String(n).slice(base.length)) : 0)).filter(Boolean)
      );
    let n = 1;
    while (used.has(n)) n++;
    return base + n;
  }
  function newProject(template: Livery.Template, title?: unknown): Livery.Project {
    return {
      id: uid(),
      name: name(title, template.name + ' · New livery'),
      template: clone(template),
      base: '#ffffff',
      finish: 'Gloss',
      effect: 'Solid',
      views: Object.fromEntries(VIEWS.map(k => [k, [] as Livery.Layer[]])) as Livery.ViewLayers,
      notes: '',
      paints: '',
      updated: new Date().toISOString()
    };
  }
  function layer(kind: Livery.LayerKind, props: Livery.LayerProps = {}): Livery.Layer {
    return {
      id: uid(),
      kind,
      name:
        kind === 'text'
          ? 'Race number'
          : kind === 'image'
            ? 'Image decal'
            : kind === 'polygon'
              ? 'Custom shape'
              : kind === 'ellipse'
                ? 'Roundel'
                : kind === 'line'
                  ? 'Racing stripe'
                  : 'Colour shape',
      x: 350,
      y: 240,
      w: 200,
      h: 90,
      rotation: 0,
      fill: '#f28a35',
      finish: 'Gloss',
      effect: 'Solid',
      opacity: 1,
      visible: true,
      ...(kind === 'line' ? { h: 12, lineStripes: [{ width: 12 }], lineGap: 4, lineCap: 'butt' } : {}),
      ...props
    } as Livery.Layer;
  }
  /**
   * @param item A layer from an imported file or the clipboard, checked here.
   */
  function validateLayer(item: any): Livery.Layer {
    if (!item || !['rect', 'ellipse', 'polygon', 'text', 'image', 'vector', 'line'].includes(item.kind))
      throw new Error('Unsupported artwork in package.');
    const out = layer(item.kind, {
      id: uid(),
      name: name(item.name),
      x: number(item.x),
      y: number(item.y),
      w: number(item.w, 100, item.kind === 'vector' ? 0.01 : 2, 10000),
      h: number(item.h, 50, item.kind === 'vector' ? 0.01 : item.kind === 'line' ? 0.5 : 2, 10000),
      rotation: angle(item.rotation),
      fill: colour(item.fill),
      opacity: number(item.opacity, 1, 0, 1),
      visible: item.visible !== false,
      finish: FINISHES.includes(item.finish) ? item.finish : 'Gloss',
      effect: EFFECTS.includes(item.effect) ? item.effect : 'Solid'
    });
    if (item.kind === 'line') {
      if (!Array.isArray(item.lineStripes) || item.lineStripes.length < 1 || item.lineStripes.length > 5)
        throw new Error('A line needs between 1 and 5 stripes.');
      out.lineStripes = item.lineStripes.map((s: any) => ({
        width: number(s?.width, 12, 0.000001, 10000),
        ...(s?.colour ? { colour: colour(s.colour) } : {})
      }));
      out.lineGap = number(item.lineGap, 4, 0, 10000);
      out.lineCap = item.lineCap === 'round' ? 'round' : 'butt';
    }
    if (item.kind === 'text') {
      out.text = String(item.text || '27').slice(0, 500);
      // Entry fields: the text follows the race number, driver or team of the shown entry.
      if (TEXT_FIELDS.includes(item.textFrom)) out.textFrom = item.textFrom;
      if (item.textFrom === 'number' && /^#[0-9a-f]{6}$/i.test(item.fieldFill || ''))
        out.fieldFill = item.fieldFill.toLowerCase();
      out.font = BUILTIN_FONTS.includes(item.font) ? item.font : 'Arial';
      if (item.fontData) {
        out.fontData = validateFontData(item.fontData);
        out.font = out.fontData.family;
      }
    }
    if (item.kind === 'image') {
      if (!validImage(item.src)) throw new Error('Image must be an embedded PNG, JPEG or WebP.');
      out.src = item.src;
    }
    if (item.kind === 'vector') {
      if (!root.DecalArtwork) throw Error('Vector artwork validation is unavailable.');
      out.svg = root.DecalArtwork.sanitize(item.svg).svg;
      if (item.crop) {
        root.DecalArtwork.dimensions(out.svg, item.crop);
        out.crop = { x: item.crop.x, y: item.crop.y, w: item.crop.w, h: item.crop.h };
      }
    }
    if (item.kind === 'polygon' || (item.kind === 'line' && item.points)) {
      if (
        !Array.isArray(item.points) ||
        item.points.length < (item.kind === 'line' ? 2 : 3) ||
        item.points.length > 2000
      )
        throw new Error('Invalid custom shape.');
      out.points = item.points.map((p: any) => {
        const n: Livery.ShapePoint = { x: number(p.x, 0, -10, 10), y: number(p.y, 0, -10, 10) };
        for (const side of ['in', 'out'] as const)
          if (p[side]) n[side] = { x: number(p[side].x, 0, -10, 10), y: number(p[side].y, 0, -10, 10) };
        if (n.in || n.out) n.smooth = p.smooth === true;
        return n;
      });
    }
    // Kept in step with the same layer on another side (the pair).
    if (typeof item.pairLink === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(item.pairLink)) {
      out.pairLink = item.pairLink;
      out.pairMode = item.pairMode === 'same' ? 'same' : 'mirror';
    }
    if (typeof item.groupId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(item.groupId)) {
      out.groupId = item.groupId;
      out.groupName = name(item.groupName, 'Grouped artwork');
      out.groupHidden = item.groupHidden === true;
    }
    Object.assign(out, fitValues(item), pinchValues(item));
    Object.assign(out, fillSettings(item), outlineValues(item), shadowValues(item), textValues(item));
    if (paintRef(item.paintRef)) out.paintRef = paintRef(item.paintRef);
    if (item.locked === true) out.locked = true;
    if (item.affine !== undefined) {
      if (
        !Array.isArray(item.affine) ||
        item.affine.length !== 4 ||
        !item.affine.every((v: any) => Number.isFinite(v) && Math.abs(v) <= 100) ||
        Math.abs(item.affine[0] * item.affine[3] - item.affine[1] * item.affine[2]) < 1e-6
      )
        throw new Error('Invalid artwork transform.');
      out.affine = [...item.affine];
    }
    if (item.projective !== undefined) {
      if (
        !Array.isArray(item.projective) ||
        item.projective.length !== 9 ||
        !item.projective.every((v: any) => Number.isFinite(v) && Math.abs(v) < 1e8) ||
        Math.abs(determinant(item.projective)) < 1e-12
      )
        throw new Error('Invalid perspective transform.');
      out.projective = [...item.projective];
    }
    if (out.groupId && item.groupPose)
      out.groupPose = {
        ...fitValues(item.groupPose),
        ...pinchValues(item.groupPose),
        x: number(item.groupPose.x),
        y: number(item.groupPose.y),
        w: number(item.groupPose.w, 100, 1, 10000),
        h: number(item.groupPose.h, 100, 1, 10000)
      };
    if (out.projective) {
      const m = homogeneous(layerMatrix(out)),
        b = layerLocalBounds(out),
        points = [
          { x: b.x, y: b.y },
          { x: b.x + b.w, y: b.y },
          { x: b.x + b.w, y: b.y + b.h },
          { x: b.x, y: b.y + b.h }
        ],
        den = points.map(p => m[6] * p.x + m[7] * p.y + m[8]);
      if (
        (!den.every(n => n > 1e-8) && !den.every(n => n < -1e-8)) ||
        points.some(p => {
          const q = transformPoint(m, p);
          return !Number.isFinite(q.x) || !Number.isFinite(q.y) || Math.abs(q.x) > 1e8 || Math.abs(q.y) > 1e8;
        })
      )
        throw new Error('Perspective extends beyond its usable range.');
    }
    return out;
  }
  /**
   * @param l A line (racing stripe) layer.
   */
  function lineStyle(l: Livery.Layer): Livery.LineStyle {
    const stripes = l.lineStripes || [{ width: 12 }],
      gap = l.lineGap ?? 4,
      total = stripes.reduce((sum, s) => sum + s.width, 0) + gap * (stripes.length - 1),
      scale = l.points ? 1 : l.h / Math.max(0.5, total);
    return {
      stripes: stripes.map(s => ({ ...s, width: s.width * scale })),
      gap: gap * scale,
      cap: l.lineCap || 'butt'
    };
  }
  function setLineStyle(l: Livery.Layer, style: Livery.LineStyle) {
    const h = style.stripes.reduce((sum, s) => sum + s.width, 0) + style.gap * (style.stripes.length - 1);
    if (!l.points) {
      l.y += (l.h - h) / 2;
      l.h = h;
    }
    l.lineStripes = clone(style.stripes);
    l.lineGap = style.gap;
    l.lineCap = style.cap;
  }
  function lineFromEndpoints(a: Livery.Point, b: Livery.Point, props: Partial<Livery.Layer> = {}): Livery.Layer {
    const l = layer('line', props),
      dx = b.x - a.x,
      dy = b.y - a.y;
    l.w = Math.max(2, Math.hypot(dx, dy));
    l.x = (a.x + b.x) / 2 - l.w / 2;
    l.y = (a.y + b.y) / 2 - l.h / 2;
    l.rotation = (Math.atan2(dy, dx) * 180) / Math.PI;
    return l;
  }
  function pinchValues(v: { pinchX?: unknown; pinchY?: unknown } = {}): Livery.PinchValues {
    return { pinchX: number(v.pinchX, 0, -0.8, 0.8), pinchY: number(v.pinchY, 0, -0.8, 0.8) };
  }
  /**
   * @returns The 3 by 3 form.
   */
  function homogeneous(m: Livery.Matrix): Livery.Matrix {
    return m.length === 9 ? m : [m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1];
  }
  /**
   * @param m A 3 by 3 matrix.
   */
  function determinant(m: Livery.Matrix): number {
    return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  }
  /**
   * @param m A 3 by 3 matrix.
   */
  function inverseMatrix(m: Livery.Matrix): Livery.Matrix {
    const d = determinant(m);
    return [
      (m[4] * m[8] - m[5] * m[7]) / d,
      (m[2] * m[7] - m[1] * m[8]) / d,
      (m[1] * m[5] - m[2] * m[4]) / d,
      (m[5] * m[6] - m[3] * m[8]) / d,
      (m[0] * m[8] - m[2] * m[6]) / d,
      (m[2] * m[3] - m[0] * m[5]) / d,
      (m[3] * m[7] - m[4] * m[6]) / d,
      (m[1] * m[6] - m[0] * m[7]) / d,
      (m[0] * m[4] - m[1] * m[3]) / d
    ];
  }
  function pinchMatrix(v: { pinchX?: unknown; pinchY?: unknown }, b: Livery.Box): Livery.Matrix {
    const { pinchX: x, pinchY: y } = pinchValues(v);
    if (!x && !y) return [1, 0, 0, 1, 0, 0];
    const taper = (p: number) => {
        const a = Math.abs(p),
          m = [1, 0, 0, a / 2, 1 - a, 0, a, 0, 1 - a];
        return p < 0 ? matrixMultiply([-1, 0, 0, 1, 1, 0], matrixMultiply(m, [-1, 0, 0, 1, 1, 0])) : m;
      },
      swap = [0, 1, 1, 0, 0, 0];
    let m = x ? taper(x) : [1, 0, 0, 1, 0, 0];
    if (y) m = matrixMultiply(matrixMultiply(swap, matrixMultiply(taper(y), swap)), m);
    return matrixMultiply(
      [b.w, 0, 0, b.h, b.x, b.y],
      matrixMultiply(m, [1 / b.w, 0, 0, 1 / b.h, -b.x / b.w, -b.y / b.h])
    );
  }
  function lineThickness(l: Livery.Layer): number {
    const s = lineStyle(l);
    return s.stripes.reduce((n, a) => n + a.width, 0) + s.gap * (s.stripes.length - 1);
  }
  function layerLocalBounds(l: Livery.Layer): Livery.Box {
    if ((l.kind === 'line' || l.kind === 'polygon') && l.points) {
      const b = pathBounds(mapPathPoints(l.points, p => ({ x: p.x * l.w, y: p.y * l.h }))),
        pad = l.kind === 'line' ? lineThickness(l) / 2 : 0;
      return { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad };
    }
    return { x: 0, y: 0, w: l.w, h: l.h };
  }
  /** The box of everything a layer paints, before its place and warp: its outline and shadow reach outside it. */
  function layerPaintedBounds(l: Livery.Layer): Livery.Box {
    const b = layerLocalBounds(l),
      edge = outlineValues(l).outlineWidth || 0,
      { shadowX = 0, shadowY = 0 } = shadowValues(l);
    if (!edge && !shadowX && !shadowY) return b;
    return {
      x: b.x - edge + Math.min(0, shadowX),
      y: b.y - edge + Math.min(0, shadowY),
      w: b.w + 2 * edge + Math.abs(shadowX),
      h: b.h + 2 * edge + Math.abs(shadowY)
    };
  }
  function lineFromPoints(points: Livery.ShapePoint[], props: Partial<Livery.Layer> = {}): Livery.Layer {
    const b = pathBounds(points);
    return layer('line', {
      ...props,
      ...b,
      points: mapPathPoints(points, p => ({ x: (p.x - b.x) / b.w, y: (p.y - b.y) / b.h })),
      rotation: 0
    });
  }
  // Flatten the centre path finely enough for smooth parallel offset strokes.
  function lineSamples(l: Livery.Layer): Livery.Point[] {
    // Only called for lines with points.
    const points = mapPathPoints(l.points as Livery.ShapePoint[], p => ({ x: p.x * l.w, y: p.y * l.h })),
      out = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        c = a.out || a,
        d = b.in || b;
      const length =
          Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(d.x - c.x, d.y - c.y) + Math.hypot(b.x - d.x, b.y - d.y),
        steps = a.out || b.in ? Math.min(200, Math.max(12, Math.ceil(length / 3))) : 1;
      for (let j = 1; j <= steps; j++) {
        const t = j / steps,
          u = 1 - t;
        const p = {
          x: u * u * u * a.x + 3 * u * u * t * c.x + 3 * u * t * t * d.x + t * t * t * b.x,
          y: u * u * u * a.y + 3 * u * u * t * c.y + 3 * u * t * t * d.y + t * t * t * b.y
        };
        const last = out.at(-1) as Livery.Point;
        if (Math.hypot(p.x - last.x, p.y - last.y) > 0.0001) out.push(p);
      }
    }
    return out;
  }
  /**
   * @returns SVG path data.
   */
  function offsetPath(points: Livery.Point[], offset: number): string {
    if (!offset) return pathData(points, false);
    return pathData(
      points.map((p, i) => {
        const prev = points[Math.max(0, i - 1)],
          next = points[Math.min(points.length - 1, i + 1)],
          normal = (a: Livery.Point, b: Livery.Point) => {
            const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            return { x: -(b.y - a.y) / n, y: (b.x - a.x) / n };
          },
          a = normal(i ? prev : p, i ? p : next),
          b = normal(i < points.length - 1 ? p : prev, i < points.length - 1 ? next : p),
          den = Math.max(0.25, 1 + a.x * b.x + a.y * b.y);
        return { x: p.x + (offset * (a.x + b.x)) / den, y: p.y + (offset * (a.y + b.y)) / den };
      }),
      false
    );
  }
  function validImage(src: unknown): boolean {
    return (
      typeof src === 'string' && src.length <= 16e6 && /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(src)
    );
  }
  /**
   * @param value Panel paints from an imported file, checked here.
   */
  function validatePanelPaints(value: any): Partial<Record<Livery.ViewName, Livery.PanelPaint[]>> {
    const result: Partial<Record<Livery.ViewName, Livery.PanelPaint[]>> = {};
    if (!value) return result;
    for (const k of VIEWS as Livery.ViewName[]) {
      if (value[k] !== undefined && !Array.isArray(value[k])) throw new Error('Invalid labelled paint layers.');
      if ((value[k] || []).length > 3500) throw new Error('Too many labelled paint layers.');
      result[k] = (value[k] || []).map((r: any) => ({
        label: partLabel(r.label),
        colour: colour(r.colour, '#ffffff'),
        finish: FINISHES.includes(r.finish) ? r.finish : 'Gloss',
        effect: EFFECTS.includes(r.effect) ? r.effect : 'Solid',
        visible: r.visible !== false,
        ...fillSettings(r)
      }));
    }
    return result;
  }
  function liveryFromProject(p: Livery.Project, title?: unknown): Livery.SavedLivery {
    return {
      id: uid(),
      name: name(title, p.name),
      base: p.base,
      finish: p.finish,
      effect: p.effect,
      ...fillSettings(p),
      palette: validatePalette(p.palette),
      ...(p.liveryColours ? { liveryColours: validateLiveryColours(p.liveryColours) } : {}),
      ...(p.entries?.length ? { entries: validateEntries(p.entries) } : {}),
      views: clone(p.views),
      panelPaints: Object.fromEntries(
        Object.entries(p.template.views).map(([k, v]) => [
          k,
          v.regions
            .filter(r => r.role === 'body')
            .map(r => ({
              label: r.partLabel || '',
              colour: r.colour || p.base,
              finish: r.finish || p.finish,
              effect: r.effect || p.effect,
              visible: r.paintVisible !== false,
              ...fillSettings(paintOf(p, r))
            }))
        ])
      ) as Livery.SavedLivery['panelPaints'],
      bounds: Object.fromEntries(
        Object.entries(p.template.views).map(([k, v]) => [k, viewBounds(v)])
      ) as Livery.SavedLivery['bounds'],
      parts: Object.fromEntries(
        Object.entries(p.template.views).map(([k, v]) => [k, partBoxes(v)])
      ) as Livery.SavedLivery['parts'],
      notes: p.notes,
      paints: p.paints,
      updated: new Date().toISOString()
    };
  }
  /**
   * The box round each named part of a view: every panel with the same part name together, and
   * panels with a name of their own (Bonnet, Roof). Numbered names, such as "Panel 3", say nothing.
   */
  function partBoxes(v?: Livery.CarView): Record<string, Livery.Box> {
    const out: Record<string, Livery.Box> = {};
    for (const r of v?.regions || []) {
      if (r.role !== 'body' || !r.bounds) continue;
      const own = /\d\s*$/.test(r.name || '') ? '' : partLabel(r.name);
      for (const label of new Set([r.partLabel, own])) {
        if (!label) continue;
        const b = r.bounds,
          o = Object.hasOwn(out, label) ? out[label] : null;
        out[label] = boundsOfPoints([
          { x: b.x, y: b.y },
          { x: b.x + b.w, y: b.y + b.h },
          ...(o
            ? [
                { x: o.x, y: o.y },
                { x: o.x + o.w, y: o.y + o.h }
              ]
            : [])
        ]);
      }
    }
    return out;
  }
  /** Part boxes from a file, checked: names as on a car, numbers in range. */
  function validateParts(value: unknown): Livery.SavedLivery['parts'] {
    const out: Record<string, Record<string, Livery.Box>> = {};
    if (!value || typeof value !== 'object') return undefined;
    for (const k of VIEWS as Livery.ViewName[]) {
      const boxes = (value as Record<string, unknown>)[k];
      if (!boxes || typeof boxes !== 'object') continue;
      out[k] = {};
      for (const [label, b] of Object.entries(boxes as Record<string, Partial<Livery.Box>>).slice(0, 500)) {
        const clean = partLabel(label);
        if (clean && b && [b.x, b.y, b.w, b.h].every(n => Number.isFinite(n)))
          out[k][clean] = { x: number(b.x), y: number(b.y), w: number(b.w, 1, 1, 10000), h: number(b.h, 1, 1, 10000) };
      }
    }
    return out as Livery.SavedLivery['parts'];
  }
  /**
   * How a piece of artwork moves with the part it is on: null when it is not on one part, or the
   * other car has no part of that name. shrink keeps it within a smaller part.
   */
  function followPart(
    box: Livery.Box,
    from: Record<string, Livery.Box> | undefined,
    to: Record<string, Livery.Box>,
    sx: number,
    sy: number
  ): { x: number; y: number; shrink: number } | null {
    const x = box.x + box.w / 2,
      y = box.y + box.h / 2,
      on = Object.entries(from || {})
        .filter(
          ([label, b]) =>
            Object.hasOwn(to, label) &&
            x >= b.x &&
            x <= b.x + b.w &&
            y >= b.y &&
            y <= b.y + b.h &&
            // A stripe over several parts belongs to the whole car.
            box.w <= b.w * 1.15 &&
            box.h <= b.h * 1.15
        )
        .sort(([, a], [, b]) => a.w * a.h - b.w * b.h)[0];
    if (!on) return null;
    const [label, a] = on,
      b = to[label];
    return {
      x: b.x + ((x - a.x) / Math.max(1, a.w)) * b.w,
      y: b.y + ((y - a.y) / Math.max(1, a.h)) * b.h,
      shrink: Math.min(1, b.w / Math.max(1, a.w * sx), b.h / Math.max(1, a.h * sy))
    };
  }
  /**
   * @param parts Artwork on a named part follows the part with that name on the other car.
   * @returns A copy of project wearing the livery.
   */
  function applyLivery(project: Livery.Project, livery: Livery.SavedLivery, parts = true): Livery.Project {
    const result = clone(project);
    result.base = colour(livery.base, '#ffffff');
    result.finish = livery.finish;
    result.effect = livery.effect;
    result.notes = livery.notes || '';
    result.paints = livery.paints || '';
    if (livery.palette?.length) result.palette = validatePalette(livery.palette);
    if (livery.liveryColours?.length) result.liveryColours = validateLiveryColours(livery.liveryColours);
    if (livery.entries?.length) result.entries = validateEntries(livery.entries);
    delete result.fillType;
    delete result.gradient;
    delete result.effectStrength;
    Object.assign(result, fillSettings(livery));
    for (const k of VIEWS as Livery.ViewName[]) {
      const from = livery.bounds?.[k] || { x: 0, y: 0, w: 1000, h: 600 },
        to = result.template.views[k]?.bounds || from;
      const sx = to.w / Math.max(1, from.w),
        sy = to.h / Math.max(1, from.h),
        target = parts ? partBoxes(result.template.views[k]) : {},
        baked = (livery.views[k] || []).map(l => bakeGroupPose(clone(l))),
        // A group moves as one: a number stays on its board.
        units = new Map<string, Livery.Layer[]>();
      for (const n of baked) {
        const unit = n.groupId || n.id;
        units.set(unit, [...(units.get(unit) || []), n]);
      }
      const follows = new Map(
        [...units].map(([unit, items]) => {
          const box = artworkBounds(items);
          return [unit, { box, part: parts ? followPart(box, livery.parts?.[k], target, sx, sy) : null }] as const;
        })
      );
      result.views[k] = baked.map(n => {
        const { box, part } = follows.get(n.groupId || n.id) as {
            box: Livery.Box;
            part: ReturnType<typeof followPart>;
          },
          shrink = part?.shrink ?? 1;
        n.id = uid();
        const cx = part
            ? part.x + (n.x + n.w / 2 - box.x - box.w / 2) * sx * shrink
            : to.x + (n.x + n.w / 2 - from.x) * sx,
          cy = part ? part.y + (n.y + n.h / 2 - box.y - box.h / 2) * sy * shrink : to.y + (n.y + n.h / 2 - from.y) * sy;
        const preserve = ['text', 'image', 'vector', 'ellipse'].includes(n.kind);
        n.w = n.w * (preserve ? Math.min(sx, sy) : sx) * shrink;
        n.h = n.h * (preserve ? Math.min(sx, sy) : sy) * shrink;
        n.x = cx - n.w / 2;
        n.y = cy - n.h / 2;
        if (n.kind === 'line' && n.points) {
          const scale = Math.min(sx, sy) * shrink;
          // Validated lines always have stripes and a gap.
          n.lineStripes = n.lineStripes.map(s => ({
            ...s,
            width: s.width * scale
          }));
          n.lineGap = n.lineGap * scale;
        }
        return n;
      });
      const counts: Map<string, number> = new Map();
      for (const r of result.template.views[k]?.regions || []) {
        if (r.role !== 'body') continue;
        delete r.colour;
        delete r.finish;
        delete r.effect;
        delete r.fillType;
        delete r.gradient;
        delete r.effectStrength;
        r.paintVisible = true;
        const label = r.partLabel || '',
          matches = (livery.panelPaints?.[k] || []).filter(p => p.label === label),
          i = counts.get(label) || 0;
        counts.set(label, i + 1);
        const paint = matches[i] || matches[0];
        if (paint) {
          r.colour = colour(paint.colour, '#ffffff');
          r.finish = paint.finish;
          r.effect = paint.effect;
          r.paintVisible = paint.visible !== false;
          Object.assign(r, fillSettings(paint));
        }
      }
    }
    return result;
  }
  /**
   * @param c The centre.
   * @param angle In degrees.
   */
  function rotatedPoint(p: Livery.Point, c: Livery.Point, angle: number): Livery.Point {
    const a = (angle * Math.PI) / 180;
    return {
      x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a),
      y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a)
    };
  }
  function boundsOfPoints(points: Livery.Point[]): Livery.Box {
    const xs = points.map(p => p.x),
      ys = points.map(p => p.y);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    return { x, y, w: Math.max(2, Math.max(...xs) - x), h: Math.max(2, Math.max(...ys) - y) };
  }
  function fitValues(
    v: { skewX?: unknown; skewY?: unknown; scaleX?: unknown; scaleY?: unknown } = {}
  ): Livery.FitValues {
    return {
      skewX: number(v.skewX, 0, -60, 60),
      skewY: number(v.skewY, 0, -60, 60),
      scaleX: number(v.scaleX, 1, 0.25, 1.5),
      scaleY: number(v.scaleY, 1, 0.25, 1.5)
    };
  }
  // SVG affine matrices: [a,b,c,d,e,f]. One transform drives rendering and all editing handles.
  function matrixMultiply(a: Livery.Matrix, b: Livery.Matrix): Livery.Matrix {
    if (a.length === 9 || b.length === 9) {
      a = homogeneous(a);
      b = homogeneous(b);
      return Array.from({ length: 9 }, (_, i) =>
        [0, 1, 2].reduce((sum, k) => sum + a[Math.floor(i / 3) * 3 + k] * b[k * 3 + (i % 3)], 0)
      );
    }
    return [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5]
    ];
  }
  function transformPoint(m: Livery.Matrix, p: Livery.Point): Livery.Point {
    if (m.length === 9) {
      const d = m[6] * p.x + m[7] * p.y + m[8];
      return { x: (m[0] * p.x + m[1] * p.y + m[2]) / d, y: (m[3] * p.x + m[4] * p.y + m[5]) / d };
    }
    return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
  }
  function inversePoint(m: Livery.Matrix, p: Livery.Point): Livery.Point {
    if (m.length === 9) return transformPoint(inverseMatrix(m), p);
    const det = m[0] * m[3] - m[1] * m[2],
      x = p.x - m[4],
      y = p.y - m[5];
    return { x: (m[3] * x - m[2] * y) / det, y: (-m[1] * x + m[0] * y) / det };
  }
  function fitMatrix(v: { skewX?: unknown; skewY?: unknown; scaleX?: unknown; scaleY?: unknown }): Livery.Matrix {
    const f = fitValues(v),
      x = Math.tan((f.skewX * Math.PI) / 180),
      y = Math.tan((f.skewY * Math.PI) / 180);
    return [(1 + x * y) * f.scaleX, y * f.scaleX, x * f.scaleY, f.scaleY, 0, 0];
  }
  function groupMatrix(l: Livery.Layer): Livery.Matrix {
    const p = l.groupPose;
    if (!p) return [1, 0, 0, 1, 0, 0];
    const m = fitMatrix(p);
    m[4] = p.x - m[0] * p.x - m[2] * p.y;
    m[5] = p.y - m[1] * p.x - m[3] * p.y;
    return matrixMultiply(
      m,
      pinchMatrix(p, { x: p.x - (p.w || 100) / 2, y: p.y - (p.h || 100) / 2, w: p.w || 100, h: p.h || 100 })
    );
  }
  function layerMatrix(l: Livery.Layer): Livery.Matrix {
    const a = ((l.rotation || 0) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a),
      base = l.affine ? [...l.affine, 0, 0] : [1, 0, 0, 1, 0, 0];
    let m = matrixMultiply([c, s, -s, c, 0, 0], matrixMultiply(fitMatrix(l), base));
    m[4] = l.x + l.w / 2 - (m[0] * l.w) / 2 - (m[2] * l.h) / 2;
    m[5] = l.y + l.h / 2 - (m[1] * l.w) / 2 - (m[3] * l.h) / 2;
    if (l.projective)
      m = matrixMultiply(
        m,
        matrixMultiply([l.w, 0, 0, l.h, 0, 0], matrixMultiply(l.projective, [1 / l.w, 0, 0, 1 / l.h, 0, 0]))
      );
    m = matrixMultiply(m, pinchMatrix(l, layerLocalBounds(l)));
    return matrixMultiply(groupMatrix(l), m);
  }
  function layerCorners(l: Livery.Layer): Livery.Point[] {
    const m = layerMatrix(l),
      b = layerLocalBounds(l);
    return [
      { x: b.x, y: b.y },
      { x: b.x + b.w, y: b.y },
      { x: b.x + b.w, y: b.y + b.h },
      { x: b.x, y: b.y + b.h }
    ].map(p => transformPoint(m, p));
  }
  function artworkBounds(items: Livery.Layer[]): Livery.Box {
    return boundsOfPoints(items.flatMap(layerCorners));
  }
  // Moves that align or distribute boxes. `boxes` are unit bounds; `target` is
  // the box to align to. Returns one {dx, dy} per box, in input order.
  const ALIGN_MODES = ['left', 'centre', 'right', 'top', 'middle', 'bottom', 'across', 'down'];
  // Mirror every layer of one side onto the opposite side, fitted from the
  // source car bounds to the destination car bounds. Groups stay groups.
  // With mirror false the layers keep their placement and shape (only fitted).
  function mirrorView(
    list: Livery.Layer[],
    from: Livery.Box,
    to: Livery.Box = from,
    mirror: boolean = true
  ): Livery.Layer[] {
    const sx = to.w / Math.max(1, from.w),
      sy = to.h / Math.max(1, from.h),
      groups = new Map() as Map<string, string>,
      shift = 2 * (from.x + from.w / 2) - 1000;
    return list.map(l => {
      const n = mirror ? mirrorLayer(l) : { ...bakeGroupPose(clone(l)), id: uid() };
      if (mirror) n.x += shift;
      const cx = to.x + (n.x + n.w / 2 - from.x) * sx,
        cy = to.y + (n.y + n.h / 2 - from.y) * sy,
        preserve = ['text', 'image', 'vector', 'ellipse'].includes(n.kind);
      n.w *= preserve ? Math.sqrt(sx * sy) : sx;
      n.h *= preserve ? Math.sqrt(sx * sy) : sy;
      n.x = cx - n.w / 2;
      n.y = cy - n.h / 2;
      if (n.kind === 'line') {
        const scale = Math.sqrt(sx * sy);
        // Validated lines always have stripes and a gap.
        n.lineStripes = n.lineStripes.map(s => ({ ...s, width: s.width * scale }));
        n.lineGap = n.lineGap * scale;
      }
      if (n.shadowX && mirror) n.shadowX = -n.shadowX;
      if (n.groupId) {
        if (!groups.has(n.groupId)) groups.set(n.groupId, uid());
        n.groupId = groups.get(n.groupId);
      }
      return n;
    });
  }
  // Smart snapping for a moving box: the closest of its left/centre/right
  // (top/middle/bottom) edges within `threshold` of a target line wins.
  function smartSnap(
    box: Livery.Box,
    targets: { x?: number[]; y?: number[] },
    threshold: number
  ): { dx: number; dy: number; x: number | null; y: number | null } {
    const pick = (edges: number[], lines: number[]) => {
      let best: { delta: number; line: number } | null = null;
      for (const line of lines)
        for (const edge of edges) {
          const d = line - edge;
          if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, line };
        }
      return best;
    };
    const x = pick([box.x, box.x + box.w / 2, box.x + box.w], targets.x || []),
      y = pick([box.y, box.y + box.h / 2, box.y + box.h], targets.y || []);
    return { dx: x?.delta || 0, dy: y?.delta || 0, x: x?.line ?? null, y: y?.line ?? null };
  }
  // Guides per view: up to 40 vertical (x) and horizontal (y) lines.
  /**
   * @param guides Guides from an imported file, checked here.
   */
  function validateGuides(guides: any): Partial<Record<Livery.ViewName, Livery.Guides>> {
    const out: Partial<Record<Livery.ViewName, Livery.Guides>> = {};
    for (const k of VIEWS as Livery.ViewName[]) {
      const g = guides?.[k];
      if (!g) continue;
      const list = (v: unknown) =>
        Array.isArray(v)
          ? v
              .filter(Number.isFinite)
              .map(n => number(n, 0, -5000, 5000))
              .slice(0, 40)
          : [];
      const x = list(g.x),
        y = list(g.y);
      if (x.length || y.length) out[k] = { x, y };
    }
    return out;
  }
  /**
   * @param mode One of ALIGN_MODES.
   */
  function alignmentMoves(boxes: Livery.Box[], mode: string, target: Livery.Box): { dx: number; dy: number }[] {
    if (!ALIGN_MODES.includes(mode)) throw Error('Unknown alignment.');
    const moves = boxes.map(() => ({ dx: 0, dy: 0 }));
    if (mode === 'across' || mode === 'down') {
      if (boxes.length < 3) return moves;
      const [pos, size, delta] = (mode === 'across' ? ['x', 'w', 'dx'] : ['y', 'h', 'dy']) as [
        'x' | 'y',
        'w' | 'h',
        'dx' | 'dy'
      ];
      const order = boxes
        .map((_box, i) => i)
        .sort((a, b) => boxes[a][pos] + boxes[a][size] / 2 - (boxes[b][pos] + boxes[b][size] / 2));
      const first = boxes[order[0]],
        last = boxes[order.at(-1) as number],
        span = last[pos] + last[size] - first[pos],
        gap = (span - order.reduce((sum, i) => sum + boxes[i][size], 0)) / (order.length - 1);
      let at = first[pos];
      for (const i of order) {
        moves[i][delta] = at - boxes[i][pos];
        at += boxes[i][size] + gap;
      }
      return moves;
    }
    return boxes.map(b => ({
      dx:
        mode === 'left'
          ? target.x - b.x
          : mode === 'centre'
            ? target.x + target.w / 2 - (b.x + b.w / 2)
            : mode === 'right'
              ? target.x + target.w - (b.x + b.w)
              : 0,
      dy:
        mode === 'top'
          ? target.y - b.y
          : mode === 'middle'
            ? target.y + target.h / 2 - (b.y + b.h / 2)
            : mode === 'bottom'
              ? target.y + target.h - (b.y + b.h)
              : 0
    }));
  }
  /**
   * Folds a layer's group fitting into the layer itself (changes and returns l).
   */
  function bakeGroupPose(l: Livery.Layer): Livery.Layer {
    if (!l.groupPose) return l;
    const m = layerMatrix(l);
    if (m.length === 9) {
      const b = artworkBounds([l]);
      l.x = b.x + b.w / 2 - l.w / 2;
      l.y = b.y + b.h / 2 - l.h / 2;
      l.projective = matrixMultiply(
        [1 / l.w, 0, 0, 1 / l.h, -l.x / l.w, -l.y / l.h],
        matrixMultiply(m, [l.w, 0, 0, l.h, 0, 0])
      );
      delete l.affine;
      delete l.groupPose;
      l.rotation = 0;
      Object.assign(l, fitValues(), pinchValues());
      return l;
    }
    const c = transformPoint(m, { x: l.w / 2, y: l.h / 2 });
    l.x = c.x - l.w / 2;
    l.y = c.y - l.h / 2;
    l.affine = m.slice(0, 4);
    l.rotation = 0;
    Object.assign(l, fitValues());
    delete l.groupPose;
    return l;
  }
  function translateLayer(l: Livery.Layer, dx: number, dy: number, wholeGroup: boolean = false) {
    if (l.groupPose && !wholeGroup) {
      const g = groupMatrix(l),
        center = { x: l.x + l.w / 2, y: l.y + l.h / 2 },
        world = transformPoint(g, center),
        after = inversePoint(g, { x: world.x + dx, y: world.y + dy }),
        delta = { x: after.x - center.x, y: after.y - center.y };
      l.x += delta.x;
      l.y += delta.y;
    } else {
      l.x += dx;
      l.y += dy;
      if (l.groupPose) {
        l.groupPose.x += dx;
        l.groupPose.y += dy;
      }
    }
  }
  function resizeLayer(l: Livery.Layer, original: Livery.Layer, w: number, h: number) {
    const corner = transformPoint(layerMatrix(original), { x: 0, y: 0 }),
      target = inversePoint(groupMatrix(original), corner);
    l.w = w;
    l.h = h;
    const current = transformPoint(layerMatrix({ ...l, groupPose: undefined }), { x: 0, y: 0 });
    l.x += target.x - current.x;
    l.y += target.y - current.y;
  }
  /**
   * @returns Scaled copies.
   */
  function scaleArtwork(items: Livery.Layer[], factor: number, anchor?: Livery.Point | null): Livery.Layer[] {
    if (!items.length || !Number.isFinite(factor) || factor <= 0) throw Error('Choose a positive scale.');
    const b = artworkBounds(items),
      a = anchor || { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const copies = items.map(original => {
      const l = clone(original);
      l.x = a.x + (l.x - a.x) * factor;
      l.y = a.y + (l.y - a.y) * factor;
      l.w *= factor;
      l.h *= factor;
      if (l.kind === 'line') {
        // Validated lines always have stripes and a gap.
        l.lineStripes = l.lineStripes.map(s => ({
          ...s,
          width: s.width * factor
        }));
        l.lineGap = l.lineGap * factor;
      }
      if (l.outlineWidth) l.outlineWidth *= factor;
      if (l.shadowX) l.shadowX *= factor;
      if (l.shadowY) l.shadowY *= factor;
      if (l.groupPose) {
        l.groupPose.x = a.x + (l.groupPose.x - a.x) * factor;
        l.groupPose.y = a.y + (l.groupPose.y - a.y) * factor;
        l.groupPose.w *= factor;
        l.groupPose.h *= factor;
        if (
          l.groupPose.w < 1 ||
          l.groupPose.h < 1 ||
          l.groupPose.w > 10000 ||
          l.groupPose.h > 10000 ||
          Math.abs(l.groupPose.x) > 10000 ||
          Math.abs(l.groupPose.y) > 10000
        )
          throw Error('This scale exceeds the group fitting limits.');
      }
      if (
        ![l.x, l.y, l.w, l.h].every(Number.isFinite) ||
        l.w < (l.kind === 'vector' ? 0.01 : 2) ||
        l.h < (l.kind === 'vector' ? 0.01 : l.kind === 'line' ? 0.5 : 2) ||
        l.w > 10000 ||
        l.h > 10000 ||
        Math.abs(l.x) > 10000 ||
        Math.abs(l.y) > 10000
      )
        throw Error('This scale would make an element too small or too large.');
      return l;
    });
    return copies;
  }
  function groupAsset(items: Livery.Layer[], title?: unknown): Livery.Asset {
    if (!items.length || items.length > 250) throw new Error('Select between 1 and 250 artwork elements.');
    const copies = items.map(l => bakeGroupPose(clone(l))),
      b = artworkBounds(copies);
    return {
      id: uid(),
      name: name(title, 'Grouped artwork'),
      type: 'group',
      layers: copies.map(n => {
        n.id = uid();
        n.x -= b.x;
        n.y -= b.y;
        delete n.groupId;
        delete n.groupName;
        delete n.groupHidden;
        return n;
      })
    };
  }
  /**
   * @param asset A group asset.
   */
  function placeGroup(asset: Livery.Asset, cx: number = 500, cy: number = 300): Livery.Layer[] {
    // A group asset always has layers.
    const layers = asset.layers as Livery.Layer[],
      b = artworkBounds(layers),
      groupId = uid();
    return layers.map(l => ({
      ...clone(l),
      id: uid(),
      groupId,
      groupName: asset.name,
      groupHidden: false,
      x: l.x + cx - b.x - b.w / 2,
      y: l.y + cy - b.y - b.h / 2
    }));
  }
  function mapPathPoints(
    points: Livery.ShapePoint[],
    transform: (p: Livery.Point) => Livery.Point
  ): Livery.ShapePoint[] {
    return points.map(p => {
      const n = { ...p, ...transform(p) };
      for (const side of ['in', 'out'] as const) if (p[side]) n[side] = transform(p[side]);
      return n;
    });
  }
  function pathBounds(points: Livery.ShapePoint[]): Livery.Box {
    return boundsOfPoints(points.flatMap(p => [p, ...(p.in ? [p.in] : []), ...(p.out ? [p.out] : [])]));
  }
  /**
   * @returns SVG path data.
   */
  function pathData(points: Livery.ShapePoint[], closed: boolean = true): string {
    if (!points.length) return '';
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length + (closed ? 1 : 0); i++) {
      const a = points[i - 1],
        b = points[i % points.length],
        c = a.out || a,
        f = b.in || b;
      d += a.out || b.in ? ` C ${c.x} ${c.y} ${f.x} ${f.y} ${b.x} ${b.y}` : ` L ${b.x} ${b.y}`;
    }
    return d + (closed ? ' Z' : '');
  }
  function shapeFromPoints(points: Livery.ShapePoint[], props: Partial<Livery.Layer> = {}): Livery.Layer {
    const b = pathBounds(points);
    return layer('polygon', {
      ...b,
      points: mapPathPoints(points, p => ({ x: (p.x - b.x) / b.w, y: (p.y - b.y) / b.h })),
      ...props
    });
  }
  /**
   * @returns A mirrored copy.
   */
  function mirrorLayer(l: Livery.Layer): Livery.Layer {
    const n = bakeGroupPose(clone(l));
    n.id = uid();
    n.x = 1000 - n.x - n.w;
    if (!['image', 'vector', 'text'].includes(l.kind)) {
      n.rotation = -n.rotation;
      n.skewX = -(n.skewX || 0);
      n.skewY = -(n.skewY || 0);
      n.pinchX = -(n.pinchX || 0);
      if (n.projective) {
        const flip = [-1, 0, 0, 1, 1, 0];
        n.projective = matrixMultiply(flip, matrixMultiply(n.projective, flip));
      }
      if (n.affine) {
        n.affine[1] *= -1;
        n.affine[2] *= -1;
      }
      if (n.points) {
        n.points = mapPathPoints(n.points, p => ({ x: 1 - p.x, y: p.y }));
        if (n.kind === 'line') n.lineStripes.reverse();
      }
    }
    return n;
  }
  // The array is back-to-front. Groups move as units; a child can be reordered within its group.
  /**
   * @param ids The chosen layers.
   * @param action front, back, forward, backward or drop.
   * @param targetKey For drop: the unit to drop next to.
   * @param side For drop: 'above' or below.
   * @param scope A group id to reorder within.
   */
  function reorderArtwork(
    items: Livery.Layer[],
    ids: Iterable<string>,
    action: string,
    targetKey: string | null = null,
    side: string = 'above',
    scope: string | null = null
  ): Livery.Layer[] {
    const chosen = new Set(ids),
      source = scope ? items.filter(l => l.groupId === scope) : items;
    const units = [] as { key: string; items: Livery.Layer[] }[],
      seen = new Set();
    for (const l of [...source].reverse()) {
      const key = !scope && l.groupId ? 'group:' + l.groupId : l.id;
      if (seen.has(key)) continue;
      seen.add(key);
      units.unshift({ key, items: !scope && l.groupId ? source.filter(a => a.groupId === l.groupId) : [l] });
    }
    const selected = (u: { key: string; items: Livery.Layer[] }) => u.items.some(l => chosen.has(l.id));
    let result = [...units];
    if (action === 'front' || action === 'back') {
      const moved = units.filter(selected),
        rest = units.filter(u => !selected(u));
      result = action === 'front' ? [...rest, ...moved] : [...moved, ...rest];
    }
    if (action === 'forward') {
      for (let i = result.length - 2; i >= 0; i--)
        if (selected(result[i]) && !selected(result[i + 1])) [result[i], result[i + 1]] = [result[i + 1], result[i]];
    }
    if (action === 'backward') {
      for (let i = 1; i < result.length; i++)
        if (selected(result[i]) && !selected(result[i - 1])) [result[i], result[i - 1]] = [result[i - 1], result[i]];
    }
    if (action === 'drop') {
      const target = units.find(u => u.key === targetKey);
      if (!target || selected(target)) return items;
      const moved = units.filter(selected),
        rest = units.filter(u => !selected(u)),
        index = rest.findIndex(u => u.key === targetKey) + (side === 'above' ? 1 : 0);
      rest.splice(index, 0, ...moved);
      result = rest;
    }
    if (!units.some(selected)) return items;
    const ordered = result.flatMap(u => u.items);
    if (!scope) return ordered;
    let index = 0;
    return items.map(l => (l.groupId === scope ? ordered[index++] : l));
  }
  const API = {
    BUILTIN_FONTS,
    validateFontData,
    VIEWS,
    LABELS,
    PART_LABELS,
    partLabel,
    FINISHES,
    EFFECTS,
    uid,
    clone,
    snapshotCopy,
    escape,
    colour,
    number,
    angle,
    name,
    emptyStore,
    newProject,
    layer,
    validateLayer,
    OUTLINE_KINDS,
    mmPerUnit,
    viewBounds,
    paintRef,
    shadowValues,
    textValues,
    mirrorView,
    smartSnap,
    validateGuides,
    nextLiveryName,
    PALETTE_SIZE,
    validateLiveryColours,
    validateEntries,
    TEXT_FIELDS,
    validatePalette,
    ALIGN_MODES,
    alignmentMoves,
    outlineValues,
    validatePanelPaints,
    validImage,
    liveryFromProject,
    partBoxes,
    validateParts,
    applyLivery,
    rotatedPoint,
    boundsOfPoints,
    artworkBounds,
    groupAsset,
    placeGroup,
    mapPathPoints,
    pathBounds,
    pathData,
    shapeFromPoints,
    mirrorLayer,
    fitValues,
    fitMatrix,
    matrixMultiply,
    transformPoint,
    inversePoint,
    groupMatrix,
    layerMatrix,
    layerCorners,
    bakeGroupPose,
    translateLayer,
    resizeLayer,
    scaleArtwork,
    defaultGradient,
    validateGradient,
    fillSettings,
    EFFECT_STRENGTH,
    paintOf,
    mixColour,
    lineStyle,
    setLineStyle,
    lineFromEndpoints,
    pinchValues,
    pinchMatrix,
    homogeneous,
    inverseMatrix,
    layerLocalBounds,
    layerPaintedBounds,
    lineThickness,
    lineFromPoints,
    lineSamples,
    offsetPath,
    reorderArtwork,
    appearanceOf,
    applyAppearance
  };
  if (typeof module !== 'undefined') module.exports = API;
  else root.Model = API;
  return API;
})(globalThis);
