'use strict';
import { parentPort, workerData } from 'node:worker_threads';
import { SQLiteLibrary } from './sqlite-library.cjs';
const library = new SQLiteLibrary(workerData.legacy);
let queue = Promise.resolve();
// Always set: this file only runs as a worker thread.
const port = parentPort as import('node:worker_threads').MessagePort;
port.on('message', (job: Livery.LibraryJob) => {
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
      port.postMessage({ id: job.id, value } as Livery.LibraryReply);
    } catch (e) {
      port.postMessage({ id: job.id, error: (e as NodeJS.ErrnoException).message } as Livery.LibraryReply);
    }
  });
});
