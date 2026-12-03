// Install the listener synchronously so the first job survives asynchronous WASM compilation.
self.onmessage=async({data})=>{
  try { const {processJob}=await import('./worker.js'); await processJob(data); }
  catch(error) { self.postMessage({error:error?.message || String(error)}); }
};
