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
      add(id,f.coder||f.label.replace(/ ·.*/,''),f.ext,f.kind);
    }
  }
  const decoders=new Map();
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
