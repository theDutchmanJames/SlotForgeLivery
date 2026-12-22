const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  { spawnSync }: typeof import('node:child_process') = require('node:child_process');
const { tidyList, sweep }: import('../tests/tidy.cts').Exports = require('../tests/tidy.cts');
const dist = path.resolve(
  process.env.LIVERY_PACKAGE_DIR ||
    path.join('dist', `v${(require('../package.json') as typeof import('../package.json')).version}`)
);
const candidates =
  process.platform === 'win32'
    ? ['win-unpacked/SlotForge Livery.exe']
    : process.platform === 'darwin'
      ? [
          'mac-arm64/SlotForge Livery.app/Contents/MacOS/SlotForge Livery',
          'mac/SlotForge Livery.app/Contents/MacOS/SlotForge Livery'
        ]
      : ['linux-unpacked/slotforge-livery', 'linux-arm64-unpacked/slotforge-livery'];
const executable = candidates.map(p => path.join(dist, p)).find(p => fs.existsSync(p));
assert(executable, 'Native unpacked application exists');
for (const test of ['decal-import.cts', 'decal-placement.cts']) {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'tests', test)], {
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, ELECTRON_BINARY: executable, PAINTSHOP_PACKAGED: '1', LIVERY_TIDY_LIST: tidyList },
    timeout: 120000
  });
  sweep();
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
