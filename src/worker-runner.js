export function createWorkerRunner(url, limit = 2) {
  const available = [], waiting = [];
  let live = 0;
  function dispatch() {
    while (waiting.length && (available.length || live < limit)) {
      const job = waiting.shift();
      if (job.signal?.aborted) { job.abort(); continue; }
      let worker = available.pop();
      if (!worker) {
        try { worker = new Worker(url, {type:'module'}); live++; }
        catch (error) { job.finish(error); continue; }
      }
      job.start(worker);
    }
  }
  return (payload, {signal,onProgress} = {}) => new Promise((resolve,reject) => {
    let active = null, settled = false;
    const job = {
      signal,
      finish(error,value,destroy=false) {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort',job.abort);
        if (active) {
          active.onmessage = active.onerror = active.onmessageerror = null;
          if (destroy) { active.terminate(); live--; } else available.push(active);
        }
        if (error) reject(error); else resolve(value);
        queueMicrotask(dispatch);
      },
      abort() {
        const pos = waiting.indexOf(job);
        if (pos >= 0) waiting.splice(pos,1);
        job.finish(new DOMException('Cancelled','AbortError'),null,true);
      },
      start(worker) {
        active = worker;
        worker.onmessage = ({data}) => {
          if (data.progress !== undefined) { onProgress?.(data.progress); return; }
          job.finish(data.error ? new Error(data.error) : null,data.result,!!data.error);
        };
        worker.onerror = event => { event.preventDefault(); job.finish(new Error(event.message), null, true); };
        worker.onmessageerror = () => job.finish(new Error('Cannot read the codec result.'),null,true);
        try { worker.postMessage(payload); } catch (error) {job.finish(error,null,true);}
      }
    };
    if (signal?.aborted) { job.abort(); return; }
    signal?.addEventListener('abort',job.abort,{once:true});
    waiting.push(job); dispatch();
  });
}
