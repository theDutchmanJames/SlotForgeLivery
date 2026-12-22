const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path');
const home = path.resolve(__dirname, '..', 'test-output');

// Removes a file or folder inside test-output, and nothing anywhere else. Something Windows
// still holds at that moment stays; that is no test failure.
const remove = (target: string) => {
  const inside = path.relative(home, path.resolve(target));
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return;
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  } catch {}
};
// What a test or script makes for itself (its profile, backups or a saved file) goes when it
// ends, also when it failed: const data = tidy(path.join(out, 'profile-…')).
const tidy = (target: string) => {
  if (process.env.LIVERY_TIDY_LIST) fs.appendFileSync(process.env.LIVERY_TIDY_LIST, target + '\n');
  process.on('exit', () => remove(target));
  return target;
};
// A test that is stopped halfway cannot clean up. A script that runs tests gives them this list
// (LIVERY_TIDY_LIST) to write their folders in, and calls sweep() after each of them.
const tidyList = path.join(home, `tidy-${process.pid}.txt`);
const sweep = () => {
  if (!fs.existsSync(tidyList)) return;
  for (const target of fs.readFileSync(tidyList, 'utf8').split('\n').filter(Boolean)) remove(target);
  remove(tidyList);
};
const tidyExports = { tidy, tidyList, sweep };
module.exports = tidyExports;
export type Exports = typeof tidyExports;
