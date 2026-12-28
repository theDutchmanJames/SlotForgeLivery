'use strict';
// The folder an export was last saved in, so the next save window starts there, also after a
// restart. It is kept in a small file in the profile folder; the page never learns it.
import fs = require('node:fs/promises');
import path = require('node:path');
import { writeFileAtomic } from './export-path.cjs';
/** How long an answer about the folder may take: a network drive that is away can take very long. */
const WAIT = 2000;
async function isFolder(dir: string): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>(resolve => {
    timer = setTimeout(() => resolve(false), WAIT);
  });
  const found = fs.stat(dir).then(
    s => s.isDirectory(),
    () => false
  );
  try {
    return await Promise.race([found, late]);
  } finally {
    clearTimeout(timer);
  }
}
class SaveFolder {
  private last: string | undefined;
  private read = false;
  /**
   * @param file Where the folder is kept.
   * @param fallback The folder to start in when there is no last one, or it is gone.
   */
  constructor(
    private file: string,
    private fallback: string
  ) {}
  /** The folder to start in. */
  async folder(): Promise<string> {
    if (!this.read) {
      this.read = true;
      const kept: unknown = await fs
        .readFile(this.file, 'utf8')
        .then(text => JSON.parse(text)?.folder)
        .catch(() => undefined);
      // A file saved while this was being read is newer.
      if (typeof kept === 'string' && path.isAbsolute(kept)) this.last ??= kept;
    }
    return this.last && (await isFolder(this.last)) ? this.last : this.fallback;
  }
  /** @param saved The file that was just saved. */
  async remember(saved: string): Promise<void> {
    const folder = path.dirname(saved);
    if (folder === this.last) return;
    this.last = folder;
    // Not being able to keep it only means that the next start begins in the usual folder.
    await writeFileAtomic(this.file, JSON.stringify({ folder })).catch(() => {});
  }
}
export { SaveFolder };
