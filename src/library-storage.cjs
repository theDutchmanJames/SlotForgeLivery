const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

/**
 * @param {any} data parsed from disk or sent to be saved; checked here
 * @returns {Livery.StoredLibrary}
 */
function validateLibrary(data) {
  if (
    !data ||
    data.schema !== 1 ||
    !['templates', 'liveries', 'assets', 'projects'].every(k => Array.isArray(data[k]))
  ) {
    throw new Error('Invalid library');
  }
  return data;
}

// All writes run in order. Only a validated primary may replace the fallback.
class LibraryStorage {
  /**
   * @param {string} target path of the JSON library
   * @param {Pick<typeof fs, 'readFile' | 'copyFile' | 'mkdir' | 'writeFile' | 'rename'>} [io] file access (the tests pass a failing one)
   */
  constructor(target, io = fs) {
    this.target = target;
    this.io = io;
    /** @type {Promise<unknown>} */
    this.queue = Promise.resolve();
    this.blocked = false;
  }
  /**
   * @param {string} file
   * @returns {Promise<Livery.StoredLibrary>}
   */
  async read(file) {
    return validateLibrary(JSON.parse(await this.io.readFile(file, 'utf8')));
  }
  /** @returns {Promise<{ data: Livery.StoredLibrary | null, warning?: string, error?: string }>} */
  async load() {
    try {
      const data = await this.read(this.target);
      this.blocked = false;
      return { data };
    } catch (primaryError) {
      try {
        const data = await this.read(this.target + '.backup');
        this.blocked = false;
        return { data, warning: 'Recovered your previous library backup. The latest file could not be read.' };
      } catch (backupError) {
        if (
          /** @type {NodeJS.ErrnoException} */ (primaryError).code === 'ENOENT' &&
          /** @type {NodeJS.ErrnoException} */ (backupError).code === 'ENOENT'
        ) {
          this.blocked = false;
          return { data: null };
        }
        this.blocked = true;
        return {
          data: null,
          error:
            'Your saved library could not be read. It has not been overwritten. Restore an exported backup from Import & Export.'
        };
      }
    }
  }
  /**
   * Keeps a copy of file beside it, if it exists.
   * @param {string} file
   * @param {string} suffix
   */
  async archive(file, suffix) {
    try {
      await this.io.copyFile(file, file + '.recovery-' + suffix);
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error;
    }
  }
  /**
   * @param {unknown} data checked before it is written
   * @param {{ restore?: boolean }} [options] restore: also allowed when the library could not be read
   * @returns {Promise<boolean>} true once written
   */
  save(data, { restore = false } = {}) {
    const operation = this.queue
      .catch(() => {})
      .then(async () => {
        if (this.blocked && !restore) throw new Error('Restore a valid backup before saving this library.');
        validateLibrary(data);
        const json = JSON.stringify(data);
        if (Buffer.byteLength(json) > 180 * 1024 * 1024)
          throw new Error('Library is too large. Export unused projects before removing them.');
        await this.io.mkdir(path.dirname(this.target), { recursive: true });
        const suffix = Date.now() + '-' + randomUUID();
        if (restore) {
          await this.archive(this.target, suffix);
          await this.archive(this.target + '.backup', suffix);
        }
        let previous;
        try {
          previous = JSON.stringify(await this.read(this.target));
        } catch (error) {
          if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT' && !restore)
            await this.archive(this.target, suffix);
        }
        await this.io.writeFile(this.target + '.tmp', json, 'utf8');
        if (previous !== undefined) {
          await this.io.writeFile(this.target + '.backup.tmp', previous, 'utf8');
          await this.io.rename(this.target + '.backup.tmp', this.target + '.backup');
        }
        await this.io.rename(this.target + '.tmp', this.target);
        this.blocked = false;
        return true;
      });
    this.queue = operation;
    return operation;
  }
}
module.exports = { LibraryStorage, validateLibrary };
