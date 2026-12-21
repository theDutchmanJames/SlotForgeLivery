// Livery's exact 2D geometry: the native add-on (native/, Manifold's CrossSection and Clipper2),
// loaded once in the main process and offered to the window as desktop.geometry(op, ...args).
// Every request is checked here before it reaches the add-on: wrong shapes are an error, never a
// crash. Without the add-on (a development copy that has not run npm run native) each call says
// so, and the window falls back to what it did before.
import path = require('node:path');
import fs = require('node:fs');

type Contours = Float64Array[];
type Native = {
  boolean(a: Contours, b: Contours, op: string, fillA?: string, fillB?: string): Contours;
  union(shapes: Contours[], fill?: string): Contours;
  offset(a: Contours, delta: number, join?: string, miterLimit?: number, segments?: number, fill?: string): Contours;
  stroke(
    lines: Contours,
    width: number,
    join?: string,
    end?: string,
    miterLimit?: number,
    tolerance?: number
  ): Contours;
  area(a: Contours, fill?: string): number;
  simplify(a: Contours, epsilon: number, fill?: string): Contours;
  pieces(a: Contours, fill?: string): Contours[];
  version(): { addon: string; manifold: string; clipper2: string };
};

// A packaged app keeps the add-on outside its archive (resources/native); a development copy
// uses the one npm run native built for this computer.
function candidates(resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath) {
  const root = path.join(__dirname, '..'),
    list = [path.join(root, 'native', 'bin', process.platform + '-' + process.arch, 'livery_native.node')];
  if (resources) list.unshift(path.join(resources, 'native', 'livery_native.node'));
  return list;
}

let native: Native | null = null,
  failure = '';
function load(): Native | null {
  if (native || failure) return native;
  const file = candidates().find(f => fs.existsSync(f));
  if (!file) {
    failure = 'The exact geometry engine is not built. Run npm run native.';
    return null;
  }
  try {
    native = require(file) as Native;
  } catch (error) {
    failure = 'The exact geometry engine could not start: ' + (error as Error).message;
  }
  return native;
}

// Limits that keep one request to what a livery needs, so a mistake cannot freeze the app.
const MAX_POINTS = 2_000_000,
  FILLS = ['nonzero', 'evenodd', 'positive', 'negative'],
  JOINS = ['round', 'miter', 'square', 'bevel'],
  ENDS = ['butt', 'round', 'square'];

function contours(value: unknown, what: string, count = { points: 0 }): Contours {
  if (!Array.isArray(value)) throw new TypeError(what + ' must be a list of contours.');
  return value.map(c => {
    const flat = c instanceof Float64Array ? c : Array.isArray(c) ? Float64Array.from(c as number[]) : null;
    if (!flat || flat.length % 2) throw new TypeError(what + ': each contour is x, y pairs.');
    count.points += flat.length / 2;
    if (count.points > MAX_POINTS) throw new RangeError(what + ' has too many points.');
    if (!flat.every(Number.isFinite)) throw new RangeError(what + ' has a point that is not a number.');
    return flat;
  });
}
const pick = (value: unknown, allowed: string[], fallback: string) => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || !allowed.includes(value)) throw new TypeError('Unknown option: ' + String(value));
  return value;
};
const number = (value: unknown, fallback: number, min = -1e9, max = 1e9) => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new RangeError('A number is out of range.');
  return value;
};

/** Runs one request. Throws a readable error for bad input or when the engine is missing. */
function run(op: unknown, args: unknown[] = []): unknown {
  const engine = load();
  if (op === 'available') return { available: !!engine, reason: engine ? '' : failure, ...(engine?.version() || {}) };
  if (!engine) throw new Error(failure);
  const [a, b, c, d, e, f] = Array.isArray(args) ? args : [];
  switch (op) {
    case 'boolean':
      return engine.boolean(
        contours(a, 'The first shape'),
        contours(b, 'The second shape'),
        pick(c, ['union', 'difference', 'intersection'], ''),
        pick(d, FILLS, 'nonzero'),
        pick(e, FILLS, 'nonzero')
      );
    case 'union': {
      if (!Array.isArray(a) || a.length > 10_000) throw new TypeError('union takes a list of shapes.');
      const count = { points: 0 };
      return engine.union(
        a.map(s => contours(s, 'A shape', count)),
        pick(b, FILLS, 'nonzero')
      );
    }
    case 'offset':
      return engine.offset(
        contours(a, 'The shape'),
        number(b, 0),
        pick(c, JOINS, 'round'),
        number(d, 2, 1, 100),
        Math.round(number(e, 0, 0, 1000)),
        pick(f, FILLS, 'nonzero')
      );
    case 'stroke':
      return engine.stroke(
        contours(a, 'The line'),
        number(b, 1, 0),
        pick(c, JOINS, 'round'),
        pick(d, ENDS, 'butt'),
        number(e, 4, 1, 100),
        number(f, 0.01, 1e-6, 1e6)
      );
    case 'area':
      return engine.area(contours(a, 'The shape'), pick(b, FILLS, 'nonzero'));
    case 'simplify':
      return engine.simplify(contours(a, 'The shape'), number(b, 1e-6, 0), pick(c, FILLS, 'nonzero'));
    case 'pieces':
      return engine.pieces(contours(a, 'The shape'), pick(b, FILLS, 'nonzero'));
    default:
      throw new TypeError('Unknown geometry operation: ' + String(op));
  }
}

export { run, candidates };
