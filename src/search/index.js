import { abortIfNeeded, defaultCache, fingerprint, stableKey } from './cache.js';
import { makeSpace, meetsGoal, paretoFront, propose, rankCandidates, validateGoal } from './space.js';

export { createMeasurementCache, fingerprint } from './cache.js';
export { meetsGoal, paretoFront, rankCandidates } from './space.js';

function count(value, fallback, min, max, label) {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < min || resolved > max) throw new RangeError('Invalid ' + label + '.');
  return resolved;
}

async function prepare(options) {
  const { file, formats, metadata = {}, base = {}, constraints = {}, signal, encode } = options;
  if (typeof encode !== 'function') throw new TypeError('An encoder callback is required.');
  if (!Array.isArray(formats) || !formats.length) throw new TypeError('Select at least one format.');
  if (new Set(formats.map(format => format.id)).size !== formats.length) throw new TypeError('Duplicate format id.');
  const sampleFrames = count(options.sampleFrames, 8, 1, 100000, 'sample frame count');
  const spaces = formats.map(format => makeSpace(format, metadata,
    { ...base, ...options.baseByFormat?.[format.id] },
    { ...constraints, ...options.constraintsByFormat?.[format.id] }));
  const source = options.sourceKey ?? await fingerprint(file, signal);
  const cache = options.cache === false ? null : options.cache ?? defaultCache;
  const metadataKeys = ['width', 'height', 'duration', 'fps', 'frames', 'animated', 'hasAudio', 'hasAlpha', 'loop', 'rotation', 'orientation'];
  const interpretation = Object.fromEntries(metadataKeys.filter(key => metadata[key] !== undefined).map(key => [key, metadata[key]]));
  // Profile includes every exposed control; settings cover external policies such as audio or metric choice.
  const groups = new Map(spaces.map(space => {
    const format = space.format;
    const schema = (format.controls ?? []).map(({ key, min, max, step, options: values }) => ({ key, min, max, step, values }));
    const common = [3, options.engineVersion ?? '1', options.cacheSettings ?? null, source, file?.type, interpretation, format.id, format.version, schema];
    return [format.id, { sample: stableKey([...common, 'sample', sampleFrames]), full: stableKey([...common, 'full']) }];
  }));
  abortIfNeeded(signal);
  return { file, spaces, groups, cache, sampleFrames, metadata, signal, encode };
}

function stageKey(context, profile, stage) {
  const group = context.groups.get(profile.format)[stage];
  return { group, key: group + '/' + stableKey(profile) };
}

const publicCandidate = ({ group: _group, key: _key, ...candidate }, cached) => ({ ...candidate, cached });

async function measure(context, profile, stage, needBlob, progress) {
  const { cache, encode, file, metadata, signal, sampleFrames } = context;
  abortIfNeeded(signal);
  const { group, key } = stageKey(context, profile, stage);
  const cached = await cache?.get(key);
  abortIfNeeded(signal);
  if (cached && (!needBlob || cached.blob)) return publicCandidate(cached, true);
  const started = performance.now();
  const args = { metadata, signal, onProgress: progress };
  if (stage === 'sample') args.sampleFrames = sampleFrames;
  const output = await encode(file, profile, args);
  abortIfNeeded(signal);
  if (!(output?.blob instanceof Blob) || !output.blob.size) throw new TypeError('Encoder returned an empty or missing Blob.');
  if (!Number.isFinite(output.score) || output.score < 0 || output.score > 100) throw new TypeError('Invalid similarity score.');
  const sampleCount = output.sampleCount ?? Math.min(sampleFrames, metadata.frames || sampleFrames);
  const sizeEstimate = output.estimatedBytes ?? (metadata.animated && metadata.frames > sampleCount
    ? output.blob.size * metadata.frames / Math.max(1, sampleCount) : output.blob.size);
  const bytes = stage === 'full' ? output.blob.size : Math.round(sizeEstimate);
  if (!Number.isFinite(bytes) || bytes <= 0) throw new RangeError('Invalid encoded size.');
  const record = {
    group, key, id: stableKey(profile), profile, stage, bytes, score: output.score,
    measuredBytes: output.blob.size, sampleCount: output.sampleCount ?? (stage === 'sample' ? sampleCount : undefined),
    metric: output.metric, metricWidth: output.metricWidth, metricHeight: output.metricHeight,
    decodeMs: output.decodeMs, encodeMs: output.encodeMs ?? performance.now() - started,
    frames: output.encodedFrames ?? output.frames, duration: output.duration, hasAudio: output.metadata?.hasAudio,
    width: output.width, height: output.height, mime: output.blob.type, measuredAt: Date.now()
  };
  const media = { blob: output.blob, preview: output.preview, reference: output.reference };
  if (stage === 'full') Object.assign(record, media);
  await cache?.set(record);
  let verified;
  if (stage === 'sample' && output.sampled === false) {
    // The encoder verified the complete output (e.g. a still). A full trial of
    // this same profile is identical, including its scoring frame policy.
    const entire = { ...record, ...stageKey(context, profile, 'full'), ...media,
      bytes: output.blob.size, stage: 'full' };
    await cache?.set(entire);
    verified = publicCandidate(entire, false);
  }
  abortIfNeeded(signal);
  const point=publicCandidate(record, false);
  if(verified)point.verified=verified;
  return point;
}

