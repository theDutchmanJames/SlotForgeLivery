// How a paint looks on screen: its effect (metallic, candy, chrome…) and its finish (matte, satin,
// gloss), as layers painted over the plain colour. Only gradients and patterns, no filters, so
// it stays quick on cars with many panels. Prints and masks never use it.
type EffectLayers = { defs: string; overlays: string[] };
// PaintEffectsExports is the same object as window.PaintEffects; it lets type checking see its shape.
const PaintEffectsExports = (function () {
  'use strict';
  const M = window.Model;
  type Stop = [offset: number, colour: string, opacity: number];
  const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v)),
    short = (v: number) => String(Math.round(v * 1000) / 1000);
  function toHSL(hex: string): [number, number, number] {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255),
      max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      d = max - min,
      l = (max + min) / 2;
    if (!d) return [0, 0, l];
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
  }
  function fromHSL(h: number, s: number, l: number): string {
    const a = s * Math.min(l, 1 - l),
      part = (n: number) => {
        const t = (n + h / 30) % 12;
        return Math.round(255 * (l - a * Math.max(-1, Math.min(t - 3, 9 - t, 1))))
          .toString(16)
          .padStart(2, '0');
      };
    return '#' + part(0) + part(8) + part(4);
  }
  /** The colour with its hue turned and its saturation and lightness raised or lowered. Greys stay grey. */
  function shift(hex: string, hue: number, saturation: number, lightness: number): string {
    const [h, s, l] = toHSL(hex);
    return fromHSL((h + hue + 360) % 360, s < 0.04 ? s : clamp(s + saturation), clamp(l + lightness));
  }
  // The same flakes every time: a car must not sparkle differently after each change.
  function random(seed: number) {
    return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  }
  const flakeCache: Map<string, string> = new Map();
  /**
   * Flakes for one pattern tile, as one path for each colour and strength.
   * @param size The tile's width and height.
   */
  function flakes(size: number, count: number, radius: [number, number], alpha: [number, number], colours: string[]) {
    const key = JSON.stringify([size, count, radius, alpha, colours]);
    let markup = flakeCache.get(key);
    if (markup) return markup;
    const next = random(size + count),
      paths: Map<string, string> = new Map(),
      edge = radius[1] + 0.5;
    for (let i = 0; i < count; i++) {
      const x = edge + next() * (size - 2 * edge),
        y = edge + next() * (size - 2 * edge),
        r = radius[0] + next() * (radius[1] - radius[0]),
        turn = next() * 3,
        points = [0, 2.1, 4.2].map(
          a => (x + r * Math.cos(a + turn)).toFixed(1) + ' ' + (y + r * Math.sin(a + turn)).toFixed(1)
        ),
        opacity = short(alpha[0] + (Math.floor(next() * 3) / 2) * (alpha[1] - alpha[0])),
        style = `fill="${colours[Math.floor(next() * colours.length)]}" opacity="${opacity}"`;
      paths.set(style, (paths.get(style) || '') + 'M' + points.join('L') + 'Z');
    }
    markup = [...paths].map(([style, d]) => `<path ${style} d="${d}"/>`).join('');
    flakeCache.set(key, markup);
    while (flakeCache.size > 60) flakeCache.delete(flakeCache.keys().next().value as string);
    return markup;
  }
  // Fine horizontal lines that run on from tile to tile.
  function brushing(k: number) {
    const next = random(21);
    let markup = '';
    for (let i = 0; i < 70; i++) {
      const y = (next() * 39).toFixed(1),
        x = next() * 240,
        w = (60 + next() * 180).toFixed(0),
        fill = next() > 0.45 ? '#ffffff' : '#000000',
        opacity = short((0.08 + next() * 0.22) * k);
      for (const at of [x, x - 240])
        markup += `<rect x="${at.toFixed(0)}" y="${y}" width="${w}" height=".7" fill="${fill}" opacity="${opacity}"/>`;
    }
    return markup;
  }
  // A 2/2 twill: each thread goes over two and under two, one step further on every row.
  function weave(cell: number, k: number) {
    let markup = '';
    for (let x = 0; x < 4; x++)
      for (let y = 0; y < 4; y++) {
        const up = (x + y) % 4 < 2,
          thread = cell / 3;
        markup += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="${up ? '#ffffff' : '#000000'}" opacity="${short((up ? 0.2 : 0.4) * k)}"/><rect x="${short(x * cell + (up ? thread : 0))}" y="${short(y * cell + (up ? 0 : thread))}" width="${short(up ? thread : cell)}" height="${short(up ? cell : thread)}" fill="#ffffff" opacity="${short((up ? 0.16 : 0.09) * k)}"/>`;
      }
    return markup;
  }
  /**
   * The layers that give a paint its effect and finish, bottom one first.
   * @param id Starts the ids of the gradients and patterns.
   * @param b What the light falls on: the whole car, so every panel shares one reflection, or one piece of artwork.
   * @param artwork Stripes, numbers and shapes get a softer shine than the bodywork.
   */
  function layers(p: Livery.Paint, b: Livery.Box, id: string, artwork = false): EffectLayers {
    const k = clamp(p.effectStrength ?? M.EFFECT_STRENGTH, 0.1, 1),
      hex = M.colour(p.fill),
      blended = p.fillType === 'gradient' && !!p.gradient,
      overlays: string[] = [];
    let defs = '';
    const blend = (name: string, stops: Stop[], direction: 'down' | 'across' = 'down') => {
        const [x2, y2] = direction === 'down' ? [b.x, b.y + b.h] : [b.x + b.w * 0.8, b.y + b.h * 1.3];
        defs += `<linearGradient id="${id}-${name}" gradientUnits="userSpaceOnUse" x1="${b.x}" y1="${b.y}" x2="${x2}" y2="${y2}">${stops.map(([offset, colour, opacity]) => `<stop offset="${offset}" stop-color="${colour}" stop-opacity="${short(clamp(opacity))}"/>`).join('')}</linearGradient>`;
        overlays.push(`url(#${id}-${name})`);
      },
      tile = (name: string, w: number, h: number, markup: string) => {
        defs += `<pattern id="${id}-${name}" width="${w}" height="${h}" patternUnits="userSpaceOnUse">${markup}</pattern>`;
        overlays.push(`url(#${id}-${name})`);
      },
      // A lighter or darker tone of the paint. Over a gradient there is no one colour to work
      // from: plain light and shade keep its colours.
      tone = (offset: number, lightness: number, opacity: number, hue = 0, saturation = 0): Stop =>
        blended
          ? [offset, lightness < 0 ? '#000000' : '#ffffff', opacity * Math.min(0.5, Math.abs(lightness) * 1.8)]
          : [offset, shift(hex, hue, saturation, lightness), opacity],
      // Metal: light from above, darker towards the sills.
      metal = (up: number, down: number) =>
        blend('metal', [tone(0, up, 0.75 * k), tone(0.3, up, 0.55 * k), tone(0.5, 0, 0), tone(1, -down, 0.85 * k)]),
      shade = (light: number, dark: number) =>
        blend('shade', [
          [0, '#ffffff', light * k],
          [0.45, '#ffffff', 0],
          [1, '#000000', dark * k]
        ]),
      flake = (hue: number, saturation: number, lightness: number) =>
        blended ? '#ffffff' : shift(hex, hue, saturation, lightness);
    switch (p.effect) {
      case 'Metallic':
        metal(0.2, 0.22);
        tile('flakes', 60, 60, flakes(60, 90, [0.5, 1.1], [0.15 * k, 0.55 * k], ['#ffffff', '#ffffff', '#000000']));
        break;
      case 'Metal flake':
        metal(0.12, 0.22);
        tile(
          'flakes',
          90,
          90,
          flakes(
            90,
            150,
            [1, 2.6],
            [0.3 * k, k],
            [
              '#ffffff',
              flake(0, 0, 0.3),
              flake(30, 0.1, 0.25),
              flake(-30, 0.1, 0.25),
              blended ? '#000000' : flake(0, 0, -0.2)
            ]
          )
        );
        break;
      case 'Pearl': {
        // White and pale paints get the sheen of a shell; colours lean to their neighbours.
        const [, s, l] = toHSL(hex),
          pale = blended || s < 0.2 || l > 0.82,
          sheen = pale
            ? ['#8fd0f5', '#f3b4dc', '#f7dc8e']
            : [shift(hex, 45, 0.2, 0.2), shift(hex, -40, 0.25, 0.15), shift(hex, 60, 0.2, 0.05)],
          a = blended ? 0.6 : l < 0.3 && pale ? 0.45 : 1;
        blend(
          'pearl',
          [
            [0, sheen[0], 0.8 * k * a],
            [0.3, '#ffffff', 0.45 * k * a],
            [0.55, sheen[1], 0.7 * k * a],
            [0.78, '#ffffff', 0.3 * k * a],
            [1, sheen[2], 0.8 * k * a]
          ],
          'across'
        );
        tile('flakes', 60, 60, flakes(60, 60, [0.4, 0.8], [0.15 * k, 0.5 * k], ['#ffffff']));
        break;
      }
      case 'Candy':
        blend('candy', [
          tone(0, -0.2, 0.9 * k, -4, 0.2),
          tone(0.3, 0.13, 0.9 * k, 6, 0.3),
          tone(0.52, 0, blended ? 0 : 0.1),
          tone(1, -0.32, k, -8, 0.2)
        ]);
        tile('flakes', 60, 60, flakes(60, 60, [0.4, 0.9], [0.1 * k, 0.35 * k], [flake(10, 0.2, 0.3)]));
        break;
      case 'Colour shift': {
        // A grey has no hue to turn: it moves from blue through purple.
        const from = toHSL(hex)[1] < 0.12 ? '#3f7f9f' : hex;
        blend(
          'turn',
          [
            [0, hex, 0],
            [0.35, shift(from, 60, 0.1, 0.05), 0.85 * k],
            [0.68, shift(from, 125, 0.1, 0.05), 0.95 * k],
            [1, shift(from, 175, 0.1, 0), k]
          ],
          'across'
        );
        shade(0.3, 0.4);
        tile('flakes', 60, 60, flakes(60, 60, [0.4, 0.9], [0.1 * k, 0.4 * k], ['#ffffff']));
        break;
      }
      case 'Chrome': {
        // Sky, a sharp horizon and the ground, in the colour of the paint.
        const [h, s] = toHSL(hex),
          tint = (grey: string) =>
            s < 0.15 || blended ? grey : fromHSL(h, Math.min(1, s * 0.9), toHSL(grey)[2] * 0.86),
          a = (0.6 + 0.35 * k) * (blended ? 0.65 : 1);
        blend(
          'chrome',
          (
            [
              [0, '#f8fcff'],
              [0.2, '#a9bfcd'],
              [0.4, '#ffffff'],
              [0.49, '#dfe8ee'],
              [0.51, '#20272d'],
              [0.66, '#66727a'],
              [0.85, '#d5dbdf'],
              [1, '#8e989f']
            ] as [number, string][]
          ).map(([offset, grey]): Stop => [offset, tint(grey), a])
        );
        break;
      }
      case 'Brushed metal':
        metal(0.16, 0.16);
        tile('brushed', 240, 40, brushing(k));
        break;
      case 'Carbon fibre':
        tile('weave', 20, 20, weave(5, k));
        shade(0.22, 0.35);
        break;
      case 'Fluorescent':
        blend(
          'fluorescent',
          blended
            ? [
                [0, '#ffffff', 0.1 * k],
                [0.5, '#ffffff', 0.35 * k],
                [1, '#ffffff', 0]
              ]
            : [
                [0, shift(hex, 2, 1, 0.03), 1],
                [0.5, shift(hex, 5, 1, 0.12 * k), 1],
                [1, shift(hex, 0, 1, 0), 1]
              ]
        );
        break;
    }
    // Chrome is its own reflection: a second one over it only dulls it.
    if (p.finish === 'Matte')
      blend('matte', [
        [0, '#ffffff', 0.1 * k],
        [1, '#ffffff', 0.03 * k]
      ]);
    else if (p.effect !== 'Chrome') {
      if (p.finish === 'Satin' || artwork) {
        const a = p.finish === 'Satin' ? 0.7 : 1;
        blend('shine', [
          [0, '#ffffff', 0.1 * k * a],
          [0.32, '#ffffff', 0.34 * k * a],
          [0.6, '#ffffff', 0],
          [1, '#000000', 0.2 * k * a]
        ]);
      } else
        blend('shine', [
          [0, '#ffffff', 0.45 * k],
          [0.12, '#ffffff', 0.12 * k],
          [0.4, '#ffffff', 0.02],
          [0.47, '#ffffff', 0.16 * k],
          [0.55, '#ffffff', 0.55 * k],
          [0.565, '#ffffff', 0.03],
          [0.75, '#000000', 0],
          [1, '#000000', 0.26 * k]
        ]);
    }
    return { defs, overlays };
  }
  let swatchId = 0;
  /**
   * A small sample of a paint, for the effect buttons.
   */
  function swatch(p: Livery.Paint): string {
    const id = 'swatch-' + ++swatchId,
      box = { x: 0, y: 0, w: 60, h: 34 },
      made = layers(p, box, id);
    return `<svg viewBox="0 0 60 34" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>${made.defs}</defs>${[M.colour(p.fill), ...made.overlays].map(fill => `<rect width="60" height="34" fill="${fill}"/>`).join('')}</svg>`;
  }
  const PaintEffectsAPI = { layers, swatch };
  globalThis.PaintEffects = PaintEffectsAPI;
  return PaintEffectsAPI;
})();
