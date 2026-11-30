'use strict';
const fs = require('node:fs/promises'),
  path = require('node:path');
/**
 * Refuses an export target that is, or is a hard link to, one of the library's own files.
 * @param {string} file The chosen export file.
 * @param {string} userData The profile folder that holds the library.
 * @returns {Promise<void>}
 */
async function assertExportTarget(file, userData) {
  const directory = await fs.realpath(userData),
    target = await fs.realpath(file).catch(async (/** @type {NodeJS.ErrnoException} */ e) => {
      if (e.code !== 'ENOENT') throw e;
      return path.join(await fs.realpath(path.dirname(file)), path.basename(file));
    });
  const normalize = (/** @type {string} */ p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  if (
    normalize(path.dirname(target)) === normalize(directory) &&
    /^paintshop-library\.(?:json|sqlite)(?:$|[.-])/i.test(path.basename(target))
  )
    throw Error('Choose a different export location. This file belongs to your saved library or its recovery copies.');
  // Protect the live files even if someone selects a hard-link alias elsewhere.
  const selected = await fs.stat(target).catch(
    /** @param {NodeJS.ErrnoException} e @returns {null} */ e => {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  );
  if (selected)
    for (const name of ['paintshop-library.json', 'paintshop-library.json.backup', 'paintshop-library.sqlite']) {
      const live = await fs.stat(path.join(directory, name)).catch(
        /** @param {NodeJS.ErrnoException} e @returns {null} */ e => {
          if (e.code === 'ENOENT') return null;
          throw e;
        }
      );
      if (live && live.dev === selected.dev && live.ino === selected.ino)
        throw Error('This export would overwrite your library. Choose another file.');
    }
}
// Exports replace the chosen file only once the new one is completely written,
// so a crash or a full disk never leaves a half-written file in its place.
/**
 * @param {string} file
 * @param {string | NodeJS.ArrayBufferView} data Text, or bytes such as a Buffer.
 * @returns {Promise<void>}
 */
async function writeFileAtomic(file, data) {
  const partial = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${process.pid}-${Math.random().toString(36).slice(2)}.partial`
  );
  try {
    const handle = await fs.open(partial, 'wx');
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(partial, file);
  } catch (e) {
    await fs.unlink(partial).catch(() => {});
    throw e;
  }
}
module.exports = { assertExportTarget, writeFileAtomic };
