import {inputInventory} from './input-inventory.js';
import {createWorkbench} from './ui/workbench.js';
import {inspect,previewSource,playbackPreview,encode,formatsFor,inventory} from './media.js';
import {startSearch,measureProfile,rankCandidates,meetsGoal} from './search/index.js';
import {timestampsForSamples} from './codecs/metric.js';
import {configureTrials} from './parallelism.js';

const root=document.querySelector('#app');
let file=null,meta=null,formats=[],sourceController=null,job=null,selectionJob=null,sampleJob=null;
let activeOutput=null,selected=null,followsGoal=true,points=new Map(),sampleTimes=[],drawRequest=0,restartTimer=0;
let sourceUrls=[],outputUrls=[],sampleUrls=[],revision=0,lastSettings=null;
let sliderJob=null;
let searchStats=null;
const version='nyades-optimizer-1.0-metric-5';
const tr=(en,ru)=>({en,ru});
const msg=(error)=>error?.message||String(error);
const blobURL=(blob,owner)=>{const u=URL.createObjectURL(blob);owner.push(u);return u;};
const release=urls=>{for(const u of urls)URL.revokeObjectURL(u);urls.length=0;};
const isCurrent=(controller)=>controller&&!controller.signal.aborted;
const guessKind=m=>m.kind??(m.animated?'animation':'still');
const goalOf=s=>({type:s.goal.mode,value:s.goal.mode==='size'?s.goal.targetBytes:s.goal.targetSimilarity*100});
const rows=()=>Array.from(points.values());
function list(settings){
  const formatsSet=new Set(settings.formats);
  return rows().filter(p=>formatsSet.has(p.profile.format)||(!followsGoal&&p.id===selected));
}
function ranked(settings){
  const candidates=list(settings),goal=goalOf(settings);
  const full=rankCandidates(candidates.filter(p=>p.stage==='full'),goal);
  const sampled=rankCandidates(candidates.filter(p=>p.stage!=='full'),goal);
  return [...full.filter(p=>meetsGoal(p,goal)),...sampled.filter(p=>meetsGoal(p,goal)),
    ...full.filter(p=>!meetsGoal(p,goal)),...sampled.filter(p=>!meetsGoal(p,goal))];
}
function redraw(){
  if(drawRequest)return;
  drawRequest=requestAnimationFrame(()=>{
    drawRequest=0;
    const entries=ranked(ui.getSettings());
    if(followsGoal&&!job){const next=entries[0]?.id??null;if(next!==selected){selected=next;activeOutput=null;}}
    ui.setPoints(entries,selected);
  });
}
function keep(point){
  const previous=points.get(point.id);
  if(point.stage==='full'||previous?.stage!=='full'){
    const {blob,preview,reference,...summary}=point;points.set(point.id,summary);
  }
  redraw();
}
function cancelSelection(){selectionJob?.abort();selectionJob=null;sampleJob?.abort();sampleJob=null;}
function stop(){
  if(!file)sourceController?.abort();sliderJob?.abort();sliderJob=null;
  clearTimeout(restartTimer);job?.abort();job=null;cancelSelection();
  if(searchStats)searchStats.finishedAt??=performance.now();
  ui.setProgress({state:'paused',stats:searchStats});
}
function resetUrls(){release(sourceUrls);release(outputUrls);release(sampleUrls);}
async function demo(type){
  const demos={still:['./src/ui/chromatic-loop.webp','chromatic-loop.webp','image/webp'],animation:['./assets/motion-study.png','motion-study.png','image/apng'],video:['./assets/chromatic-motion.mp4','chromatic-motion.mp4','video/mp4']};
  const item=demos[type]||demos.still;
  const token=++revision;
  try{
    const response=await fetch(item[0]);if(!response.ok)throw Error('The example could not be loaded.');
    const data=await response.blob();if(token===revision)await openFile(new File([data],item[1],{type:item[2]}));
  }catch(e){if(token===revision)ui.setError(msg(e));}
}
function displayable(url,mime,kind,signal){
  return new Promise(resolve=>{
    if(signal?.aborted){resolve(false);return;}
    const video=kind==='video',node=video?document.createElement('video'):new Image();
    const event=video?'loadeddata':'load';
    let timeout;
    const done=value=>{
      clearTimeout(timeout);node.removeEventListener(event,ok);node.removeEventListener('error',bad);
      signal?.removeEventListener('abort',bad);
      if(video){node.removeAttribute('src');node.load();}
      resolve(value);
    };
    const ok=()=>done(true),bad=()=>done(false);
    node.addEventListener(event,ok,{once:true});node.addEventListener('error',bad,{once:true});
    signal?.addEventListener('abort',bad,{once:true});
    if(video){node.muted=true;node.preload='auto';}
    timeout=setTimeout(bad,3500);node.src=url;
  });
}
function clearFile(){
  revision++;sourceController?.abort();stop();resetUrls();
  sourceController=null;lastSettings=null;searchStats=null;
  cancelAnimationFrame(drawRequest);drawRequest=0;
  file=null;meta=null;formats=[];activeOutput=null;selected=null;points=new Map();sampleTimes=[];followsGoal=true;
  ui.setSource(null);ui.setFormats([]);ui.setError('');ui.setProgress({state:'idle'});
}
async function openFile(input){
  if(!(input instanceof File))return;
  clearFile();
  const controller=sourceController=new AbortController(),{signal}=controller;
  ui.setProgress({state:'loading',message:tr('Reading the source…','Читаю исходный файл…')});
  try{
    const m=await inspect(input,{signal});signal.throwIfAborted();m.kind=guessKind(m);
    const available=await formatsFor(input,m);signal.throwIfAborted();
    if(!available.length)throw Error('No compatible output encoders are available for this source.');
    const originalUrl=blobURL(input,sourceUrls);
    const actualSvg=!!m.vector;
    let url=originalUrl,displayMime=input.type,posterOnly=false;
    if(actualSvg || (m.backend!=='browser' && !(await displayable(url,input.type,m.kind,signal)))){
      const playable=await playbackPreview(input,m,{signal});
      const display=playable??await previewSource(input,m,{signal});signal.throwIfAborted();
      url=blobURL(display,sourceUrls);displayMime=display.type||'image/png';posterOnly=!playable&&m.animated;
    }
    signal.throwIfAborted();file=input;meta=m;formats=available;
    const preferred=m.vector?['svg','svgz']:m.kind==='video'?['native-h264','native-av1','h264','vp9']:m.animated?['webp-animation','apng','gif']:['webp-pro','mozjpeg','oxipng','avif'];
    ui.setSource({...m,name:input.name,bytes:input.size,url,originalMime:m.sourceFormat?.toUpperCase()||input.type||m.mime||m.format,mime:displayMime,posterOnly,kind:m.kind});
    ui.setInitialBudget?.(input.size);
    const defaults=preferred.filter(id=>available.some(f=>f.id===id && !(m.hasAlpha && f.alpha===false)));
    ui.setFormats(available,defaults.length?defaults:[available[0].id]);
    const all=await inventory();signal.throwIfAborted();
    ui.setInventory([...new Map([...all,...available].map(f=>[f.id,f])).values()]);
    if(m.vectorTiming==='unmeasurable')ui.setError(tr('This SVG uses event-driven timing. The optimizer cannot verify the same playback timeline.','В этом SVG время зависит от событий. Проверить совпадение воспроизведения невозможно.'));
    lastSettings=ui.getSettings();
    if(m.vectorTiming!=='unmeasurable'&&lastSettings.formats.length)void runSearch(lastSettings,ui.usesSuggestedBudget());
    else ui.setProgress({state:'idle'});
    if(m.animated&&m.duration>0)void buildStrip(controller);
  }catch(e){
    if(signal.aborted)return;
    ui.setProgress({state:'idle'});
    ui.setError({...tr('Could not open “'+input.name+'”. Choose another image, animation or video.','Не удалось открыть «'+input.name+'». Выберите другое изображение, анимацию или видео.'),detail:msg(e)});
  }
}
async function buildStrip(controller){
  const items=[],input=file,m=meta;
  sampleTimes=m.vector&&m.frames===0?Array.from({length:5},(_,i)=>i*Math.max(0,m.duration-.001)/4):timestampsForSamples(m,Math.min(5,m.frames||5));
  try{
    for(const time of sampleTimes){
      const blob=await previewSource(input,m,{time,maxEdge:192,signal:controller.signal});
      controller.signal.throwIfAborted();items.push({url:blobURL(blob,sourceUrls),time});ui.setSamples([...items]);
    }
  }catch(e){if(!controller.signal.aborted)console.warn('Frame strip:',msg(e));}
}
function jobOptions(settings,signal,all=formats.filter(f=>settings.formats.includes(f.id))){
  const p=settings.profile,base={...p,fixedScale:settings.locks.scale,fixedFps:settings.locks.fps,fixedCodec:settings.locks.codec};
  // Encoder-specific edits belong to the relevant format, not a similarly named slider in another codec.
  const baseByFormat={...settings.baseByFormat,[p.format]:p};
  return {file,metadata:meta,formats:all,base:{scale:base.scale,fps:base.fps,fixedScale:base.fixedScale,fixedFps:base.fixedFps,fixedCodec:base.fixedCodec},baseByFormat,
    goal:goalOf(settings),signal,encode,engineVersion:version,cacheSettings:navigator.userAgent,
    sampleFrames:settings.sampleCount,concurrency:configureTrials(settings.concurrency,meta,file.size,all.length)};
}
async function runSearch(settings=ui.getSettings(),suggestedBudget=false){
  if(!file||!settings.formats.length)return;
  clearTimeout(restartTimer);job?.abort();cancelSelection();const controller=job=new AbortController();
  const opts=jobOptions(settings,controller.signal);
  if(activeOutput && (!settings.formats.includes(activeOutput.point.profile.format)||!meetsGoal(activeOutput.point,opts.goal))){
    activeOutput=null;selected=null;ui.setSelected(null);ui.setDownload(null);
  }
  const seen=new Set();
  const stats={startedAt:performance.now(),variants:0,continuous:settings.continuous};
  searchStats=stats;
  followsGoal=true;lastSettings=settings;ui.setError('');ui.setProgress({state:'searching',stats});
  try{
    let extend=false;
    do {
      let firstPreview;
      const result=await startSearch({...opts,extend,budget:Math.max(12,Math.min(150,opts.formats.length*6)),finalists:Math.max(3,Math.min(8,opts.formats.length)),onFirstResult(point){
        if(!isCurrent(controller)||!followsGoal||activeOutput)return;
        selected=point.id;ui.setPoints(ranked(settings),selected);
        firstPreview=showResult(point,controller.signal).then(()=>{
          if(isCurrent(controller)&&activeOutput?.point.id===point.id)stats.firstReadyMs??=performance.now()-stats.startedAt;
        }).catch(()=>{});
      },onUpdate(event){
        if(!isCurrent(controller))return;
        if(event.type==='candidate'){
          const point=event.candidate;
          seen.add(point.id);stats.variants=seen.size;
          stats.latest={format:formats.find(f=>f.id===point.profile.format)?.label??point.profile.format,bytes:point.bytes,score:point.score,estimated:point.stage!=='full'&&meta.animated,cached:point.cached};
          keep(point);
        }
        if(event.type==='candidate'||event.type==='progress'||event.type==='start'){
          const stage=event.stage==='full'?'verifying':'searching';
          const pct=Number.isFinite(event.progress)?' '+Math.round(event.progress*100)+'%':'';
          const current=formats.find(f=>f.id===event.profile?.format)?.label;
          ui.setProgress({state:stage,stats,completed:event.completed,total:event.total,detail:current?tr(current+' · '+(stage==='verifying'?'full encode':'trial')+pct,current+' · '+(stage==='verifying'?'полный файл':'проба')+pct):undefined});
        }
      }});
      await firstPreview;
      controller.signal.throwIfAborted();
      let output=result.best;
      if(!output && followsGoal && suggestedBudget && result.closest && result.closest.bytes<file.size){
        output=await measureProfile({...opts,profile:result.closest.profile,stage:'full'});
        controller.signal.throwIfAborted();
      }
      if(output&&followsGoal&&activeOutput?.point.id!==output.id){
        selected=output.id;ui.setPoints(ranked(settings),selected);await showResult(output,controller.signal);
        if(activeOutput?.point.id===output.id)stats.firstReadyMs??=performance.now()-stats.startedAt;
      }
      controller.signal.throwIfAborted();
      if(!output&&followsGoal){activeOutput=null;selected=result.closest?.id??null;ui.setPoints(ranked(settings),selected);ui.setDownload(null);}
      let status;
      const noSavings=!output && suggestedBudget && result.closest?.bytes>=file.size;
      if(noSavings){
        status=tr('The original is already as small as or smaller than the versions tested.','Оригинал уже весит столько же или меньше проверенных вариантов.');
      }else if(!output && result.closest){
        status=settings.goal.mode==='size'
          ? tr('No verified result fits the size limit. Increase the limit or try another format.','Проверенные файлы пока не достигли цели. Увеличьте лимит размера или выберите другой формат.')
          : tr('No verified result reaches this similarity. Lower the minimum or try another format.','Проверенные файлы пока не достигли цели. Снизьте минимальное сходство или выберите другой формат.');
      }
      if(result.errors.length){
        const error=result.errors[0];ui.setError(tr(result.errors.length+' trial(s) failed. '+error.profile.format+' — '+error.message,'Не удалось завершить '+result.errors.length+' проб. '+error.profile.format+' — '+error.message));
      }
      if(!settings.continuous||result.exhausted||(!result.sampleJobs&&extend)||(!result.candidates.length&&result.errors.length)){
        stats.finishedAt=performance.now();
        ui.setProgress({state:'done',message:status,noSavings,stats});break;
      }
      extend=true;
      await new Promise(resolve=>setTimeout(resolve,30));
    }while(!controller.signal.aborted);
  }catch(e){if(isCurrent(controller)){stats.finishedAt=performance.now();ui.setProgress({state:'paused',stats});ui.setError(msg(e));}}
  finally{if(job===controller)job=null;}
}
async function showResult(point,signal){
  if(!point.blob)return;
  const type=formats.find(f=>f.id===point.profile.format);
  if(!type)return;
  const tmp=[];
  let ready=false;
  try{
    const url=blobURL(point.blob,tmp);
    const output=new File([point.blob],'output.'+type.ext,{type:point.blob.type||type.mime});
    let view={url,mime:output.type,kind:type.kind,width:point.width,height:point.height};
    if(['svg','svgz'].includes(type.id)||!(await displayable(url,output.type,type.kind,signal))){
      signal.throwIfAborted();
      const m=await inspect(output,{signal});
      const playable=await playbackPreview(output,m,{signal});
      const display=playable??await previewSource(output,m,{signal,maxEdge:Math.max(m.width,m.height)});
      view={...view,url:blobURL(display,tmp),mime:display.type,kind:playable?m.kind:'still',posterOnly:!playable&&m.animated};
    }
    signal.throwIfAborted();
    if(selected!==point.id)return;
    const name=file.name.replace(/\.[^.]+$/,'')+'-optimized.'+type.ext;
    activeOutput={point,output,view};const old=outputUrls;outputUrls=tmp;ready=true;
    ui.setPreview(view);ui.setDownload({url,name,bytes:point.bytes,similarity:point.score/100});release(old);
  }finally{if(!ready)release(tmp);}
}
async function verify(profile,id=null){
  if(!file||!profile)return;
  stop();followsGoal=false;const controller=selectionJob=new AbortController();
  ui.setProgress({state:'verifying',stats:searchStats});ui.setError('');
  try{
    const format=formats.find(f=>f.id===profile.format);if(!format)return;
    const settings=ui.getSettings(),options=jobOptions(settings,controller.signal,[format]);
    const point=await measureProfile({...options,base:{scale:profile.scale,fps:profile.fps,fixedScale:true,fixedFps:true,fixedCodec:true},profile,stage:'full'});
    controller.signal.throwIfAborted();keep(point);selected=point.id;
    ui.setPoints(ranked({...settings,formats:[...new Set([...settings.formats,profile.format])]}),selected);
    await showResult(point,controller.signal);controller.signal.throwIfAborted();
    ui.setProgress({state:'done',message:tr('Selected file ready.','Выбранный файл готов.'),stats:searchStats});
  }catch(e){if(!controller.signal.aborted){ui.setProgress({state:'idle'});ui.setError(msg(e));}}
  finally{if(selectionJob===controller)selectionJob=null;}
}
function pick(id){
  const p=points.get(id);if(!p)return;
  followsGoal=false;selected=id;ui.setProfile?.(p.profile);ui.setSelected(id);
  if(activeOutput?.point.id===id){return;}
  if(p.stage==='full')void verify(p.profile,id);
  else {cancelSelection();activeOutput=null;ui.setDownload(null);}
}
function settingsChanged(settings){
  const previous=lastSettings;lastSettings=settings;
  if(!file)return;
  const goalChanged=previous && JSON.stringify(previous.goal)!==JSON.stringify(settings.goal);
  if(goalChanged)followsGoal=true;
  if(previous?.sampleCount!==settings.sampleCount){for(const [id,p] of points)if(p.stage==='sample')points.delete(id);}
  redraw();
  sliderJob?.abort();clearTimeout(restartTimer);
  if(job||goalChanged&&points.size){
    job?.abort();cancelSelection();
    restartTimer=setTimeout(()=>void runSearch(settings),350);
  }else if(previous && JSON.stringify(previous.profile)!==JSON.stringify(settings.profile)){
    restartTimer=setTimeout(async()=>{
      const controller=sliderJob=new AbortController();
      try{
        const format=formats.find(f=>f.id===settings.profile.format);
        if(!format)return;
        const point=await measureProfile({...jobOptions(settings,controller.signal,[format]),stage:'sample',profile:settings.profile});
        if(!controller.signal.aborted)keep(point);
      }catch(e){if(!controller.signal.aborted)ui.setError(msg(e));}
      finally{if(sliderJob===controller)sliderJob=null;}
    },220);
  }
}
function outputChanged(settings){
  if(!file)return;
  stop();
  followsGoal=true;
  lastSettings=settings;
  const compatible=activeOutput&&settings.formats.includes(activeOutput.point.profile.format)&&meetsGoal(activeOutput.point,goalOf(settings));
  if(!compatible){
    selected=null;activeOutput=null;
    ui.setDownload(null);ui.setPreview(null);release(outputUrls);
  }
  ui.setPoints(ranked(settings),selected);
  searchStats=null;ui.setProgress({state:'idle'});
  if(settings.formats.length && meta.vectorTiming!=='unmeasurable'){
    restartTimer=setTimeout(()=>void runSearch(settings,ui.usesSuggestedBudget()),150);
  }
}
async function sample(index){
  sampleJob?.abort();sampleJob=null;release(sampleUrls);
  if(index<0){ui.setSamplePreview?.(null);if(activeOutput)ui.setPreview(activeOutput.view);return;}
  if(!file||!meta)return;
  const controller=sampleJob=new AbortController(),chosen=activeOutput,time=sampleTimes[index]??0;
  try{
    const original=await previewSource(file,meta,{time,signal:controller.signal});
    controller.signal.throwIfAborted();ui.setSamplePreview?.({url:blobURL(original,sampleUrls),time});
    if(!chosen)return;
    const resultMeta=await inspect(chosen.output,{signal:controller.signal});
    const blob=await previewSource(chosen.output,resultMeta,{signal:controller.signal,time});controller.signal.throwIfAborted();
    ui.setPreview({url:blobURL(blob,sampleUrls),mime:'image/png',kind:'still',sampled:true,width:resultMeta.width,height:resultMeta.height});
  }catch(e){if(!controller.signal.aborted)ui.setError(msg(e));}
}
const ui=createWorkbench(root,{onFile:openFile,onRemove:clearFile,onDemo:demo,onSearch:runSearch,onStop:stop,onSettings:settingsChanged,onOutputChange:outputChanged,onPoint:pick,onExport:id=>verify(points.get(id)?.profile,id),onManual:s=>verify(s.profile),onSample:sample});
inventory().then(items=>{ui.setInventory(items);ui.setImportInventory(inputInventory(items));}).catch(e=>ui.setError(msg(e)));
