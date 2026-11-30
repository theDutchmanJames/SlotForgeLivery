'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { SQLiteLibrary } = require('./sqlite-library.cjs');
const library = new SQLiteLibrary(workerData.legacy);
let queue = Promise.resolve();
// Always set: this file only runs as a worker thread.
const port = /** @type {import('node:worker_threads').MessagePort} */ (parentPort);
port.on('message', (/** @type {Livery.LibraryJob} */ job) => {
  queue = queue.then(async () => {
    try {
      let value;
      switch (job.op) {
        case 'load':
          value = await library.load();
          break;
        case 'get':
          value = library.get(job.data);
          break;
        case 'preview':
          value = library.preview(job.data);
          break;
        case 'thumbnail':
          value = library.thumbnail(job.data);
          break;
        case 'missing-media':
          value = library.missingMedia(job.data);
          break;
        case 'commit':
          value = library.commit(job.data);
          break;
        case 'snapshot':
          value = library.snapshot();
          break;
        case 'restore':
          value = await library.replace(job.data);
          break;
        default:
          throw Error('Unknown library operation.');
      }
      port.postMessage(/** @type {Livery.LibraryReply} */ ({ id: job.id, value }));
    } catch (e) {
      port.postMessage(
        /** @type {Livery.LibraryReply} */ ({ id: job.id, error: /** @type {NodeJS.ErrnoException} */ (e).message })
      );
    }
  });
});
