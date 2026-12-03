// A content digest also distinguishes files with the same name, size and timestamp.
// Hash chunks before combining them so large local videos have bounded working memory.
const sourceDigests = new WeakMap();
const CHUNK_BYTES = 4 * 1024 * 1024;
let nextSessionSource = 0;

export function abortIfNeeded(signal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
}

export function stableKey(value) {
  return JSON.stringify(value, (_key, item) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
    }
    return item;
  });
}

export async function fingerprint(file, signal) {
  if (!(file instanceof Blob)) throw new TypeError('Expected a local file or Blob.');
  abortIfNeeded(signal);
  if (sourceDigests.has(file)) return sourceDigests.get(file);
  if (!globalThis.crypto?.subtle) {
    // Insecure origins cannot identify content across sessions.
    const id = 'session-' + Date.now() + '-' + Math.random() + '-' + (++nextSessionSource);
    sourceDigests.set(file, id);
    return id;
  }
  const hashes = new Uint8Array(32 * Math.ceil(file.size / CHUNK_BYTES));
  for (let offset = 0, index = 0; offset < file.size; offset += CHUNK_BYTES, index += 32) {
    abortIfNeeded(signal);
    const chunk = await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer();
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', chunk)), index);
  }
  abortIfNeeded(signal);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', hashes));
  const id = file.size + '-' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  sourceDigests.set(file, id);
  return id;
}

function openDatabase(factory, name) {
  if (!factory) return Promise.resolve(null);
  return new Promise(resolve => {
    let request;
    try { request = factory.open(name, 1); }
    catch { resolve(null); return; }
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('measurements', { keyPath: 'key' });
      store.createIndex('group', 'group');
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = request.onblocked = () => resolve(null);
  });
}

export function createMeasurementCache({
  indexedDB = globalThis.indexedDB, databaseName = 'nyades-optimizer-measurements-v1',
  memoryEntries = 1500, maxBlobBytes = 64 * 1024 * 1024
} = {}) {
  let connection;
  let retainedBytes = 0;
  const records = new Map();
  const blobs = new Map();

  async function access(mode, operation) {
    const db = await (connection ??= openDatabase(indexedDB, databaseName));
    if (!db) return;
    return new Promise(resolve => {
      try {
        const tx = db.transaction('measurements', mode);
        const request = operation(tx.objectStore('measurements'));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = tx.onabort = () => resolve(undefined);
      } catch { resolve(undefined); }
    });
  }

  function remember(record) {
    records.delete(record.key);
    records.set(record.key, record);
    while (records.size > Math.max(0, memoryEntries)) records.delete(records.keys().next().value);
  }

  function withBlob(record) {
    if (!record) return;
    const media = blobs.get(record.key);
    if (media) {
      blobs.delete(record.key);
      blobs.set(record.key, media);
    }
    return { ...record, ...media?.assets };
  }

  return {
    async get(key) {
      const record = records.get(key) ?? await access('readonly', store => store.get(key));
      if (record) remember(record);
      return withBlob(record);
    },
    async list(group) {
      const persisted = await access('readonly', store => store.index('group').getAll(group)) ?? [];
      const merged = new Map(persisted.map(record => [record.key, record]));
      for (const [key, record] of records) if (record.group === group) merged.set(key, record);
      return [...merged.values()];
    },
    async set(record) {
      const { blob, preview, reference, ...summary } = record;
      remember(summary);
      const previous = blobs.get(record.key);
      if (previous) { retainedBytes -= previous.size; blobs.delete(record.key); }
      const size = (blob?.size ?? 0) + (preview?.size ?? 0) + (reference?.size ?? 0);
      if (blob && size <= maxBlobBytes) {
        blobs.set(record.key, { size, assets: { blob, preview, reference } });
        retainedBytes += size;
        while (retainedBytes > maxBlobBytes) {
          const oldest = blobs.keys().next().value;
          retainedBytes -= blobs.get(oldest).size;
          blobs.delete(oldest);
        }
      }
      await access('readwrite', store => store.put(summary));
    },
    async clear() {
      records.clear();
      blobs.clear();
      retainedBytes = 0;
      await access('readwrite', store => store.clear());
    }
  };
}

export const defaultCache = createMeasurementCache();
