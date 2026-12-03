import {
  BlobSource, BufferTarget, CanvasSink, CanvasSource, Conversion, EncodedPacketSink, Input, Output, Quality,
  MP4, QTFF, MATROSKA, WEBM, MPEG_TS, OGG, Mp4OutputFormat, WebMOutputFormat,
  canDecodeVideo, canEncodeVideo, canEncodeAudio
} from '../../vendor/mediabunny/mediabunny.min.mjs';
import { scorePixels, timestampsForSamples } from '../codecs/metric.js';

const inputs = [MP4, QTFF, WEBM, MATROSKA, MPEG_TS, OGG];
const controls = [
  { key:'quality', label:'Quality', min:1, max:100, step:1, value:75 },
  { key:'keyInterval', label:'Keyframe interval (frames)', min:1, max:600, step:1, value:120 },
  { key:'rateControl', label:'Rate control', options:['quality','variable','constant'], value:'quality' }
];
const definitions = [
  ['native-av1', 'AV1', 'av1', 'mp4'],
  ['native-hevc', 'HEVC', 'hevc', 'mp4'],
  ['native-h264', 'H.264', 'avc', 'mp4'],
  ['native-vp9', 'VP9', 'vp9', 'webm']
].map(([id,name,codec,ext]) => ({
  id, label:name + ' / ' + ext.toUpperCase() + ' · WebCodecs', codec, ext, mime:'video/' + ext,
  kind:'video', backend:'webcodecs', alpha:false, controls
}));

const openInput = file => new Input({ source:new BlobSource(file), formats:inputs });
const muxer = format => format.ext === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat();
const report = progress => self.postMessage({ progress });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const png = canvas => canvas.convertToBlob({ type:'image/png' });

function geometry(metadata, profile) {
  const scale = Number(profile.scale ?? 100);
  if (!(scale > 0) || !Number.isFinite(scale)) throw new Error('Invalid video scale.');
  const dimension = n => scale === 100 ? n : Math.max(2, 2 * Math.round(n * scale / 200));
  return { width:dimension(metadata.width), height:dimension(metadata.height) };
}

function videoConfig(format, profile, fps) {
  const q = Number(profile.quality ?? 75);
  const mode = profile.rateControl ?? 'quality';
  return {
    codec:format.codec, quality:new Quality({quality:clamp(q,1,100)/100,
      preferBitrate:mode !== 'quality', bitrateMode:mode === 'constant' ? 'constant' : 'variable'}),
    keyFrameInterval:clamp(Number(profile.keyInterval ?? 120),1,600) / fps
  };
}

async function available(metadata, file) {
  if(typeof OffscreenCanvas==='undefined')return [];
  let input;
  try {
    let audio;
    if (file) {
      input = openInput(file);
      if (!await input.canRead()) return [];
      const video = await input.getPrimaryVideoTrack();
      if (!video || !await video.canDecode()) return [];
      audio = await input.getPrimaryAudioTrack();
    }
    const config = { ...geometry(metadata, {}), frameRate:metadata.fps || 30 };
    const routes = await Promise.allSettled(definitions.map(async format => {
      const decodable = await canDecodeVideo(format.codec, { codedWidth:config.width, codedHeight:config.height });
      if (!decodable || !await canEncodeVideo(format.codec, config)) return null;
      if (audio && !muxer(format).getSupportedAudioCodecs().includes(await audio.getCodec())) {
        if (!await audio.canDecode() || !await canEncodeAudio(format.ext === 'webm' ? 'opus' : 'aac')) return null;
      }
      return format;
    }));
    return routes.filter(route => route.status === 'fulfilled' && route.value).map(route => route.value);
  } finally { input?.dispose(); }
}

function spreadTimes(start, duration, count, frames) {
  // Up to three contiguous frames share a neighborhood within each stratum.
  const block = count >= 9 ? 3 : count >= 3 ? 2 : 1;
  const groups = Math.ceil(count / block), result = [];
  const frameTime = duration / frames;
  let nextFrame = 0;
  for (let group = 0; group < groups; group++) {
    const length = Math.min(block, count - result.length);
    const center = Math.round((frames - length) * ((group + 0.5) / groups));
    const first = clamp(center,nextFrame,frames-(count-result.length));
    for (let j = 0; j < length; j++) result.push(start + (first + j + 0.25) * frameTime);
    nextFrame = first + length;
  }
  return result;
}

