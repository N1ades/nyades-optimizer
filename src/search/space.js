import { stableKey } from './cache.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const numeric = value => value !== '' && value != null && Number.isFinite(Number(value));

function axis(key, schema, value) {
  const options = schema.options?.map(option => typeof option === 'object' && option !== null ? option.value : option);
  if (options?.length) {
    const normalize = input => options.find(option => option === input)
      ?? options.find(option => String(option) === String(input)) ?? options[0];
    return { key, values: options, base: normalize(value), normalize };
  }
  const min = Number(schema.min), max = Number(schema.max), step = Number(schema.step ?? 1);
  if (![min, max, step].every(Number.isFinite) || min > max || step <= 0) {
    throw new RangeError('Invalid range for ' + key);
  }
  const normalize = input => {
    const bounded = clamp(numeric(input) ? Number(input) : min, min, max);
    if (bounded === max) return max;
    return Number(clamp(min + step * Math.round((bounded - min) / step), min, max).toFixed(8));
  };
  return { key, min, max, step, base: normalize(value), normalize };
}

function range(key, base, constraints, fallback, defaultValue, locked) {
  const stated = constraints[key];
  const schema = typeof stated === 'number' ? { min: stated, max: stated } : stated ?? {};
  const value = base[key] ?? defaultValue;
  const descriptor = axis(key, { ...fallback, ...schema }, value);
  if (locked || schema.fixed) {
    const fixed = clamp(numeric(value) ? Number(value) : descriptor.base, descriptor.min, descriptor.max);
    return axis(key, { min: fixed, max: fixed }, fixed);
  }
  return descriptor;
}

export function makeSpace(format, metadata, base, constraints) {
  if (!format?.id) throw new TypeError('A format id is required.');
  const animated = metadata.animated ?? (metadata.frames > 1 || metadata.duration > 0);
  const nativeFps = numeric(metadata.fps) && Number(metadata.fps) > 0 ? Number(metadata.fps) : 30;
  const scale = range('scale', base, constraints, { min: Math.min(25, base.scale ?? 100), max: Math.max(100, base.scale ?? 100), step: 1 },
    100, base.fixedScale ?? constraints.scale == null);
  if (scale.min <= 0) throw new RangeError('Scale must be positive.');
  const requestedFps = range('fps', base, constraints, { min: 0, max: Math.max(Math.ceil(nativeFps), base.fps ?? 0), step: 1 },
    0, base.fixedFps ?? constraints.fps == null);
  if (requestedFps.min < 0) throw new RangeError('FPS must be zero or positive.');
  const fps = animated ? requestedFps : axis('fps', { min: 0, max: 0 }, 0);
  const axes = [scale, fps];
  for (const control of format.controls ?? []) {
    if (!control.key || axes.some(dim => dim.key === control.key)) throw new TypeError('Duplicate or missing control key.');
    const value = base[control.key] ?? control.value ?? control.default ?? control.min;
    const restriction = constraints[control.key];
    const schema = typeof restriction === 'number' ? { ...control, min: restriction, max: restriction, options: undefined }
      : { ...control, ...restriction };
    if (!schema.options && (typeof value === 'boolean' || ['checkbox', 'boolean'].includes(schema.type))) schema.options = [false, true];
    const dim = axis(control.key, schema, value);
    if (restriction?.fixed || base.fixedCodec || constraints.fixedCodec) {
      axes.push({ ...dim, values: [dim.base], min: undefined, max: undefined, normalize: () => dim.base });
    } else axes.push(dim);
  }
  const normalize = input => Object.fromEntries([['format', format.id], ...axes.map(dim => [dim.key, dim.normalize(input[dim.key] ?? dim.base)])]);
  return { format, axes, nativeFps, normalize, base: normalize({}) };
}

export function validateGoal(goal) {
  if (!goal || !['size', 'similarity'].includes(goal.type) || !Number.isFinite(goal.value)
    || goal.value < 0 || (goal.type === 'similarity' && goal.value > 100)) {
    throw new RangeError('Expected a size in bytes or similarity from 0 to 100.');
  }
}

export function meetsGoal(point, goal) {
  return goal.type === 'size' ? point.bytes <= goal.value : point.score >= goal.value;
}

export function rankCandidates(candidates, goal) {
  validateGoal(goal);
  return [...candidates].sort((a, b) => {
    const af = meetsGoal(a, goal), bf = meetsGoal(b, goal);
    if (af !== bf) return af ? -1 : 1;
    const fidelityFirst = (goal.type === 'size') === af;
    const order = fidelityFirst ? b.score - a.score || a.bytes - b.bytes : a.bytes - b.bytes || b.score - a.score;
    return order || (a.decodeMs ?? Infinity) - (b.decodeMs ?? Infinity) || String(a.id).localeCompare(String(b.id));
  });
}

export function paretoFront(candidates) {
  const sorted = [...candidates].sort((a, b) => a.bytes - b.bytes || b.score - a.score || String(a.id).localeCompare(String(b.id)));
  let highScore = -Infinity;
  return sorted.filter(point => {
    if (point.score <= highScore) return false;
    highScore = point.score;
    return true;
  });
}

const primaryKeys = ['quality', 'crf', 'colors'];
const axisValue = (profile, dim, space) => dim.key === 'fps' && profile.fps === 0 ? space.nativeFps : Number(profile[dim.key]);
const residual = (point, goal) => goal.type === 'size' ? Math.log(Math.max(1, point.bytes) / Math.max(1, goal.value)) : point.score - goal.value;

