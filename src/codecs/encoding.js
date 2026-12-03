import {run, fs, remove} from './core.js';
import {finishWebp} from './animation.js';
import {padTheora} from './theora.js';

const quantizer = quality => Math.round(31 - (quality-1)*29/99);
const crf = (quality, max) => Math.round((100-quality)*max/99);
const nearest = (n, choices) => choices.reduce((best,value)=>Math.abs(n-value)<Math.abs(n-best)?value:best);
export function sizing(meta, format, profile) {
  const scale=Math.max(.01,Math.min(4,Number(profile.scale ?? 100)/100 || 1));
  const multiple=format.id==='h263'?4:format.id==='cineform'?16:format.kind==='video'?2:1;
  const dimension=v=>Math.max(multiple,Math.round(v*scale/multiple)*multiple);
  if(format.id==='dv') return [720,576];
  if(format.id==='h263-3gp') {
    const sizes=[[128,96],[176,144],[352,288],[704,576],[1408,1152]];
    return sizes.reduce((a,b)=>Math.abs(a[0]-meta.width*scale)<Math.abs(b[0]-meta.width*scale)?a:b);
  }
  if(format.id==='dnxhr') {
    const factor=Math.max(scale,256/meta.width,120/meta.height);
    return [meta.width,meta.height].map(n=>Math.ceil(n*factor/2)*2);
  }
  return [dimension(meta.width),dimension(meta.height)];
}

export function audioCodec(id) {
  return ({vp8:'libopus',vp9:'libopus',ffv1:'flac',mjpeg:'pcm_s16le',prores:'pcm_s16le',dv:'pcm_s16le',
    dnxhr:'pcm_s16le',cineform:'pcm_s16le',huffyuv:'pcm_s16le',utvideo:'pcm_s16le',qtrle:'pcm_s16le',mjp2:'pcm_s16le',
    wmv:'wmav2',wmv1:'wmav2',theora:'libvorbis',h263:'libmp3lame','mpeg4-avi':'libmp3lame',flv1:'libmp3lame',rv20:'ac3'})[id] || 'aac';
}

function videoOptions(id, controls, meta, width, height, fps) {
  const {quality,keyInterval,proresProfile}=controls;
  const audio=audioCodec(id);
  let pixel='yuv420p', args=[];
  if (id==='h264' || id==='h264-ts') {
    args=['-c:v','libx264','-preset',controls.preset,'-crf',crf(quality,51),'-g',keyInterval];
  } else if (id==='vp8' || id==='vp9') {
    if(meta.hasAlpha) pixel='yuva420p';
    const vp9=id==='vp9';
    const bitrate=Math.max(128,Math.round(width*height*fps*.24/1000))+'k';
    args=['-c:v',vp9?'libvpx-vp9':'libvpx','-crf',Math.max(vp9?0:4,crf(quality,63)), '-b:v',vp9?'0':bitrate,
      '-cpu-used',controls.speed,'-deadline','good','-g',keyInterval,'-auto-alt-ref','0','-lag-in-frames','0'];
  } else if (id==='ffv1') {
    pixel=meta.hasAlpha?'bgra':'bgr0';
    args=['-c:v','ffv1','-level','3','-coder',controls.coder==='range'?'1':'0'];
  } else if (id==='prores') {
    pixel=proresProfile==='4444'?'yuva444p10le':'yuv422p10le';
    args=['-c:v','prores_ks','-profile:v',proresProfile];
  } else if (id==='theora') {
    args=['-c:v','libtheora','-q:v',Math.round(quality/10),'-g',keyInterval];
  } else if (id==='dv') {
    args=['-c:v','dvvideo'];
  } else if(id==='dnxhr') {
    const p=controls.dnxProfile;
    pixel=p==='dnxhr_hqx'?'yuv422p10le':p==='dnxhr_444'?'yuv444p10le':'yuv422p';
    args=['-c:v','dnxhd','-profile:v',p];
  } else if(id==='cineform') {
    pixel=meta.hasAlpha?'gbrap12le':'yuv422p10le'; args=['-c:v','cfhd','-quality',controls.cineQuality];
  } else if(id==='huffyuv' || id==='utvideo') {
    pixel=id==='huffyuv'?(meta.hasAlpha?'bgra':'rgb24'):(meta.hasAlpha?'gbrap':'gbrp');
    args=['-c:v',id,'-pred',controls.predictor];
  } else if(id==='qtrle') {
    pixel=meta.hasAlpha?'argb':'rgb24'; args=['-c:v','qtrle'];
  } else if(id==='mjp2') {
    pixel='rgb24'; args=['-c:v','jpeg2000','-layer_rates',controls.ratio,'-tag:v','mjp2'];
  } else {
    const codecs={mpeg4:'mpeg4','mpeg4-avi':'mpeg4',mpeg1:'mpeg1video',mpeg2:'mpeg2video',h263:'h263p','h263-3gp':'h263',mjpeg:'mjpeg',wmv:'wmv2',wmv1:'wmv1',rv20:'rv20',flv1:'flv'};
    if(id==='mjpeg') pixel='yuvj444p';
    args=['-c:v',codecs[id],'-q:v',quantizer(quality)];
    if(keyInterval) args.push('-g',keyInterval);
  }
  args.push('-pix_fmt',pixel);
  if(meta.hasAudio) {
    args.push('-c:a',audio);
    if(controls.audioBitrate) args.push('-b:a',controls.audioBitrate+'k');
    if(controls.audioQuality!==undefined) args.push('-q:a',controls.audioQuality);
    if(audio==='wmav2' || audio==='libmp3lame') args.push('-ac','2','-ar','44100');
    if(id==='dv') args.push('-ac','2','-ar','48000');
  }
  return args;
}

