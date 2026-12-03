import {desktopFormats,desktopReaders} from './desktop/formats.js';

export function inputInventory(formats){
  const entries=new Map();
  function add(id,label,ext,kind,note){
    const key=kind+'/'+id;
    if(!entries.has(key))entries.set(key,{id,label,ext,kind,note});
  }
  for(const f of [...formats,...desktopFormats]){
    if(f.kind!=='video'){
      const id=f.ext==='jpg'?'jpeg':f.ext;
      const mediaName=({jpg:'JPEG',png:f.kind==='still'?'PNG':'APNG',webp:f.kind==='still'?'WebP':'Animated WebP'})[f.ext];
      add(id,mediaName||f.label.replace(/ ·.*/,''),f.ext,f.kind);
    }
  }
  const decoders=new Map();
  add('jxr','JPEG XR','jxr / .wdp / .hdp','still');
  add('bpg','BPG','bpg','still');
  add('bpg','Animated BPG','bpg','animation');
  add('metafile','Windows metafile','emf / .emz / .wmf / .wmz','still');
  add('pdf-art','PDF / Illustrator','pdf / .ai','still',{en:'First page of a PDF-compatible document',ru:'Первая страница PDF-совместимого документа'});
  for(const [ext,codec] of desktopReaders){if(!decoders.has(codec))decoders.set(codec,[]);decoders.get(codec).push(ext);}
  for(const [name,extensions] of decoders){
    if(extensions.some(ext=>entries.has('still/'+ext)||entries.has('animation/'+ext)))continue;
    add(name,name,extensions.join(' / .'),'still');
  }
  for(const [id,title,ext] of [
    ['mp4','MPEG-4 / ISO BMFF','mp4 / .m4v'],['mov','QuickTime','mov'],['mkv','Matroska','mkv'],
    ['webm','WebM','webm'],['avi','AVI','avi'],['asf','Windows Media / ASF','wmv / .asf'],
    ['mpeg','MPEG program stream','mpg / .mpeg / .vob'],['ts','MPEG transport stream','ts / .m2ts'],
    ['ogg','Ogg video','ogv / .ogg'],['flv','Flash Video','flv'],['3gp','3GPP','3gp / .3g2'],
    ['rm','RealMedia','rm / .rmvb'],['mxf','Material Exchange Format','mxf']
  ])add(id,title,ext,'video');
  return [...entries.values()];
}
