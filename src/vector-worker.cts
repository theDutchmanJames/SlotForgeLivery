import { convertVector } from './vector-converter.cjs';
process.parentPort.once('message', async ({ data }: { data: Livery.VectorRequest }) => {
  try {
    process.parentPort.postMessage({ result: await convertVector(data) });
  } catch (error) {
    process.parentPort.postMessage({
      error: (error as NodeJS.ErrnoException).message || 'Unable to read this vector document.'
    });
  }
});
