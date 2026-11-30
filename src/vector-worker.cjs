const { convertVector } = require('./vector-converter.cjs');
process.parentPort.once('message', async (/** @type {{ data: Livery.VectorRequest }} */ { data }) => {
  try {
    process.parentPort.postMessage({ result: await convertVector(data) });
  } catch (error) {
    process.parentPort.postMessage({
      error: /** @type {NodeJS.ErrnoException} */ (error).message || 'Unable to read this vector document.'
    });
  }
});