export function transcode(input, format, controls, profile, onProgress) {
  const meta=input.metadata, id=format.id;
  const [width,height]=sizing(meta,format,profile);
  const filters=[];
  let fps=Math.max(0,Math.min(240,Number(profile.fps)||0));
  if(id==='mpeg1' || id==='mpeg2') fps=nearest(fps || meta.fps || 25,[24,25,30,50,60]);
  if(id==='dv') fps=25;
  if((id==='theora' || id==='rv20') && !fps) fps=meta.fps || 25;
  if(input.decodedIndices && meta.animated && format.kind!=='still') {
    fps ||= meta.fps;
    const last=input.decodedIndices.length-1, firstHeld=input.decodedIndices.indexOf(input.decodedIndices[last]);
    if(firstHeld<last) filters.push('tpad=stop_mode=clone:stop_duration='+((last-firstHeld)/meta.fps).toFixed(6));
  }
  if(fps && meta.animated && format.kind!=='still') filters.push('fps='+fps+':round=up','trim=end='+meta.duration.toFixed(6));
  if(id==='dv') {
    filters.push('scale=768:576:force_original_aspect_ratio=decrease:flags=lanczos','pad=768:576:(ow-iw)/2:(oh-ih)/2',
      'scale=720:576:flags=lanczos','setsar=16/15');
  } else if(id==='h263-3gp') filters.push('scale='+width+':'+height+':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos','pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2','setsar=1');
  else filters.push('scale='+width+':'+height+':flags=lanczos','setsar=1');
  const endDelay=fps?1/fps:input.lastDelay;
  const plays=meta.plays;
  const args=[...input.inputFlags,'-i',input.path,'-map','0:v:0'];
  if(format.kind==='video' && meta.hasAudio) args.push('-map','0:a:0?');
  else args.push('-an');
  args.push('-sn','-dn','-map_metadata','-1','-threads','1');
  if(format.kind==='still' || !meta.animated) args.push('-frames:v','1');
  const options=[];
  if(id==='png' || id==='apng') {
    filters.push('format=rgba');
    options.push('-c:v',id,'-compression_level',controls.compression,'-pred',controls.predictor);
    if(id==='apng') options.push('-plays',plays,'-final_delay',Math.round(endDelay*1000)+'/1000','-f','apng');
  } else if (id.startsWith('webp')) {
    options.push('-c:v',id==='webp-animation'?'libwebp_anim':'libwebp','-quality',controls.quality ?? 100,
      '-lossless',id==='webp-lossless'?'1':'0','-compression_level',controls.effort,'-pix_fmt','bgra','-f','webp');
  } else if(id==='jpeg') {
    options.push('-c:v','mjpeg','-q:v',quantizer(controls.quality),'-pix_fmt',{'4:2:0':'yuvj420p','4:2:2':'yuvj422p','4:4:4':'yuvj444p'}[controls.chroma]);
  } else if(id==='tiff') options.push('-c:v','tiff','-compression_algo',controls.method,'-pix_fmt','rgba');
  else if(id==='bmp') options.push('-c:v','bmp','-pix_fmt','bgr24');
  else if(id==='gif') {
    filters.push('format=rgba','split[a][b];[a]palettegen=max_colors='+controls.colors+':reserve_transparent=1[p];[b][p]paletteuse=dither='+controls.dither+':alpha_threshold='+controls.alphaThreshold);
    options.push('-c:v','gif','-loop',plays===1?-1:plays===0?0:plays-1,'-final_delay',Math.round(endDelay*100));
  } else options.push(...videoOptions(id,controls,meta,width,height,fps || meta.fps || 1));
  const output='result.'+format.ext;
  remove(output);
  if(format.kind==='animation' && id!=='gif') args.push('-enc_time_base','1:1000');
  if(id==='gif') args.push('-enc_time_base','1:100');
  if(format.kind==='video' && !meta.animated && fps) args.push('-r',fps);
  args.push('-vsync',fps && format.kind==='video' ? 'cfr' : 'vfr','-vf',filters.join(','),...options,output);
  run(args,onProgress);
  let bytes=fs.readFile(output);
  if(!bytes.length) throw new Error('The encoder returned an empty file.');
  if(id==='webp-animation' && meta.animated) {
    finishWebp(bytes,meta.duration,plays);
    fs.writeFile(output,bytes);
  }
  if(id==='theora' && meta.animated) {
    bytes=padTheora(bytes,Math.max(1,Math.round(meta.duration*fps)));
    fs.writeFile(output,bytes);
  }
  return {bytes,path:output};
}