function extrema(dim, space) {
  if (dim.values) return dim.values;
  if (dim.key === 'fps' && dim.min === 0 && dim.max > 0) {
    return [...new Set([0, ...[0.4, 0.67, 0.85].map(ratio => dim.normalize(Math.max(1, space.nativeFps * ratio)))])];
  }
  return [dim.min, dim.max];
}

// Each line fixes every coordinate except one. Interpolate only between actual
// measurements on the same line, since two codecs/resolutions need not share a curve.
export function propose(spaces, samples, goal, visited, limit, nextIndex) {
  const offered = new Map();
  function offer(profile, priority) {
    const id = stableKey(profile);
    if (visited.has(id) || (offered.get(id)?.priority ?? -Infinity) >= priority) return;
    offered.set(id, { profile, priority });
  }
  const global = rankCandidates(samples, goal);
  for (const space of spaces) {
    const { axes, base } = space;
    const own = global.filter(point => point.profile.format === base.format);
    offer(base, 1000);
    if (!own.length) continue;
    const primary = primaryKeys.find(key => axes.some(dim => dim.key === key && dim.min < dim.max))
      ?? axes.find(dim => dim.key === 'scale')?.key;
    const seeds = new Map();
    const front = paretoFront(own);
    for (const pt of [...own.slice(0, 4), ...[0, 0.25, 0.5, 0.75, 1].map(f => front[Math.round((front.length - 1) * f)])]) {
      if (pt) seeds.set(pt.id, pt);
    }

    // Cover the quality/size envelope early, including infeasible budgets.
    const smallest = { ...base }, largest = { ...base };
    for (const dim of axes) {
      if (dim.key === 'scale' || primaryKeys.includes(dim.key)) {
        const ends = extrema(dim, space);
        const inverse = dim.key === 'crf';
        smallest[dim.key] = inverse ? ends.at(-1) : ends[0];
        largest[dim.key] = inverse ? ends[0] : ends.at(-1);
      }
      if (dim.key === 'fps' && dim.min !== dim.max) smallest.fps = dim.min || dim.normalize(1);
    }
    offer(smallest, 83 - own.length * 0.3);
    offer(largest, 84 - own.length * 0.3);
    const formatPenalty = 0.15 * own.length + 0.18 * Math.min(20, global.indexOf(own[0]));
    let seedIndex = 0;
    for (const seed of seeds.values()) {
      const seedPenalty = seedIndex++ * 1.8;
      for (const dim of axes) {
        if (dim.min === dim.max && !dim.values) continue;
        const key = dim.key;
        const axisPenalty = key === primary ? 0 : key === 'scale' ? 3 : key === 'fps' ? 6 : 8;
        const line = own.filter(other => axes.every(otherDim => otherDim.key === key || other.profile[otherDim.key] === seed.profile[otherDim.key]));
        const adjustment = seedPenalty + formatPenalty + axisPenalty;
        const add = (value, priority) => {
          offer({ ...seed.profile, [key]: dim.normalize(value) }, priority - adjustment);
        };
        const ends = extrema(dim, space);
        const fidelityIncreases = key !== 'crf';
        const preferLower = goal.type === 'size' ? !meetsGoal(seed, goal) : meetsGoal(seed, goal);
        const preferFirst = preferLower === fidelityIncreases;
        ends.forEach((value, i) => add(value, 69 + (i === (preferFirst ? 0 : ends.length - 1) ? 5 : 0) - 0.1 * i));
        if (dim.values) continue;
        const sorted = [...line].sort((a, b) => axisValue(a.profile, dim, space) - axisValue(b.profile, dim, space));
        for (let i = 1; i < sorted.length; i++) {
          const a = sorted[i - 1], b = sorted[i];
          const x = axisValue(a.profile, dim, space), y = axisValue(b.profile, dim, space);
          if (y - x <= dim.step * 1.001) continue;
          const ra = residual(a, goal), rb = residual(b, goal);
          if (ra * rb <= 0 && ra !== rb) {
            const estimate = x + (y - x) * (-ra / (rb - ra));
            const inBracket = clamp(estimate, x + dim.step, y - dim.step);
            add(inBracket, 111 - 0.5 * Math.log2(Math.max(1, y - x)));
          }
          add((x + y) / 2, 67 + 5 * (y - x) / Math.max(1, dim.max - dim.min));
        }
        if (line.length === 1 && key === 'scale') {
          // A higher encoder quality on a slightly smaller image can beat either isolated move.
          const value = dim.normalize(axisValue(seed.profile, dim, space) * 0.8);
          add(value, 80 - own.length * 0.2);
          const quality = axes.find(item => item.key === primary && primary !== key && !item.values);
          if (quality) offer({ ...seed.profile, [key]: value, [primary]: quality.normalize((seed.profile[primary] + largest[primary]) / 2) }, 76 - adjustment);
        }
      }
    }
  }
  const ordered = [...offered.values()].sort((a, b) => b.priority - a.priority);
  if (!ordered.length) return [];
  // Occasionally spend a slot away from the single best line to discover higher frontiers.
  if (nextIndex > 0 && Math.floor((nextIndex + limit) / 6) !== Math.floor(nextIndex / 6) && ordered[0].priority < 900) {
    const index = ordered.findIndex(item => item.priority <= 80 && item.priority >= 65);
    if (index >= limit) ordered.splice(limit - 1, 0, ordered.splice(index, 1)[0]);
  }
  return ordered.slice(0, limit).map(item => item.profile);
}
