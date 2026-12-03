const range = (key, label, min, max, value) => ({ key, label, min, max, step: 1, value });
const select = (key, label, options, value) => ({ key, label, options, value });
const quality = range('quality', 'Quality', 1, 100, 80);
const compression = range('compression', 'Compression effort', 0, 9, 6);
const prediction = select('predictor', 'PNG filter', ['none', 'sub', 'up', 'avg', 'paeth', 'mixed'], 'mixed');
const webp = [quality, range('effort', 'Compression effort', 0, 6, 4)];
const colors = range('colors', 'Palette colors', 4, 256, 256);
const audio = range('audioBitrate', 'Audio bitrate (kbps)', 32, 320, 128);
const interval = range('keyInterval', 'Keyframe interval (frames)', 1, 600, 120);
const x26x = [quality, select('preset', 'Encoder preset', ['ultrafast','superfast','veryfast','faster','fast','medium','slow'], 'veryfast'), interval, audio];
const vpx = [quality, range('speed', 'Encoding speed', 0, 5, 4), interval,range('audioBitrate','Opus bitrate (kbps)',32,256,128)];
const still = (id, label, mime, controls, alpha = true, ext = id) => ({id, label, mime, ext, controls, alpha, kind: 'still'});
const animation = (id, label, mime, ext, controls) => ({id, label, mime, ext, controls, alpha:true, kind:'animation'});
const video = (id, label, mime, ext, controls, alpha = false) => ({id, label, mime, ext, controls, alpha, kind:'video'});

export const formats = [
  still('webp', 'WebP', 'image/webp', webp),
  still('avif', 'AVIF', 'image/avif', [quality, range('qualityAlpha','Alpha quality',1,100,95), range('speed','Encoding speed',0,10,7), select('chroma','Chroma sampling',['4:2:0','4:2:2','4:4:4'],'4:2:0'), range('sharpness','Sharpness',0,7,0)]),
  still('jpeg', 'JPEG', 'image/jpeg', [quality,select('chroma','Chroma sampling',['4:2:0','4:2:2','4:4:4'],'4:2:0')], false, 'jpg'),
  still('png','PNG','image/png',[compression,prediction]),
  still('jxl','JPEG XL','image/jxl',[quality,range('effort','Compression effort',1,9,5),range('decodingSpeedTier','Decoding speed tier',0,4,0),select('progressive','Progressive rendering',['off','on'],'off')]),
  still('heic','HEIC / HEIF','image/heic',[quality,range('effort','Compression effort',1,7,3)]),
  still('webp-lossless','WebP lossless','image/webp',[range('effort','Compression effort',0,6,5)],true,'webp'),
  still('tiff','TIFF','image/tiff',[select('method','Compression',['deflate','lzw','packbits','raw'],'deflate')]),
  still('bmp','BMP','image/bmp',[],false),
  animation('webp-animation','Animated WebP','image/webp','webp',webp),
  animation('gif','GIF','image/gif','gif',[colors,select('dither','Dithering',['sierra2_4a','floyd_steinberg','bayer','none'],'sierra2_4a'),range('alphaThreshold','Transparency threshold',0,255,128)]),
  animation('apng','APNG','image/apng','png',[compression,prediction]),
  video('h264','H.264 / MP4','video/mp4','mp4',x26x),
  video('vp9','VP9 / WebM','video/webm','webm',vpx,true),
  video('vp8','VP8 / WebM','video/webm','webm',vpx,true),
  video('h265','HEVC / MP4','video/mp4','mp4',x26x),
  video('mpeg4','MPEG-4 Part 2 / MP4','video/mp4','mp4',[quality,interval,audio]),
  video('mpeg1','MPEG-1 / Matroska','video/x-matroska','mkv',[quality,interval,audio]),
  video('mpeg2','MPEG-2 / Matroska','video/x-matroska','mkv',[quality,interval,audio]),
  video('ffv1','FFV1 lossless / Matroska','video/x-matroska','mkv',[select('coder','Entropy coding',['rice','range'],'range')],true),
  video('prores','Apple ProRes / MOV','video/quicktime','mov',[select('proresProfile','ProRes profile',['proxy','lt','standard','hq','4444'],'4444')],true),
  video('mjpeg','Motion JPEG / AVI','video/x-msvideo','avi',[quality]),
  video('theora','Theora / Ogg','video/ogg','ogv',[quality,interval,range('audioQuality','Vorbis audio quality',0,10,5)]),
  video('wmv','WMV2 / ASF','video/x-ms-wmv','wmv',[quality,interval,audio]),
  video('h263','H.263+ / AVI','video/x-msvideo','avi',[quality,interval,audio]),
  video('dv','DV PAL / AVI (720 × 576, 25 fps)','video/x-msvideo','avi',[]),
  video('dnxhr','Avid DNxHR / MOV (minimum 256 × 120)','video/quicktime','mov',[select('dnxProfile','DNxHR profile',['dnxhr_lb','dnxhr_sq','dnxhr_hq','dnxhr_hqx','dnxhr_444'],'dnxhr_sq')]),
  video('cineform','GoPro CineForm / MOV','video/quicktime','mov',[range('cineQuality','CineForm quality',0,12,8)],true),
  video('huffyuv','HuffYUV / AVI','video/x-msvideo','avi',[select('predictor','Predictor',['left','plane'],'left')],true),
  video('utvideo','Ut Video / AVI','video/x-msvideo','avi',[range('predictor','Predictor (none / left / gradient / median)',0,3,1)],true),
  video('qtrle','QuickTime Animation / MOV','video/quicktime','mov',[],true),
  video('mjp2','Motion JPEG 2000 / MOV','video/quicktime','mov',[range('ratio','Compression ratio',1,60,8)]),
  video('flv1','Sorenson Spark / FLV','video/x-flv','flv',[quality,interval,audio]),
  video('rv20','RealVideo 2 / RealMedia','application/vnd.rn-realmedia','rm',[quality,interval,audio]),
  video('wmv1','WMV1 / ASF','video/x-ms-wmv','wmv',[quality,interval,audio]),
  video('mpeg4-avi','MPEG-4 Part 2 / AVI','video/x-msvideo','avi',[quality,interval,audio]),
  video('h264-ts','H.264 / MPEG-TS','video/mp2t','ts',x26x),
  video('h263-3gp','H.263 / 3GP (standard frame sizes)','video/3gpp','3gp',[quality,interval,audio]),
];

export function settings(profile) {
  const format = formats.find(({id}) => id === profile.format);
  if (!format) throw new Error('Unrecognized output format.');
  const values = {};
  for (const control of format.controls) {
    const input = profile[control.key] ?? control.value;
    if (control.options) values[control.key] = control.options.includes(input) ? input : control.value;
    else values[control.key] = Math.round(Math.max(control.min, Math.min(control.max, Number.isFinite(+input) ? +input : control.value)));
  }
  return {format, values};
}