async function estimateSize(track, blobBytes, times, outDuration, duration, fps, sourceFrameTime, keyInterval, audioRate) {
  let payload = 0, keyBytes = 0, keys = 0, deltaBytes = 0, deltas = 0;
  for await (const packet of new EncodedPacketSink(track).packets(undefined,undefined,{metadataOnly:true})) {
    const i = Math.round(packet.timestamp * fps);
    payload += packet.byteLength;
    if (packet.type === 'key') {
      keys++;
      keyBytes += packet.byteLength;
    } else if (i > 0 && times[i] - times[i-1] <= sourceFrameTime * 1.5) {
      // Artificial jumps between sampled windows exaggerate inter-frame residuals.
      deltas++;
      deltaBytes += packet.byteLength;
    }
  }
  const frames = Math.max(1,Math.round(duration * fps));
  const expectedKeys = Math.max(1,Math.ceil(frames / (fps * keyInterval)));
  const videoBytes = keys && deltas ? expectedKeys * keyBytes/keys + (frames-expectedKeys) * deltaBytes/deltas
    : payload * duration / outDuration;
  return Math.max(1,Math.round(blobBytes - payload + videoBytes + duration * audioRate/8));
}

async function sampleEncode({ output, track, geometry, settings, times, fps }) {
  const canvas = new OffscreenCanvas(geometry.width, geometry.height);
  const ctx = canvas.getContext('2d', {alpha:false});
  const source = new CanvasSource(canvas, settings);
  output.addVideoTrack(source, {frameRate:fps});
  await output.start();
  const reader = new CanvasSink(track, { ...geometry, fit:'fill', poolSize:1 });
  let index = 0;
  for await (const sample of reader.canvasesAtTimestamps(times)) {
    if (!sample) throw new Error('The input has a missing sample at the requested time.');
    ctx.drawImage(sample.canvas, 0, 0);
    await source.add(index / fps, 1 / fps);
    report(0.1 + 0.55 * (++index / times.length));
  }
  source.close();
  await output.finalize();
}

function audioOptions(format, codec) {
  return muxer(format).getSupportedAudioCodecs().includes(codec) ? {} :
    {codec:format.ext === 'webm' ? 'opus' : 'aac', bitrate:128000};
}

async function fullEncode({ input, output, format, geometry, profile, settings, track }) {
  const conversion = await Conversion.init({ input, output,
    audio: async source => audioOptions(format,await source.getCodec()),
    video: source => source === track ? {
      ...geometry, ...settings, fit:'fill', frameRate:profile.fps || undefined,
      forceTranscode:true, allowTransformationMetadata:false
    } : {discard:true}
  });
  const lostAudio = conversion.discardedTracks.some(item => item.track?.type === 'audio');
  if (!conversion.isValid || lostAudio) throw new Error('The browser cannot encode this video while preserving its audio tracks.');
  conversion.onProgress = p => report(0.08 + 0.59 * p);
  await conversion.execute();
}

async function compare(source, result, inputTimes, outputTimes, metadata) {
  const factor = Math.min(1, 512 / Math.max(metadata.width, metadata.height));
  const width = Math.max(1, Math.round(metadata.width * factor));
  const height = Math.max(1, Math.round(metadata.height * factor));
  const options = { width, height, fit:'fill', poolSize:1, alpha:true };
  const references = new CanvasSink(source, options).canvasesAtTimestamps(inputTimes);
  const outputs = new CanvasSink(result, options).canvasesAtTimestamps(outputTimes);
  let sum = 0, preview, reference;
  try {
    for (let i = 0; i < inputTimes.length; i++) {
      const [a,b] = await Promise.all([references.next(),outputs.next()]);
      if (!a.value || !b.value) throw new Error('Missing decoded frame during output verification.');
      const aa = a.value.canvas, bb = b.value.canvas;
      const pixels = c => c.getContext('2d').getImageData(0,0,width,height).data;
      sum += scorePixels(pixels(aa),pixels(bb),width,height);
      if (i === Math.floor(inputTimes.length/2)) [reference,preview] = await Promise.all([png(aa),png(bb)]);
      report(0.7 + 0.29 * (i+1) / inputTimes.length);
    }
  } finally { await Promise.all([references.return(),outputs.return()]); }
  return { score:sum / inputTimes.length, preview, reference, metricWidth:width, metricHeight:height,
    metric:'RGB SSIM on black and white mattes', sampleCount:inputTimes.length };
}

