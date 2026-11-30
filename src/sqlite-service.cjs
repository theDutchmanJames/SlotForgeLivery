'use strict';
const { Worker } = require('node:worker_threads');
const path = require('node:path');
// Runs the SQLite library (src/sqlite-library.cjs) in a worker thread, off the main process.
class SQLiteService {
  /** @param {string} legacy path of the old JSON library; the database sits beside it */
  constructor(legacy) {
    this.legacy = legacy;
    /** @type {Map<number, { resolve: (value: unknown) => void, reject: (error: Error) => void }>} */
    this.pending = new Map();
    this.sequence = 0;
    /** @type {Worker | null} */
    this.worker = null;
    /** @type {Promise<unknown>} the latest request, so closing can wait for it */
    this.queue = Promise.resolve();
    /** @type {Error | null} */
    this.failed = null;
  }
  /**
   * Sends a job to the worker (see Livery.LibraryJob).
   * @param {Livery.LibraryJob['op']} op
   * @param {unknown} [data]
   * @returns {Promise<any>} the worker's reply; each method below names its shape
   */
  request(op, data) {
    if (this.failed) return Promise.reject(this.failed);
    if (!this.worker) {
      try {
        this.worker = new Worker(path.join(__dirname, 'library-worker.cjs'), { workerData: { legacy: this.legacy } });
      } catch (e) {
        return Promise.reject(e);
      }
      /** @param {Error} e */
      const fail = e => {
        this.failed = e;
        for (const p of this.pending.values()) p.reject(e);
        this.pending.clear();
      };
      this.worker.on('error', fail);
      this.worker.on('exit', () => fail(Error('The library worker stopped. Reopen Livery before saving.')));
      this.worker.on('message', (/** @type {Livery.LibraryReply} */ m) => {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        m.error ? p.reject(Error(m.error)) : p.resolve(m.value);
        if (!this.pending.size) /** @type {Worker} */ (this.worker).unref();
      });
      this.worker.unref();
    }
    const worker = this.worker;
    const id = ++this.sequence;
    worker.ref();
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, op, data });
      } catch (e) {
        this.pending.delete(id);
        reject(e);
        if (!this.pending.size) worker.unref();
      }
    });
    this.queue = promise;
    return promise;
  }
  /** @returns {Promise<Livery.LoadResult>} */
  load() {
    return this.request('load');
  }
  /**
   * @param {Livery.ItemKey} key
   * @returns {Promise<Livery.ItemResult>}
   */
  get(key) {
    return this.request('get', key);
  }
  /**
   * @param {Livery.ItemKey} key
   * @returns {Promise<Livery.PreviewResult>}
   */
  preview(key) {
    return this.request('preview', key);
  }
  /**
   * @param {Livery.ThumbnailRequest} data from the renderer; checked by the worker
   * @returns {Promise<boolean>}
   */
  thumbnail(data) {
    return this.request('thumbnail', data);
  }
  /**
   * @param {unknown} hashes from the renderer; checked by the worker
   * @returns {Promise<Livery.MediaHash[]>}
   */
  missingMedia(hashes) {
    return this.request('missing-media', hashes);
  }
  /**
   * @param {Livery.LibraryPatch} patch from the renderer; checked by the worker
   * @returns {Promise<Livery.CommitResult>}
   */
  save(patch) {
    return this.request('commit', patch);
  }
  /**
   * @param {Livery.StoredLibrary} data from the renderer; checked by the worker
   * @returns {Promise<Livery.Catalog>}
   */
  restore(data) {
    return this.request('restore', data);
  }
  /** @returns {Promise<Livery.StoredLibrary>} */
  snapshot() {
    return this.request('snapshot');
  }
}
module.exports = { SQLiteService };
