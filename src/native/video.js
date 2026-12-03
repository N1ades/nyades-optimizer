import { createWorkerRunner } from '../worker-runner.js';

const run = createWorkerRunner(new URL('./worker.js', import.meta.url), 2);

export async function availableNativeFormats(metadata, file) {
  if (!globalThis.VideoEncoder || !globalThis.VideoDecoder || !metadata ||
      (metadata.kind && metadata.kind !== 'video') || !metadata.animated || !(metadata.duration > 0)) return [];
  try { return await run({ op: 'formats', metadata, file }); }
  catch { return []; }
}

export function encodeNative(file, profile, { signal, onProgress, sampleFrames, metadata } = {}) {
  return run({ op:'encode', file, profile, sampleFrames, metadata }, { signal, onProgress });
}