export async function measureProfile(options) {
  const stage = options.stage ?? 'full';
  if (!['sample', 'full'].includes(stage)) throw new TypeError('Unknown measurement stage.');
  const formatId = options.profile?.format;
  const context = await prepare({ ...options, baseByFormat: {
    ...options.baseByFormat, [formatId]: { ...options.baseByFormat?.[formatId], ...options.profile }
  } });
  const space = context.spaces.find(space => space.format.id === options.profile?.format);
  if (!space) throw new RangeError('Profile format is unavailable.');
  const {verified,...point}=await measure(context, space.normalize(options.profile), stage, stage === 'full', options.onProgress);
  return verified??point;
}

// Use the nearest fully measured profile of the same format as a local correction
// for sample-size bias. Full candidates always retain their own actual byte count.
function calibrate(sample, pairs, space) {
  function distance(other) {
    return space.axes.reduce((sum, dim) => {
      const a = sample.profile[dim.key], b = other.profile[dim.key];
      if (dim.values) return sum + Number(a !== b);
      const native = value => dim.key === 'fps' && value === 0 ? space.nativeFps : value;
      return sum + Math.abs(native(a) - native(b)) / Math.max(1, dim.max - dim.min);
    }, 0);
  }
  let closest, lowest = Infinity;
  for (const pair of pairs) {
    if (pair.sample.profile.format !== sample.profile.format) continue;
    const d = distance(pair.sample);
    if (d < lowest) { closest = pair; lowest = d; }
  }
  if (!closest) return sample;
  return { ...sample,
    bytes: Math.max(1, Math.round(sample.bytes * closest.full.bytes / closest.sample.bytes)),
    score: Math.max(0, Math.min(100, sample.score + closest.full.score - closest.sample.score))
  };
}

// A sample bias can move the real target into a sparsely explored interval.
// Shortlist the two adjacent quantizer ticks at its interpolated crossing.
function finalistPredictions(spaces, samples, full, goal) {
  const pairs = [...full.values()].filter(point => samples.has(point.id)).map(point => ({ full: point, sample: samples.get(point.id) }));
  const predictions = new Map(full);
  for (const space of spaces) {
    const format = space.format.id;
    for (const point of samples.values()) {
      if (point.profile.format === format && !predictions.has(point.id)) predictions.set(point.id, calibrate(point, pairs, space));
    }
    if (!pairs.some(pair => pair.full.profile.format === format)) continue;
    const points = [...predictions.values()].filter(point => point.profile.format === format);
    for (const dim of space.axes) {
      if (dim.values || dim.min >= dim.max) continue;
      const lines = new Map();
      for (const point of points) {
        const { [dim.key]: value, ...fixed } = point.profile;
        if (dim.key === 'fps' && value === 0) continue;
        const key = stableKey(fixed);
        if (!lines.has(key)) lines.set(key, []);
        lines.get(key).push(point);
      }
      for (const line of lines.values()) {
        line.sort((a, b) => a.profile[dim.key] - b.profile[dim.key]);
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1], b = line[i];
          if (meetsGoal(a, goal) === meetsGoal(b, goal)) continue;
          const x = a.profile[dim.key], y = b.profile[dim.key];
          if (y - x <= dim.step * 1.001) continue;
          const field = goal.type === 'size' ? 'bytes' : 'score';
          const crossing = x + (y - x) * ((goal.value - a[field]) / (b[field] - a[field]));
          const tick = Math.floor((crossing - dim.min) / dim.step);
          for (const index of [tick, tick + 1]) {
            const value = dim.normalize(dim.min + index * dim.step);
            if (value <= x || value >= y) continue;
            const profile = { ...a.profile, [dim.key]: value }, id = stableKey(profile);
            if (predictions.has(id)) continue;
            const f = (value - x) / (y - x);
            predictions.set(id, { id, profile, bytes: Math.round(a.bytes + f * (b.bytes - a.bytes)), score: a.score + f * (b.score - a.score) });
          }
        }
      }
    }
  }
  return [...predictions.values()];
}

