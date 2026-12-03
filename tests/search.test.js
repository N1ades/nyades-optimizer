import assert from 'node:assert/strict';
import test from 'node:test';
import { createMeasurementCache, fingerprint, measureProfile, paretoFront, rankCandidates, startSearch } from '../src/search/index.js';

const codec = { id: 'one', controls: [{ key: 'quality', min: 1, max: 100, step: 1, value: 80 }] };
const cache = () => createMeasurementCache({ indexedDB: null });
const options = overrides => ({
  file: new Blob(['media']), metadata: { width: 320, height: 240 }, formats: [codec],
  base: { scale: 100, fps: 0 }, cache: cache(), budget: 14, finalists: 3, concurrency: 2,
  goal: { type: 'size', value: 505 },
  encode: async (_file, profile) => ({ blob: new Blob([new Uint8Array(100 + 10 * profile.quality)]), score: profile.quality }),
  ...overrides
});

test('size ceiling brackets quantized quality, never selecting an over-budget file', async () => {
  const result = await startSearch(options());
  assert.equal(result.best.profile.quality, 40);
  assert.equal(result.best.blob.size, 500);
  assert.equal(result.feasible, true);
  assert.ok(result.candidates.every(point => point.stage === 'full' || !point.blob));
});

test('offers one eligible full download while the search continues', async () => {
  const published=[];
  let subsequentMeasurements=0;
  const result=await startSearch(options({
    encode:async (_file,p)=>({blob:new Blob([new Uint8Array(100+p.quality*5)]),score:p.quality,sampled:false}),
    onFirstResult(point){published.push(point);},
    onUpdate(event){if(published.length && event.type==='candidate')subsequentMeasurements++;}
  }));
  assert.equal(published.length,1);
  assert.equal(published[0].stage,'full');
  assert.equal(published[0].blob.size,published[0].bytes);
  assert.ok(published[0].bytes<=505 && subsequentMeasurements>0);
  assert.ok(result.best.score>=published[0].score);
});

test('minimum similarity finds the smallest eligible bytes across formats', async () => {
  const formats = [codec, { ...codec, id: 'two' }];
  const result = await startSearch(options({
    formats, budget: 28, goal: { type: 'similarity', value: 65.5 },
    encode: async (_f, p) => ({ blob: new Blob([new Uint8Array(p.quality * (p.format === 'one' ? 8 : 3))]), score: p.quality })
  }));
  assert.equal(result.best.profile.format, 'two');
  assert.equal(result.best.profile.quality, 66);
  assert.equal(result.best.bytes, 198);
});

test('impossible ceilings and floors return null with a separately measured closest candidate', async () => {
  for (const goal of [{ type: 'size', value: 1 }, { type: 'similarity', value: 100 }]) {
    const result = await startSearch(options({ goal, encode: async (_f, p) => ({
      blob: new Blob([new Uint8Array(p.quality + 9)]), score: p.quality / 2
    }) }));
    assert.equal(result.best, null);
    assert.equal(result.feasible, false);
    assert.equal(result.closest.stage, 'full');
    assert.equal(result.closest.profile.quality, goal.type === 'size' ? 1 : 100);
  }
});

test('full finalist selection corrects a biased animation estimate and keeps exact Blob bytes', async () => {
  const jobs = [];
  const result = await startSearch(options({
    metadata: { frames: 40, fps: 20, animated: true }, sampleFrames: 4, concurrency: 1, budget: 60, finalists: 5,
    goal: { type: 'size', value: 510 },
    encode: async (_f, p, args) => {
      jobs.push({ id: p.quality, frames: args.sampleFrames });
      return { blob: new Blob([new Uint8Array(args.sampleFrames ? p.quality : 2 * p.quality * 10)]),
        estimatedBytes: 10 * p.quality, score: p.quality, sampleCount: 4 };
    }
  }));
  const predicted = rankCandidates(result.candidates.filter(p => p.stage === 'sample'), { type: 'size', value: 510 })[0];
  assert.equal(predicted.profile.quality, 51);
  assert.ok(result.best && result.best.bytes <= 510);
  assert.ok(result.best.profile.quality >= 24);
  assert.ok(jobs.some(j => j.frames === 4) && jobs.some(j => j.frames === undefined));
  assert.ok(result.frontier.every(p => p.stage === 'full' && p.bytes === p.measuredBytes));
});

