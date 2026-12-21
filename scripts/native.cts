// npm run native: builds Livery's native geometry add-on (native/) with cmake-js and puts it in
// native/bin/<platform>-<arch>/, where the desktop app, its packaging and the tests look for it.
// Needs CMake and a C++ compiler (Windows: Visual Studio Build Tools with C++).
// npm run native -- --arch=x64 builds for another processor. After SlotForge Foundry's scripts/native.ts.
const { execFileSync }: typeof import('node:child_process') = require('node:child_process');
const { copyFileSync, existsSync, mkdirSync }: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');

const root = path.resolve(__dirname, '..'),
  arch = process.argv.find(a => a.startsWith('--arch='))?.slice(7) ?? process.arch,
  target = process.platform + '-' + arch,
  build = path.join(root, 'native', 'build', target);
const args = [
  path.join(root, 'node_modules', 'cmake-js', 'bin', 'cmake-js'),
  'compile',
  '-d',
  path.join(root, 'native'),
  '-O',
  build,
  '--arch',
  arch
];
if (process.platform === 'darwin')
  args.push(
    '--CDCMAKE_OSX_ARCHITECTURES=' + (arch === 'x64' ? 'x86_64' : 'arm64'),
    '--CDCMAKE_OSX_DEPLOYMENT_TARGET=12.0'
  );
// Node runs cmake-js itself: no shell, so no argument is read twice.
execFileSync(process.execPath, args, { stdio: 'inherit', cwd: root });

const built = [path.join(build, 'Release', 'livery_native.node'), path.join(build, 'livery_native.node')].find(p =>
  existsSync(p)
);
if (!built) throw Error('The add-on build finished, but livery_native.node was not found in ' + build + '.');
const dir = path.join(root, 'native', 'bin', target);
mkdirSync(dir, { recursive: true });
copyFileSync(built, path.join(dir, 'livery_native.node'));
console.log('Livery native geometry: ' + path.relative(root, path.join(dir, 'livery_native.node')));