export async function startSearch(options) {
  const { goal, signal } = options;
  validateGoal(goal);
  const budget = count(options.budget, 24, 1, 2000, 'sample budget');
  const finalists = count(options.finalists, 3, 1, 100, 'finalist count');
  const concurrency = count(options.concurrency, 2, 1, 32, 'concurrency');
  const context = await prepare(options);
  const { spaces, groups, cache } = context;
  const samples = new Map(), full = new Map(), visited = new Set(), fullTried = new Set();
  const errors = [];
  let sampleJobs = 0, fullJobs = 0, completed = 0, exhausted = false, leaderMedia;
  let total = budget + finalists;
  let firstResultSent = false;
  const emit = data => options.onUpdate?.({ completed, total, ...data });
  emit({ type: 'start' });

  function record(point) {
    abortIfNeeded(signal);
    const { blob, preview, reference, ...summary } = point;
    (point.stage === 'full' ? full : samples).set(point.id, summary);
    if (point.stage === 'sample') visited.add(point.id);
    if (point.stage === 'full' && point.id === leaderMedia?.id) leaderMedia = undefined;
    if (blob && meetsGoal(point, goal) && (!leaderMedia || point.id === leaderMedia.id ||
      rankCandidates([point, leaderMedia], goal)[0] === point)) leaderMedia = point;
    emit({ type: 'candidate', candidate: summary, profile: point.profile, stage: point.stage });
    if (!firstResultSent && point.stage === 'full' && blob && meetsGoal(point, goal)) {
      firstResultSent = true;
      options.onFirstResult?.(point);
    }
  }
  const cachedGroups = await Promise.all(spaces.flatMap(space => ['sample', 'full'].map(async stage => ({
    space, points: await cache?.list(groups.get(space.format.id)[stage]) ?? []
  }))));
  for (const { space, points } of cachedGroups) {
    abortIfNeeded(signal);
    for (const point of points) {
      if (point.id === stableKey(space.normalize(point.profile))) record(publicCandidate(point, true));
    }
  }
  const priorSamples = options.extend ? 0 : Math.min(samples.size, budget);
  const sequenceOffset = options.extend ? samples.size : priorSamples;
  completed = priorSamples;

  async function run(profile, stage, needBlob = false, countSlot = true) {
    try {
      const point = await measure(context, profile, stage, needBlob, value => {
        if (signal?.aborted) return;
        const ratio = typeof value === 'number' ? value : value?.ratio ?? value?.progress;
        emit({ type: 'progress', stage, profile, progress: Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0 });
      });
      if (countSlot) completed++;
      if (stage === 'full' && !point.cached) fullJobs++;
      const {verified,...measurement}=point;
      record(measurement);
      if(verified)record(verified);
      return measurement;
    } catch (error) {
      abortIfNeeded(signal);
      if (error?.name === 'AbortError') throw error;
      if (countSlot) completed++;
      if (stage === 'full') fullJobs++;
      const detail = { profile, stage, message: error?.message ?? String(error) };
      errors.push(detail);
      emit({ type: 'error', ...detail });
    }
  }
  if (options.onFirstResult && full.size && !firstResultSent) {
    const cachedBest = rankCandidates([...full.values()], goal).find(point => meetsGoal(point, goal));
    if (cachedBest) await run(cachedBest.profile, 'full', true, false);
  }
  while (priorSamples + sampleJobs < budget) {
    abortIfNeeded(signal);
    const slots = Math.min(concurrency, budget - priorSamples - sampleJobs);
    const profiles = propose(spaces, [...samples.values()], goal, visited, slots, sequenceOffset + sampleJobs);
    if (!profiles.length) { exhausted = true; break; }
    for (const profile of profiles) visited.add(stableKey(profile));
    sampleJobs += profiles.length;
    await Promise.all(profiles.map(profile => run(profile, 'sample')));
  }

  // Different encoders have independent sample bias. Check their first anchors
  // together, then use measured results to schedule neighboring profiles.
  const calibration = new Map();
  while (fullTried.size < finalists) {
    abortIfNeeded(signal);
    const predictions = finalistPredictions(spaces, samples, calibration, goal).filter(point => !fullTried.has(point.id));
    const ranked = rankCandidates(predictions, goal);
    if (!ranked.length) break;
    const slots = Math.min(concurrency, finalists - fullTried.size);
    const batch = [], pendingAnchors = new Set();
    const calibrated = new Set([...calibration.values()].map(point => point.profile.format));
    for (const point of ranked) {
      const format = point.profile.format;
      if (!calibrated.has(format) && pendingAnchors.has(format)) continue;
      batch.push(point);
      pendingAnchors.add(format);
      if (batch.length === slots) break;
    }
    for (const next of batch) fullTried.add(next.id);
    await Promise.all(batch.map(async next => {
      if (!full.has(next.id)) await run(next.profile, 'full');
      else completed++;
      if (full.has(next.id)) calibration.set(next.id, full.get(next.id));
    }));
  }

  // A restored summary is enough for comparison. Regenerate just the selected
  // downloadable file when its Blob is absent, re-ranking on the measured result.
  const attemptedHydration = new Set();
  let ranking, best;
  while (true) {
    abortIfNeeded(signal);
    ranking = rankCandidates([...full.values()], goal);
    best = ranking.find(point => meetsGoal(point, goal) && !attemptedHydration.has(point.id)) ?? null;
    if (!best) break;
    if (leaderMedia?.id === best.id) { best = leaderMedia; break; }
    attemptedHydration.add(best.id);
    const restored = await run(best.profile, 'full', true, false);
    if (restored) attemptedHydration.delete(best.id);
  }
  const candidates = [...samples.values(), ...full.values()];
  total = completed;
  const result = {
    candidates, frontier: paretoFront([...full.values()]), sampleFrontier: paretoFront([...samples.values()]),
    best, closest: ranking[0] ?? null, feasible: !!best, exhausted, errors, sampleJobs, fullJobs
  };
  emit({ type: 'done', ...result });
  return result;
}