test('a calibrated full finalist explores a previously unsampled quality when bias shifts the target', async () => {
  const result = await startSearch(options({
    metadata:{frames:60,animated:true,fps:30}, sampleFrames:3, budget:5, concurrency:1, finalists:4,
    goal:{type:'size',value:510}, encode: async (_f,p,{sampleFrames})=>({
      blob:new Blob([new Uint8Array((sampleFrames ? 1 : 20)*p.quality)]), estimatedBytes:p.quality*10,score:p.quality
    })
  }));
  assert.equal(result.best.profile.quality,25);
  assert.equal(result.best.bytes,500);
  assert.ok(!result.candidates.some(p=>p.stage==='sample' && p.profile.quality===25));
});

test('full-file samples reuse the actual verified encode, with previews retained only for an active output', async () => {
  let actual = 0;
  const opts = options({base:{fixedCodec:true}, encode:async () => {
    actual++;
    return {blob:new Blob(['out']),score:97,sampled:false,preview:new Blob(['preview']),reference:new Blob(['reference'])};
  }});
  const result = await startSearch(opts);
  assert.equal(actual,1);
  assert.equal(result.fullJobs,0);
  assert.equal(await result.best.preview.text(),'preview');
  assert.equal(await result.best.reference.text(),'reference');
  assert.ok(result.candidates.every(p=>!p.blob && !p.preview && !p.reference));
  const manual = await measureProfile({...opts,profile:result.best.profile});
  assert.equal(actual,1);
  assert.equal(await manual.blob.text(),'out');
});

test('normalized controls, fixed geometry, and codec locks retain only distinct profiles', async () => {
  const calls = [];
  const opts = options({ formats: [{ id: 'two', controls: [
    { key: 'effort', min: 0, max: 6, step: 2, value: 2 },
    { key: 'filter', options: ['none','up','sub'], value: 'up' }
  ] }], base: { scale: 75, fps: 23.976, fixedCodec: true, effort: 5, filter: 'bogus' },
    metadata: { animated: true, fps: 23.976, frames: 40 }, budget: 20,
    encode: async (_f, profile, args) => {
      calls.push({ profile, sample: !!args.sampleFrames });
      return { blob: new Blob(['test']), score: 90 };
    } });
  const result = await startSearch(opts);
  assert.equal(calls.length, 2);
  assert.equal(result.exhausted, true);
  assert.deepEqual(result.best.profile, { format:'two', scale:75, fps:23.976, effort:6, filter:'none' });
});

test('unlocked geometry and coupled quality produce distinct valid proposals within range', async () => {
  const seen = new Set(), scales = new Set(), fps = new Set();
  const result = await startSearch(options({
    base: { quality: 40, fps: 24 }, constraints: { scale:{ min:60,max:100,step:5 }, fps:{ min:12,max:24,step:3 } },
    metadata: { frames: 48, animated: true, fps: 24 }, budget: 36,
    encode: async (_f, p, args) => {
      if (args.sampleFrames) {
        const key = JSON.stringify(p);
        assert.ok(!seen.has(key));
        seen.add(key); scales.add(p.scale); fps.add(p.fps);
        assert.ok(p.scale >= 60 && p.scale <= 100 && p.scale % 5 === 0);
        assert.ok(p.fps >= 12 && p.fps <= 24 && p.fps % 3 === 0);
      }
      const size = Math.ceil(p.scale * p.fps * p.quality / 180);
      return { blob: new Blob([new Uint8Array(size)]), estimatedBytes:size, score:(p.quality + p.scale)/2 };
    }
  }));
  assert.ok(scales.size > 1 && fps.size > 1);
  assert.equal(result.sampleJobs, seen.size);
  assert.ok(result.best);
});

test('per-format settings survive shared control names', async () => {
  const result = await startSearch(options({
    formats: [codec, {...codec,id:'two'}], base: {fixedCodec:true},
    baseByFormat:{one:{quality:9},two:{quality:10}}
  }));
  assert.deepEqual(result.candidates.filter(p => p.stage === 'sample').map(p => p.profile.quality).sort((a,b)=>a-b), [9,10]);
});

test('cache identity covers content, sample count, profile, engine and external settings', async () => {
  const calls = [];
  const opts = options({ sampleFrames: 3, engineVersion: 'a', base: {fixedCodec:true},
    encode: async (_f, _p, args) => {
      calls.push(args.sampleFrames || 'full');
      return { blob: new Blob(['data']), score: 94 };
    } });
  await startSearch(opts);
  await startSearch({ ...opts, file: new Blob(['media']), goal: { type:'similarity',value:90 } });
  assert.deepEqual(calls, [3, 'full']);
  await startSearch({ ...opts, sampleFrames: 6 });
  assert.deepEqual(calls, [3, 'full', 6]);
  await startSearch({ ...opts, file: new Blob(['other']) });
  await startSearch({ ...opts, engineVersion: 'b' });
  await startSearch({ ...opts, cacheSettings: { alpha:'flatten' } });
  assert.deepEqual(calls.slice(3), [3,'full',3,'full',3,'full']);
  assert.notEqual(await fingerprint(new Blob(['a'])), await fingerprint(new Blob(['b'])));
});

