'use strict';
import { Worker } from 'node:worker_threads';
import path = require('node:path');
// Runs the SQLite library (src/sqlite-library.cjs) in a worker thread, off the main process.
class SQLiteService {
  legacy: string;
  pending: Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>;
  sequence: number;
  worker: Worker | null;
  queue: Promise<unknown>;
  failed: Error | null;
  /** @param legacy path of the old JSON library; the database sits beside it */
  constructor(legacy: string) {
    this.legacy = legacy;
    this.pending = new Map();
    this.sequence = 0;
    this.worker = null;
    this.queue = Promise.resolve();
    this.failed = null;
  }
  /**
   * Sends a job to the worker (see Livery.LibraryJob).
   * @returns the worker's reply; each method below names its shape
   */
  request(op: Livery.LibraryJob['op'], data?: unknown): Promise<any> {
    if (this.failed) return Promise.reject(this.failed);
    if (!this.worker) {
      try {
        this.worker = new Worker(path.join(__dirname, 'library-worker.cjs'), { workerData: { legacy: this.legacy } });
      } catch (e) {
        return Promise.reject(e);
      }
      const fail = (e: Error) => {
        this.failed = e;
        for (const p of this.pending.values()) p.reject(e);
        this.pending.clear();
      };
      this.worker.on('error', fail);
      this.worker.on('exit', () => fail(Error('The library worker stopped. Reopen Livery before saving.')));
      this.worker.on('message', (m: Livery.LibraryReply) => {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        m.error ? p.reject(Error(m.error)) : p.resolve(m.value);
        if (!this.pending.size) (this.worker as Worker).unref();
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
  load(): Promise<Livery.LoadResult> {
    return this.request('load');
  }
  get(key: Livery.ItemKey): Promise<Livery.ItemResult> {
    return this.request('get', key);
  }
  preview(key: Livery.ItemKey): Promise<Livery.PreviewResult> {
    return this.request('preview', key);
  }
  /**
   * @param data from the renderer; checked by the worker
   */
  thumbnail(data: Livery.ThumbnailRequest): Promise<boolean> {
    return this.request('thumbnail', data);
  }
  /**
   * @param hashes from the renderer; checked by the worker
   */
  missingMedia(hashes: unknown): Promise<Livery.MediaHash[]> {
    return this.request('missing-media', hashes);
  }
  /**
   * @param patch from the renderer; checked by the worker
   */
  save(patch: Livery.LibraryPatch): Promise<Livery.CommitResult> {
    return this.request('commit', patch);
  }
  /**
   * @param data from the renderer; checked by the worker
   */
  restore(data: Livery.StoredLibrary): Promise<Livery.Catalog> {
    return this.request('restore', data);
  }
  snapshot(): Promise<Livery.StoredLibrary> {
    return this.request('snapshot');
  }
}
export { SQLiteService };