async function encode({ file, profile, metadata, sampleFrames }) {
  const format = definitions.find(f => f.id === profile.format);
  if (!format) throw new Error('Unknown WebCodecs format.');
  const input = openInput(file);
  let verified, output;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) throw new Error('The browser cannot decode this input video.');
    const start = await track.getFirstTimestamp();
    const duration = await track.computeDuration() - start;
    const geometryOut = geometry(metadata, profile), fps = profile.fps || metadata.fps || 30;
    const sampled = Number.isInteger(sampleFrames) && sampleFrames > 0 && sampleFrames < metadata.frames;
    const times = sampled ? spreadTimes(start,duration,sampleFrames,metadata.frames) :
      timestampsForSamples({...metadata,duration},16).map(t => start+t);
    const audio = await input.getPrimaryAudioTrack();
    const target = new BufferTarget();
    output = new Output({ target, format:muxer(format) });
    const settings = videoConfig(format, profile, fps);
    if (sampled) await sampleEncode({ output, track, geometry:geometryOut, settings, times, fps });
    else await fullEncode({ input, output, format, geometry:geometryOut, profile, settings, track });
    const blob = new Blob([target.buffer],{type:format.mime});
    const decodeStart = performance.now();
    verified = openInput(blob);
    const out = await verified.getPrimaryVideoTrack(), outAudio = await verified.getPrimaryAudioTrack();
    if (!out || await out.getCodec() !== format.codec || !await out.canDecode()) throw new Error('The encoded video cannot be decoded.');
    if (!sampled && audio && !outAudio) throw new Error('The output is missing its audio track.');
    if (!sampled && audio) {
      const inputAudio = await input.getAudioTracks(), outputAudio = await verified.getAudioTracks();
      if (outputAudio.length !== inputAudio.length) throw new Error('The audio track count changed.');
      for (let i=0; i<inputAudio.length; i++) {
        const a = await inputAudio[i].computeDuration(), b = await outputAudio[i].computeDuration();
        if (Math.abs(a-b) > 0.1) throw new Error('An output audio track has the wrong duration.');
      }
    }
    if (await out.getDisplayWidth() !== geometryOut.width || await out.getDisplayHeight() !== geometryOut.height) throw new Error('The output dimensions changed.');
    const outStart = await out.getFirstTimestamp(), outDuration = await out.computeDuration() - outStart;
    const stats = await out.computePacketStats();
    const expectedDuration = sampled ? times.length / fps : duration;
    if (Math.abs(outDuration-expectedDuration) > Math.max(0.06,1.1/fps)) throw new Error('The output video duration changed.');
    if (sampled && stats.packetCount !== times.length) throw new Error('The sample is missing encoded frames.');
    if (!sampled && !profile.fps && stats.packetCount !== metadata.frames) throw new Error('The output frame count changed.');
    const outputTimes = times.map((t,i) => outStart + (sampled ? (i + 0.25)/fps : Math.min(t-start,Math.max(0,outDuration-0.001))));
    const measurement = await compare(track, out, times, outputTimes, metadata);
    const decodeMs = performance.now() - decodeStart;
    let audioRate = 0;
    if (sampled) for (const stream of await input.getAudioTracks()) {
      audioRate += audioOptions(format,await stream.getCodec()).bitrate || await stream.getAverageBitrate() ||
        (await stream.computePacketStats(48)).averageBitrate || 128000;
    }
    const estimate = sampled ? await estimateSize(out,blob.size,times,outDuration,duration,fps,
      duration / metadata.frames,settings.keyFrameInterval,audioRate) : blob.size;
    return { ...measurement, blob, sampled, estimatedBytes:Math.max(1,Math.round(estimate)), decodeMs,
      ...geometryOut, duration:outDuration, encodedFrames:stats.packetCount, metadata:{hasAudio:!!outAudio} };
  } finally {
    if (output && output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    verified?.dispose();
    input.dispose();
  }
}

self.onmessage = async ({ data }) => {
  try {
    const result = data.op === 'formats' ? await available(data.metadata,data.file) : await encode(data);
    self.postMessage({ result });
  } catch (error) { self.postMessage({ error:error?.message || String(error) }); }
};