test('measurement statistics survive Blob eviction and manual select restores the exact downloadable profile', async () => {
  let encodes = 0;
  const opts = options({ cache:createMeasurementCache({ indexedDB:null, maxBlobBytes:0 }),
    profile:{format:'one',scale:55,quality:42}, encode: async (_f,p) => {
      encodes++; return { blob:new Blob([String(p.quality)]),score:p.quality };
    } });
  const first = await measureProfile(opts), second = await measureProfile(opts);
  assert.equal(encodes, 2);
  assert.equal(second.profile.scale, 55);
  assert.deepEqual(second.profile,first.profile);
  assert.equal(await second.blob.text(), '42');
});

test('bounded parallel encodes and abort suppress late work; resuming reuses completed samples', async () => {
  const controller = new AbortController(), events = [], started = [], finished = [];
  let active=0, peak=0;
  const opts = options({ formats:[codec,{...codec,id:'two'},{...codec,id:'three'}], concurrency:2, budget:16,
    encode: async (_f, profile, {signal,sampleFrames}) => {
      started.push(profile);
      active++; peak=Math.max(peak,active);
      await new Promise(resolve => setTimeout(resolve,2));
      active--;
      if (!signal?.aborted) finished.push({ profile, sampleFrames });
      return {blob:new Blob([new Uint8Array(profile.quality * 10)]),score:profile.quality};
    } });
  await assert.rejects(startSearch({ ...opts, signal:controller.signal, onUpdate:event=>{
    events.push(event);
    if(event.type === 'candidate') controller.abort();
  } }), {name:'AbortError'});
  await new Promise(resolve => setTimeout(resolve,10));
  assert.equal(peak,2);
  assert.equal(started.length,2);
  assert.equal(events.filter(e=>e.type === 'candidate').length,1);
  assert.ok(!events.some(e=>e.type === 'done'));
  const resumed=await startSearch(opts);
  assert.ok(resumed.candidates.some(p=>p.stage === 'sample' && p.cached));
  assert.ok(resumed.best);
  assert.equal(finished.filter(job=>job.sampleFrames && job.profile.format === 'one' && job.profile.quality === 80).length,1);
});

test('frontier removes dominated and duplicate measurements; tie handling respects exact limits', () => {
  const points=[{id:'a',bytes:100,score:90},{id:'b',bytes:110,score:90},{id:'c',bytes:200,score:95},{id:'d',bytes:100,score:70}];
  assert.deepEqual(paretoFront(points).map(p=>p.id),['a','c']);
  assert.equal(rankCandidates(points,{type:'similarity',value:90})[0].id,'a');
  assert.equal(rankCandidates(points,{type:'size',value:100})[0].id,'a');
});

test('independent full encodes overlap within the worker limit after samples complete', async () => {
  const active = { sample: 0, full: 0 }, peak = { ...active };
  const result = await startSearch(options({
    formats: [codec, { ...codec, id: 'two' }], metadata: { frames: 30, animated: true },
    sampleFrames: 3, finalists: 4, concurrency: 2,
    encode: async (_file, profile, args) => {
      const stage = args.sampleFrames ? 'sample' : 'full';
      peak[stage] = Math.max(peak[stage], ++active[stage]);
      await new Promise(resolve => setTimeout(resolve, 4));
      active[stage]--;
      const bytes = 100 + 10 * profile.quality;
      return { blob: new Blob([new Uint8Array(bytes)]), estimatedBytes: bytes, score: profile.quality };
    }
  }));
  assert.deepEqual(peak, { sample: 2, full: 2 });
  assert.ok(result.best && result.best.bytes <= 505);
});

test('failed candidates surface errors and unsupported formats cannot consume the complete budget', async () => {
  const result=await startSearch(options({formats:[codec,{...codec,id:'bad'}],encode:async (_f,p)=>{
    if(p.format === 'bad') throw new Error('Unsupported codec');
    return {blob:new Blob(['ok']),score:90};
  }}));
  assert.equal(result.errors.filter(e=>e.profile.format==='bad').length,1);
  assert.ok(result.best);
});
