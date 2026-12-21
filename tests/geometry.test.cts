// The native geometry engine (native/, src/geometry.cts): exact areas, booleans, offsets and
// strokes, and the checks that keep a bad request from reaching the add-on.
const { test }: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const geometry: typeof import('../src/geometry.cts') = require('../src/geometry.cjs');

const square = (x: number, y: number, s: number) => [Float64Array.of(x, y, x + s, y, x + s, y + s, x, y + s)];
const area = (shape: unknown) => geometry.run('area', [shape]) as number;
const close = (a: number, b: number, tolerance = 1e-6) => assert(Math.abs(a - b) <= tolerance, `${a} ≈ ${b}`);

test('geometry: the native engine is built and says what it is', () => {
  const v = geometry.run('available') as { available: boolean; manifold: string; reason: string };
  assert.equal(v.available, true, v.reason);
  assert.equal(v.manifold, '3.5.5');
});

test('geometry: booleans are exact', () => {
  close(area(square(0, 0, 10)), 100);
  close(area(geometry.run('boolean', [square(0, 0, 10), square(5, 5, 10), 'union'])), 175);
  close(area(geometry.run('boolean', [square(0, 0, 10), square(5, 5, 10), 'difference'])), 75);
  close(area(geometry.run('boolean', [square(0, 0, 10), square(5, 5, 10), 'intersection'])), 25);
  close(area(geometry.run('union', [[square(0, 0, 10), square(20, 0, 10), square(5, 0, 10)]])), 250);
  // A hole: even-odd keeps it, as SVG's fill-rule="evenodd" draws it.
  const ring = [...square(0, 0, 10), ...square(2, 2, 6)];
  close(area(geometry.run('union', [[ring], 'evenodd'])), 64);
  assert.equal(
    (geometry.run('pieces', [geometry.run('union', [[square(0, 0, 1), square(5, 0, 1)]])]) as unknown[]).length,
    2
  );
});

test('geometry: offsets and strokes', () => {
  // A 10 mm square grown by 1 mm with sharp corners is 12 mm wide; with round corners it loses the corners.
  close(area(geometry.run('offset', [square(0, 0, 10), 1, 'miter'])), 144);
  close(area(geometry.run('offset', [square(0, 0, 10), 1, 'round', 2, 200])), 140 + Math.PI, 0.01);
  close(area(geometry.run('offset', [square(0, 0, 10), -1, 'miter'])), 64);
  // A line 10 long, 2 wide: butt ends are 20, round ends add a circle.
  close(area(geometry.run('stroke', [[Float64Array.of(0, 0, 10, 0)], 2, 'round', 'butt'])), 20);
  close(
    area(geometry.run('stroke', [[Float64Array.of(0, 0, 10, 0)], 2, 'round', 'round', 4, 0.0001])),
    20 + Math.PI,
    0.01
  );
  // A line crossing itself is one clean shape.
  const cross = geometry.run('stroke', [[Float64Array.of(0, 5, 10, 5), Float64Array.of(5, 0, 5, 10)], 2]);
  close(area(cross), 36);
});

test('geometry: bad requests are errors, never a crash', () => {
  assert.throws(() => geometry.run('boolean', [square(0, 0, 1), square(0, 0, 1), 'melt']), /Unknown option/);
  assert.throws(() => geometry.run('area', ['nope']), /list of contours/);
  assert.throws(() => geometry.run('area', [[Float64Array.of(0, 0, 1)]]), /x, y pairs/);
  assert.throws(() => geometry.run('area', [[Float64Array.of(0, 0, NaN, 1, 2, 2)]]), /not a number/);
  assert.throws(() => geometry.run('offset', [square(0, 0, 1), Infinity]), /out of range/);
  assert.throws(() => geometry.run('explode', []), /Unknown geometry operation/);
  assert.throws(() => geometry.run('area', [[new Float64Array(4_000_002)]]), /too many points/);
  // Fewer than three points is no shape: nothing, not an error.
  close(area([Float64Array.of(0, 0, 1, 1)]), 0);
});
