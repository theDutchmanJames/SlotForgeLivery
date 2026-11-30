import fs = require('node:fs/promises');
import path = require('node:path');
import { randomUUID } from 'node:crypto';

/**
 * @param data parsed from disk or sent to be saved; checked here
 */
function validateLibrary(data: any): Livery.StoredLibrary {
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
  target: string;
  io: Pick<typeof fs, 'readFile' | 'copyFile' | 'mkdir' | 'writeFile' | 'rename'>;
  queue: Promise<unknown>;
  blocked: boolean;
  /**
   * @param target path of the JSON library
   * @param io file access (the tests pass a failing one)
   */
  constructor(target: string, io: Pick<typeof fs, 'readFile' | 'copyFile' | 'mkdir' | 'writeFile' | 'rename'> = fs) {
    this.target = target;
    this.io = io;
    this.queue = Promise.resolve();
    this.blocked = false;
  }
  async read(file: string): Promise<Livery.StoredLibrary> {
    return validateLibrary(JSON.parse(await this.io.readFile(file, 'utf8')));
  }
  async load(): Promise<{ data: Livery.StoredLibrary | null; warning?: string; error?: string }> {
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
          (primaryError as NodeJS.ErrnoException).code === 'ENOENT' &&
          (backupError as NodeJS.ErrnoException).code === 'ENOENT'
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
   */
  async archive(file: string, suffix: string) {
    try {
      await this.io.copyFile(file, file + '.recovery-' + suffix);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  /**
   * @param data checked before it is written
   * @param options restore: also allowed when the library could not be read
   * @returns true once written
   */
  save(data: unknown, { restore = false }: { restore?: boolean } = {}): Promise<boolean> {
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
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !restore) await this.archive(this.target, suffix);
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
export { LibraryStorage, validateLibrary };
