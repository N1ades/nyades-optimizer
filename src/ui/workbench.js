import { icon } from './icons.js'
import { phrases } from './strings.js'
import { similarityScale } from './similarity-scale.js'

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const num = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value,min,max) => Math.min(max,Math.max(min,value))
const unitLabel=(unit,language)=>language==='ru'?({B:'Б',KB:'КБ',MB:'МБ',GB:'ГБ'}[unit]||unit):unit
const fileBytes = (input,language='en') => {
  const size = Number(input)
  if (!Number.isFinite(size) || size < 0) return '—'
  const units=['B','KB','MB','GB']
  if (size < 1000) return `${size}\u00a0${unitLabel('B',language)}`
  const power = Math.min(3, Math.floor(Math.log10(size) / 3))
  const value = size / (1000 ** power)
  return `${value.toLocaleString(language,{maximumFractionDigits:value >= 100 ? 0 : value >= 10 ? 1 : 2})}\u00a0${unitLabel(units[power],language)}`
}
const selected = (ids, id) => ids.includes(id) ? ' checked' : ''
const scoreOf = point => Number.isFinite(point?.score) ? point.score : Number.isFinite(point?.similarity) ? point.similarity * 100 : NaN
const isFull = point => point?.stage === 'full' || point?.verified === true
const activeJob = state => ['loading','searching','verifying'].includes(state)
const outputType = format => format.mime==='image/apng'?'APNG':format.ext.toUpperCase()
const commonTypes = ['JPG','PNG','WEBP','GIF','APNG','MP4','WEBM','AVIF','SVG','SVGZ']
const discordEncoders = {still:['mozjpeg','oxipng'],animation:['gif'],video:['h264','native-h264']}
const seconds = value => {
  const t = Math.max(0,Number(value)||0)
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2,'0')}.${Math.floor(t*10)%10}`
}

import {installSelectMenu} from './select-menu.js'

export function createWorkbench(root, handlers = {}) {
  installSelectMenu(root)
  let progressClock
  let theme='system'
  try {theme=localStorage.getItem('optimizer.theme')||theme}catch{}
  function applyTheme(value){
    theme=['dark','light','system'].includes(value)?value:'system'
    document.documentElement.dataset.theme=theme
  }
  applyTheme(theme)
  let language
  try {language = localStorage.getItem('nyades.optimizer.language')} catch {}
  if (!['ru','en'].includes(language)) language = navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en'
  const state = {
    source:null, formats:[], inventory:null, imports:[], libraryTab:'output', samples:[], sampleIndex:-1, samplePreview:null, points:[], selectedId:null,
    preview:null, previewStale:false, download:null, progress:{state:'idle'}, error:'',
    mode:'size', size:1, unit:'MB', similarity:95, formatsSelected:[], editFormat:'', entryTargetOpen:false,
    wantedTypes:null, defaultFormats:[], discord:false, moreTypes:false,
    values:{}, locks:{scale:true,fps:true,codec:false}, sampleCount:4, scale:100, fps:0,
    view:'swipe', zoom:'fit', wipe:50, showAll:false, expert:false, continuous:false, concurrency:0, targetEdited:false, expanded:false, playing:false, audio:'muted'
  }
  const localized = value => value && typeof value === 'object' ? value[language] || value.en || value.ru || '' : value
  const t = key => phrases[key]?.[language === 'ru' ? 1 : 0] ?? key
  const $ = selector => root.querySelector(selector)
  const el = key => root.querySelector(`[data-el="${key}"]`)
  const formatById = id => state.formats.find(format => format.id === id)
  const trialLabel = point => isFull(point)?'verified':state.source?.animated&&!state.source.vector?'sampled':'trial'
  const scorePercent=(value,minDigits=0)=>value.toLocaleString(language,{
    minimumFractionDigits:minDigits,
    maximumFractionDigits:value>=100?minDigits:clamp(2-Math.floor(Math.log10(100-value)),2,14)
  })+'%'
  const selectedPoint = () => state.points.find(point => String(point.id) === String(state.selectedId))
  const call = (name,...args) => handlers[name]?.(...args)
  const uiButton = (action,name,ic,cls = 'button subtle',attrs='') => `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${ic ? icon(ic) : ''}<span>${t(name)}</span></button>`
  const iconButton = (action,name,ic,attrs='') => `<button type="button" class="icon-button" data-action="${action}" title="${t(name)}" aria-label="${t(name)}" ${attrs}>${icon(ic)}</button>`
  const nativeData = (key,id=key) => `data-el="${key}" id="ny-${id}"`
  const automaticSize = () => state.mode==='size'&&!state.targetEdited
  function settings() {
    const format = formatById(state.editFormat)
    const profile = {format:state.editFormat,scale:state.scale,fps:state.fps}
    for (const control of format?.controls ?? []) {
      const current = state.values[format.id]?.[control.key] ?? control.value ?? control.default
      if (current !== undefined) profile[control.key] = current
    }
    return {
      goal:{mode:state.mode,targetBytes:automaticSize()&&state.source?Math.max(0,state.source.bytes-1):Math.max(1,Math.round(state.size*multiplier())),targetSimilarity:state.similarity/100},
      automaticSize:automaticSize(),
      formats:[...state.formatsSelected], profile, continuous:state.continuous, concurrency:state.concurrency, baseByFormat:Object.fromEntries(Object.entries(state.values).map(([id,values])=>[id,{...values}])), expert:state.expert, locks:{...state.locks}, sampleCount:state.sampleCount
    }
  }
  const changed = () => { renderActions(); syncPresetButtons(); syncFileTarget(); if(state.points.length)renderResults(); call('onSettings',settings()) }
  let resultMarkup=''
  function shell() {
    resultMarkup=''
    const comparing=el('options')?.open ?? false
    document.documentElement.lang = language
    document.title = t('title')
    root.innerHTML = `
      <header class="masthead"><div class="mast-inner">
        <h1>${t('title')}</h1>
        <div class="mast-actions">${uiButton('library','library','book','mast-link',`aria-label="${t('library')}"`)}
          <label class="locale theme-control"><span>${t('theme')}</span>
            <select data-el="theme" aria-label="${t('theme')}">${['system','dark','light'].map(v=>`<option value="${v}">${t(v)}</option>`).join('')}</select>${icon('chevron',13)}
          </label>
          <label class="locale">${icon('globe',16)}
            <select data-el="language" aria-label="${t('language')}"><option value="en" data-label="English">EN</option><option value="ru" data-label="Русский">RU</option></select>${icon('chevron',13)}
          </label>
        </div></div></header>
      <main class="work-area" data-el="workArea">
        <details class="quick-guide"><summary>${t('guide')}</summary><ol>${['guideOpen','guideTarget','guideSave'].map(key=>`<li>${t(key)}</li>`).join('')}</ol></details>
        <div data-el="error" class="error-banner" role="alert" hidden></div>
        <div class="studio-layout">
          <section class="panel preview-panel" data-el="previewPanel" aria-labelledby="preview-title">
            <div class="panel-bar"><h2 id="preview-title">${icon('monitor')}${t('preview')}</h2><div class="panel-actions" data-el="previewTools"></div></div>
            <div class="stage" data-el="stage"></div>
            <div data-el="previewFooter"></div>
            <div data-el="progress" class="progress-message" hidden>
              <div class="search-summary"><strong data-el="progressTitle" role="status"></strong><span data-el="progressNumbers"></span></div>
              <div data-el="progressDetail" class="search-detail"></div>
              <progress data-el="progressMeter" hidden></progress>
            </div>
            <div class="sample-strip" data-el="samples" hidden></div>
          </section>
          <section class="panel results-panel" aria-labelledby="results-title">
            <div class="panel-bar"><h2 id="results-title" tabindex="-1">${icon('chart')}${t('results')}</h2></div>
            <div data-el="results"></div>
            <details class="result-options" data-el="options" hidden>
              <summary>${t('compareOptions')} <span data-el="count" class="result-count"></span></summary>
              <p class="comparison-hint">${t('compareHint')}</p>
              <div data-el="measurements"></div>
            </details>
          </section>
          <section class="panel settings-panel" aria-labelledby="settings-title">
            <h2 class="sr-only" id="settings-title">${t('settings')}</h2>
            <div class="output-shortcuts">
              <details class="output-picker"><summary>${t('outputTypes')} <strong data-el="typeSummary"></strong></summary><div data-el="typeChoices"></div></details>
              <div class="preset-buttons">${[20,50].map(n=>`<button type="button" class="button subtle" data-action="discord" data-limit="${n}">${n===20?'Discord':'Nitro Basic'} · ${n} ${unitLabel('MB',language)}</button>`).join('')}</div>
            </div>
            <p class="hint" data-el="typeHint" hidden>${t('noMatchingTypes')}</p>
            <button type="button" class="entry-target-toggle" data-action="entry-target" aria-controls="compression-settings">${icon('chevron',14)}<span>${t('entryTarget')}</span></button>
            <div class="settings-body" id="compression-settings">
              <fieldset class="goal-picker"><legend class="sr-only">${t('goal')}</legend><div class="goal-tabs" data-el="goal">
                <label><input type="radio" name="goal-mode" value="size">${icon('box',16)}<span>${t('size')}</span></label>
                <label><input type="radio" name="goal-mode" value="similarity">${icon('eye',17)}<span>${t('similarity')}</span></label>
              </div></fieldset>
              <div data-el="target"></div>
              <div data-el="searchAction" class="search-action"></div>
              <details class="format-disclosure"><summary>${t('encoders')} <span data-el="formatSummary"></span>${icon('chevron',14)}</summary><div data-el="formats"></div></details>
              <div data-el="formatNotes"></div>
              <details data-el="expert" class="expert"><summary>${icon('tune',15)}<span>${t('expert')}</span>${icon('chevron',15)}</summary><div data-el="expertBody" class="expert-body"></div></details>
            </div>
          </section>
        </div>
      </main>
      <dialog class="library-dialog" data-el="library" aria-labelledby="codec-title">
        <div class="panel-bar"><h2 id="codec-title">${icon('book')}${t('library')}</h2>${iconButton('dismiss-library','close','close')}</div>
        <div class="library-body" data-el="libraryBody"></div>
      </dialog>
      <input type="file" data-el="file" hidden>
      <div class="drop-curtain" aria-hidden="true">${icon('upload',36)} <strong>${t('drop')}</strong></div>`
    el('language').value = language
    el('options').open=comparing
    el('options').addEventListener('toggle',event=>{if(event.target.open)renderResults()})
    el('theme').value = theme
    el('expert').open = state.expert
    el('expert').addEventListener('toggle',event => {
      if (el('expert') !== event.target) return
      state.expert=event.target.open
    })
    el('library').addEventListener('click', event => { if (event.target === el('library')) el('library').close() })
    resize.disconnect()
    resize.observe(el('stage'))
    renderGoal(); renderFormats(); renderExpert(); renderPreview(); renderResults(); renderError(); renderProgress()
  }
  const multiplier=()=>({B:1,KB:1000,MB:1e6,GB:1e9}[state.unit])
  function syncSizeRange(){
    const slider=el('sizeRange')
    if(!slider)return
    const bytes=Math.max(1,Math.round(state.size*multiplier()))
    slider.max=String(Math.ceil(Math.log10(Math.max(10000000,(state.source?.bytes||0)*2,bytes))))
    slider.value=String(Math.log10(bytes))
    slider.setAttribute('aria-valuetext',`${bytes.toLocaleString(language)} B`)
    const hint=el('sizeContext')
    if(hint){
      if(automaticSize()){
        hint.textContent=t('autoSizeHint')
      }else if(state.source?.bytes){
        const before=state.source.bytes
        const original=language==='ru'?'Исходный файл':'Original file'
        const percent=Math.floor((1-bytes/before)*100)
        const reduction=percent>0?(language==='ru'?` · цель на ${percent}% меньше`:` · target ${percent}% smaller`):''
        hint.textContent=`${original}: ${fileBytes(before,language)}${reduction}`
      }else hint.textContent=t('sizeHint')
    }
    el('auto-size').hidden=automaticSize()
  }
  function renderGoal() {
    el('goal').querySelector(`[value="${state.mode}"]`).checked=true
    el('target').innerHTML = state.mode === 'size' ? `
      <label class="field-label" for="ny-size">${t('maxSize')}</label>
      <div class="number-field target-number"><input ${nativeData('size')} type="number" step="any" min="0.000001" value="${state.size}" required>
      <select aria-label="${t('targetUnit')}" data-el="unit">${['B','KB','MB','GB'].map(unit=>`<option${unit===state.unit?' selected':''}>${unit}</option>`).join('')}</select></div>
      <input data-el="sizeRange" class="range" type="range" min="0" max="9" step="0.001" aria-label="${t('sizeSlider')}">
      <p class="hint" data-el="sizeContext"></p>
      <button type="button" class="text-button" data-el="auto-size" data-action="auto-size">${t('useAutoSize')}</button>` : `
      <label class="field-label" for="ny-similarity">${t('minSimilarity')}</label>
      <div class="number-field target-number"><input ${nativeData('similarity')} type="number" step="0.1" min="0" max="100" value="${state.similarity}" required><span>%</span></div>
      <input data-el="simRange" class="range" type="range" min="0" max="100" step="0.1" value="${state.similarity}" aria-label="${t('minSimilarity')}">
      <p class="hint">${t('simHint')}</p>`
    syncSizeRange()
    syncFileTarget()
  }
  function setSourceSize(sourceBytes){
    if(!Number.isFinite(sourceBytes)||sourceBytes<=0)return
    state.unit=sourceBytes>=1e9?'GB':sourceBytes>=1e6?'MB':sourceBytes>=1000?'KB':'B'
    state.size=sourceBytes/multiplier()
  }
  function formatNotes() {
    if(!state.source)return ''
    const chosen=state.formats.filter(f=>state.formatsSelected.includes(f.id))
    const notes=[]
    const names=fs=>fs.slice(0,4).map(f=>f.label||f.id).join(', ')+(fs.length>4?` +${fs.length-4}`:'')
    const noAudio=chosen.filter(f=>f.kind!=='video'),opaque=chosen.filter(f=>f.alpha===false)
    if(state.source.hasAudio && noAudio.length)notes.push(names(noAudio)+' · '+t('silentOutput'))
    if(state.source.hasAlpha && opaque.length)notes.push(names(opaque)+' · '+t('opaqueOutput'))
    return notes.map(note=>`<p class="format-note">${esc(note)}</p>`).join('')
  }
  function updateFormatSummary(){
    const selected=state.formats.filter(f=>state.formatsSelected.includes(f.id))
    const types=[...new Set(selected.map(f=>(f.ext||f.id).toUpperCase()))]
    el('formatSummary').textContent=types.length>2?types.slice(0,2).join(', ')+' +'+(types.length-2):types.join(', ')||(state.source?t('selectFormat'):t('auto'))
    el('formats').closest('details').hidden=!state.source
    el('expert').hidden=!state.source
  }
  function discordIds(){
    const source=state.source
    return source?(discordEncoders[source.kind]||discordEncoders.still).filter(id=>id!=='mozjpeg'||!source.hasAlpha):Object.values(discordEncoders).flat()
  }
  function syncTypes(){
    const available=state.formats.filter(f=>f.available!==false && f.supported!==false)
    if(state.discord){
      state.formatsSelected=available.filter(f=>discordIds().includes(f.id)).map(f=>f.id)
    }else if(state.wantedTypes===null){
      state.formatsSelected=[...state.defaultFormats]
    }else{
      state.formatsSelected=state.wantedTypes.flatMap(type=>{
        const matches=available.filter(f=>outputType(f)===type)
        const preferred=matches.filter(f=>state.defaultFormats.includes(f.id))
        return (preferred.length?preferred:matches.slice(0,1)).map(f=>f.id)
      })
    }
    if(!state.formatsSelected.includes(state.editFormat))state.editFormat=state.formatsSelected[0]||''
  }
  function renderTypeChoices(){
    const catalog=(state.source?state.formats:state.inventory)||[]
    const available=catalog.filter(f=>f.available!==false && f.supported!==false)
    const types=[...new Set(available.map(outputType))]
    const picked=state.discord?[...new Set(available.filter(f=>discordIds().includes(f.id)).map(outputType))]:state.wantedTypes
    const main=commonTypes.filter(type=>types.includes(type))
    const other=types.filter(type=>!main.includes(type)).sort()
    const shown=state.moreTypes?[...main,...other]:[...main,...other.filter(type=>picked?.includes(type))]
    const summary=picked?.filter(type=>!state.source||types.includes(type))
    el('typeSummary').textContent=summary===undefined?t('auto'):summary?.join(', ')||t('selectFormat')
    el('typeChoices').innerHTML=`<div class="type-checks"><button type="button" data-action="auto-types" aria-pressed="${picked===null}">${t('auto')}</button>${shown.map(type=>`<label><input type="checkbox" data-output-type="${esc(type)}"${picked?.includes(type)?' checked':''}> ${esc(type)}</label>`).join('')}</div>${other.length?`<button type="button" class="text-button" data-action="more-types">${t(state.moreTypes?'showFormatsLess':'moreFormats')}</button>`:''}`
    el('typeHint').hidden=!state.source||state.formatsSelected.length>0
    syncPresetButtons()
  }
  function syncPresetButtons(){
    for(const button of root.querySelectorAll('[data-limit]')){
      button.setAttribute('aria-pressed',String(state.discord&&state.mode==='size'&&!automaticSize()&&settings().goal.targetBytes===Number(button.dataset.limit)*1e6))
    }
  }
  function commitTypes(){
    syncTypes();renderFormats();renderExpert();renderActions()
    call('onOutputChange',settings())
  }
  function reflectEncoders(){
    state.discord=false
    state.wantedTypes=[...new Set(state.formats.filter(f=>state.formatsSelected.includes(f.id)).map(outputType))]
    renderTypeChoices()
  }
  function renderFormats() {
    renderTypeChoices()
    updateFormatSummary()
    el('formatNotes').innerHTML=formatNotes()
    const formats = state.formats.filter(f=>f.supported!==false && f.available!==false)
    if (!formats.length) {
      el('formats').innerHTML=`<p class="format-placeholder">${t(state.source?'unavailable':'formatsEmpty')}</p>`; return
    }
    const selectedFormats=new Set(state.formatsSelected)
    const preferred=[...formats.filter(f=>selectedFormats.has(f.id)),...formats.filter(f=>!selectedFormats.has(f.id))]
    const visible=state.moreFormats ? formats : preferred.slice(0,6)
    el('formats').innerHTML=`<div class="format-chips">${visible.map(f=>`<label class="format-chip"><input type="checkbox" data-format="${esc(f.id)}"${selected(state.formatsSelected,f.id)}><span class="chip-check"></span><span>${esc(f.label || f.id)}</span></label>`).join('')}</div>
      ${formats.length>6 ? `<button type="button" class="text-button select-formats" data-action="more-formats">${state.moreFormats?t('showFormatsLess'):`${t('moreFormats')} (+${formats.length-6})`}</button>` : ''} ${formats.length>2 ? `<button type="button" class="text-button select-formats" data-action="all-formats">${t(state.formatsSelected.length===formats.length?'none':'all')}</button>` : ''}`
  }
  function optionValue(opt) {return typeof opt === 'object' && opt !== null ? opt.value ?? opt.id : opt}
  function codecControl(format,c) {
    const value=state.values[format.id]?.[c.key] ?? c.value ?? c.default ?? ''
    const label=phrases[c.key] ? t(c.key) : c.label || c.key
    const id=`encode-${esc(c.key)}`; let control
    const options=c.options ?? c.values
    if (Array.isArray(options)) control=`<select id="${id}" data-param="${esc(c.key)}">${options.map(o=>{const v=optionValue(o);return `<option value="${esc(v)}"${String(value)===String(v)?' selected':''}>${esc(typeof o==='object'?o.label??v:v)}</option>`}).join('')}</select>`
    else if (['boolean','checkbox','bool'].includes(c.type) || typeof value === 'boolean') control=`<input id="${id}" type="checkbox" data-param="${esc(c.key)}"${value?' checked':''}>`
    else control=`<input id="${id}" type="number" data-param="${esc(c.key)}" value="${esc(value)}" ${c.min!=null?`min="${esc(c.min)}"`:''} ${c.max!=null?`max="${esc(c.max)}"`:''} step="${esc(c.step??'any')}">`
    const slider=Number.isFinite(c.min)&&Number.isFinite(c.max)&&!Array.isArray(options)
      ? `<input type="range" class="param-slider" data-for-param="${esc(c.key)}" min="${esc(c.min)}" max="${esc(c.max)}" step="${esc(c.step??1)}" value="${esc(value)}" aria-label="${esc(label)} · ${t('slider')}">` : ''
    return `<div class="expert-row"><label for="${id}">${esc(label)}</label>${control}</div>${slider}`
  }
  function renderExpert() {
    const f=formatById(state.editFormat)
    const maxWorkers=Math.max(1,Math.min(32,navigator.hardwareConcurrency||2))
    const motion=state.source && state.source.kind!=='still' && (state.source.duration>0||['animation','video'].includes(state.source.kind))
    const row=(key,name,input)=>`<div class="expert-row"><label for="ny-${key}">${t(name)}</label>${input}</div>`
    const slider=(key,name,min,max,step=1)=>`<input class="param-slider" type="range" data-for-field="${key}" aria-label="${t(name)} · ${t('slider')}" min="${min}" max="${max}" step="${step}" value="${state[key]}">`
    const lock=(key,name)=>`<label class="check-line"><input type="checkbox" data-lock="${key}" ${state.locks[key]?'checked':''}>${t(name)}</label>`
    el('expertBody').innerHTML=`
      ${row('editFormat','format',`<select ${nativeData('editFormat')} ${!f?'disabled':''}>${state.formats.filter(f=>f.available!==false&&f.supported!==false).map(f=>`<option value="${esc(f.id)}"${state.editFormat===f.id?' selected':''}>${esc(f.label||f.id)}</option>`).join('')}</select>`)}
      ${row('scale','scale',`<div class="unit-input"><input ${nativeData('scale')} type="number" min="1" max="100" step="1" value="${Math.round(state.scale)}"><span>%</span></div>`)}
      ${slider('scale','scale',1,100)}${lock('scale','fixScale')}
      ${motion && !state.source.vector?`${row('fps','fpsHint',`<input ${nativeData('fps')} type="number" min="0" max="120" step="0.1" value="${state.fps}">`)}${slider('fps','fps',0,120,.1)}${lock('fps','fixFps')}`:''}
      ${motion?`${row('sampleCount','sampleCount',`<input ${nativeData('sampleCount')} type="number" min="1" max="24" step="1" value="${state.sampleCount}">`)}${slider('sampleCount','sampleCount',1,24)}`:''}
      ${(f?.controls || []).length ? `<div class="codec-params">${f.controls.map(c=>codecControl(f,c)).join('')}${lock('codec','fixCodec')}</div>` : ''}
      ${row('concurrency','concurrency',`<div class="unit-input"><input ${nativeData('concurrency')} type="number" min="0" max="${maxWorkers}" step="1" value="${state.concurrency}"><span data-el="autoWorkers">${state.concurrency?'':t('auto')}</span></div>`)}
      ${slider('concurrency','concurrency',0,maxWorkers)}
      <label class="check-line continuous"><input type="checkbox" data-el="continuous" ${state.continuous?'checked':''}>${t('continuous')}</label>
      ${handlers.onManual ? uiButton('manual','manual','play','button secondary manual-button',!f||!state.source?'disabled':'') : ''}`
  }
  function renderActions() {
    const p=state.progress.state, scope=el('searchAction')
    const busy=activeJob(p), canSearch=Boolean(state.source && state.formatsSelected.length)
    const invalid=el('target')?.querySelector('input:invalid')
    const cancellable=p==='searching'||p==='verifying'
    const action=cancellable?'stop':'search'; const label=p==='verifying'?'cancelEncode':p==='searching'?'stop':p==='paused'?'resume':'search'
    if(scope.firstElementChild?.dataset.action!==action) scope.innerHTML=uiButton(action,label,cancellable?'pause':'arrow','button run-button')
    const run=scope.firstElementChild
    if(run.querySelector('span').textContent!==t(label))run.querySelector('span').textContent=t(label)
    run.disabled=action==='search'&&(!canSearch||busy||Boolean(invalid))
    const manual=root.querySelector('[data-action="manual"]')
    if (manual) manual.disabled=!state.source||!state.editFormat||busy
  }
  function renderProgress() {
    renderActions()
    const {state:phase,message,detail,stats,completed,total}=state.progress
    const bar=el('progress')
    bar.dataset.phase=phase
    bar.hidden=!phase || phase==='idle'
    const running=activeJob(phase)
    if(running && stats && !stats.finishedAt){
      progressClock??=setInterval(renderSearchNumbers,500)
    }else{clearInterval(progressClock);progressClock=undefined}
    if(bar.hidden)return
    const label=stats && running && !stats.finishedAt?t('searching'):t(phase)
    const title=el('progressTitle')
    if(title.textContent!==label)title.textContent=label
    const parts=[localized(message)||localized(detail)]
    if(stats && running && stats.latest && !stats.finishedAt){
      const last=stats.latest
      const size=fileBytes(last.bytes,language)
      parts.push(`${t(last.cached?'cachedVersion':'lastVersion')} ${last.format} · ${last.estimated?'≈ ':''}${size} · ${scorePercent(last.score)}`)
    }else if(stats && !running){
      if(Number.isFinite(stats.firstReadyMs))parts.push(`${t('firstReady')} ${duration(stats.firstReadyMs)}`)
      const decode=selectedPoint()?.decodeMs
      if(state.download && Number.isFinite(decode))parts.push(`${t('decodeTime')} ${decode.toLocaleString(language,{maximumFractionDigits:1})} ${t('milliseconds')}`)
    }
    const details=el('progressDetail')
    details.textContent=parts.filter(Boolean).join('   ·   ')
    details.hidden=!details.textContent
    const meter=el('progressMeter')
    meter.hidden=!running
    meter.setAttribute('aria-label',label)
    if(total>0 && Number.isFinite(completed)){meter.max=total;meter.value=completed}
    else meter.removeAttribute('value')
    renderSearchNumbers()
  }
  function duration(ms){
    return `${(ms/1000).toLocaleString(language,{maximumFractionDigits:1})} ${t('seconds')}`
  }
  function renderSearchNumbers(){
    const {stats,completed,total}=state.progress
    const parts=[]
    if(stats){
      const elapsed=(stats.finishedAt??performance.now())-stats.startedAt
      parts.push(`${t('variantsCount')} ${stats.variants}`,`${t('elapsedTime')} ${duration(elapsed)}`)
      if(!stats.finishedAt && !stats.continuous && completed>0 && completed<total && elapsed>=500){
        parts.push(`${t('eta')} ≈ ${duration(elapsed*(total-completed)/completed)}`)
      }
    }
    el('progressNumbers').textContent=parts.join('   ·   ')
  }
  function renderError() {
    const box=el('error'); box.hidden=!state.error
    const detail=state.error?.detail
    box.innerHTML=state.error ? `<div>${esc(localized(state.error))}${detail?`<details><summary>${t('details')}</summary>${esc(detail)}</details>`:''}</div>${iconButton('dismiss-error','dismiss','close')}`:''
  }
  function importNote(source){
    if(!source.importNote)return ''
    if(language!=='ru'||typeof source.importNote!=='string')return localized(source.importNote)
    const type=String(source.sourceFormat||'').toUpperCase()
    if(['PDF','AI'].includes(type))return `Первая страница из ${source.pages||1} растеризована на белом фоне при 96 dpi (${source.width} × ${source.height} px).`
    if(['EMF','WMF','EMZ','WMZ'].includes(type))return source.vector?
      `${type} преобразован в SVG. Векторные фигуры сохранены, растровые фрагменты встроены.`:
      `${type} растеризован при ${source.width} × ${source.height} px для сохранения отрисовки метафайла.`
    return source.importNote
  }
  function renderPreview() {
    const oldFocus=el('previewPanel')?.contains(document.activeElement)?document.activeElement:null
    const focusQuery=oldFocus?['action','frame','el'].map(key=>{
      const value=oldFocus.dataset[key];return value===undefined?'':`[data-${key}="${CSS.escape(value)}"]`
    }).find(Boolean):''
    const source=state.source, stage=el('stage'), footer=el('previewFooter')
    const area=el('workArea'), guide=$('.quick-guide')
    area.classList.toggle('is-entry',!source)
    if(guide!==area.lastElementChild)area.append(guide)
    guide.hidden=Boolean(source)
    el('previewPanel').querySelector('.source-bar')?.remove()
    syncEntryTarget()
    const tools=el('previewTools')
    state.playing=false
    el('previewPanel').classList.toggle('expanded',state.expanded)
    document.body.classList.toggle('has-expanded',state.expanded)
    stage.classList.toggle('empty-stage',!source)
    if(source?.width && source?.height)stage.style.setProperty('--stage-ratio',String(source.width/source.height*(state.view==='split'?2:1)))
    if (!source) {
      stage.innerHTML=`<div class="import-callout"><h2>${t('drop')}</h2><p>${t('dropHint')}</p>${uiButton('open','open','upload','button import-button')}</div>`
      tools.innerHTML=''
      footer.innerHTML=`<div class="examples"><span>${t('try')}</span><div>${['still','animation','video'].map((type,i)=>`<button class="sample-choice" type="button" data-demo="${type}">${icon(['photo','frames','video'][i],15)}${t(type)}</button>`).join('')}</div></div>`
      renderSamples(); return
    }
    const showOutput=!!state.preview
    tools.innerHTML=`
      ${showOutput ? `<select data-el="view" aria-label="${t('compare')}">${['swipe','split','sourceOnly'].map(key=>`<option value="${key}"${state.view===key?' selected':''}>${t(key)}</option>`).join('')}</select>`:''}
      <select aria-label="${t('zoom')}" data-el="zoom">${['fit','1','2','4'].map(z=>`<option value="${z}"${state.zoom===z?' selected':''}>${z==='fit'?t('fit'):`${+z*100}%`}</option>`).join('')}</select>
      ${iconButton('full',state.expanded?'fullScreen':'full',state.expanded?'close':'full')}`
    const sample=state.samples[state.sampleIndex]
    const srcMedia=sample?.url ? {url:state.samplePreview?.url||sample.url,kind:'still',mime:'image/png'} : source
    const media=(item,role)=>{
      const url=item?.url||item?.previewUrl||item?.poster
      if(!url) return `<div class="preview-na">${icon('photo',24)}<span>${t('noPreview')}</span></div>`
      const video=/^video\//.test(item.mime||'') || (item.kind==='video' && !/^image\//.test(item.mime||'') && !item.posterOnly)
      const title=t(role==='source'?'sourcePreview':'outputPreview')
      return video ? `<video data-media="${role}" src="${esc(url)}" preload="auto" muted playsinline aria-label="${title}"></video>` : `<img draggable="false" data-media="${role}" src="${esc(url)}" alt="${title}" decoding="async">`
    }
    const draw=(s,role)=>`<div class="media-layer">${media(s,role)}</div>`
    const tag=(role, cls='')=>`<span class="view-caption ${cls}">${t(role)}</span>`
    const sourceLabel=sample?'sourceFrame':source.posterOnly?'sourcePoster':'original'; const outputLabel=state.previewStale?'previous':state.preview?.sampled?'samplePreview':state.preview?.posterOnly?'outputPoster':'encoded'
    const pane=(contents,cls='')=>`<div class="view-pane ${cls}"><div class="media-scroll"><div class="plane-wrap"><div class="comparison-plane">${contents}</div></div></div></div>`
    let markup
    if (!showOutput||state.view==='sourceOnly') {
      markup=pane(draw(srcMedia,'source'))+tag(sourceLabel)
    } else if (state.view==='split') {
      markup=pane(draw(srcMedia,'source'),'side')+pane(draw(state.preview,'output'),'side')+tag(sourceLabel)+tag(outputLabel,'right')
    } else {
      markup=pane(draw(srcMedia,'source')+`<div class="wipe-result">${media(state.preview,'output')}</div><div class="wipe-marker"><span>${icon('swipe',13)}</span></div><input data-el="wipe" class="wipe-slider" type="range" min="0" max="100" step="1" value="${state.wipe}" aria-label="${t('swipeLabel')}">`)+tag(sourceLabel)+tag(outputLabel,'right')
    }
    stage.style.setProperty('--wipe',`${state.wipe}%`)
    stage.innerHTML=`<div class="viewports">${markup}</div>`
    let syncing=false
    const scrollers=[...stage.querySelectorAll('.media-scroll')]
    for (const scroller of scrollers) {
      scroller.addEventListener('scroll', () => {
        if (syncing || scrollers.length!==2) return
        const other=scrollers.find(s=>s!==scroller)
        if(other.scrollLeft===scroller.scrollLeft && other.scrollTop===scroller.scrollTop) return
        syncing=true; other.scrollLeft=scroller.scrollLeft; other.scrollTop=scroller.scrollTop
        requestAnimationFrame(()=>{syncing=false})
      })
    }
    const videos=[...stage.querySelectorAll('video')]
    const videoDuration=Number(source.duration)||Number(state.preview?.duration)||0
    const audioChoices=videos.length ? `<select data-el="audio" aria-label="${t('audio')}" title="${t('audio')}"><option value="muted">${t('muted')}</option>${videos.map(v=>`<option value="${v.dataset.media}">${t(v.dataset.media==='source'?'sourceAudio':'outputAudio')}</option>`).join('')}</select>` : ''
    const playback=videos.length && !sample ? `<div class="playback">${iconButton('play','play','play')}<input data-el="seek" type="range" min="0" max="${videoDuration||1}" value="0" step="0.01" aria-label="${t('seek')}"><output data-el="time">${seconds(0)} / ${seconds(videoDuration)}</output>${audioChoices}</div>` : ''
    footer.innerHTML=`${playback}<div class="source-bar"><span class="file-icon">${icon('file',18)}</span><div class="file-summary"><strong>${esc(source.name || t('file'))}</strong><span>${esc([source.width&&source.height?`${source.width} × ${source.height}`:'',source.originalMime||source.format||source.mime||'',Number.isFinite(source.bytes)?`${source.bytes.toLocaleString(language)} B`:'',source.frames>1?`${source.frames} ${t('frameUnits')}`:'',source.fps>0?`${Number(source.fps.toFixed(2))} fps`:'',source.duration>0?`${Number(source.duration.toFixed(2))} ${t('seconds')}`:''].filter(Boolean).join(' · '))}</span></div>${uiButton('remove','remove','close','remove-button')}</div>${source.importNote?`<p class="import-note">${esc(importNote(source))}</p>`:''}`
    tools.before(footer.querySelector('.source-bar'))
    const remove=$('[data-action="remove"]')
    remove.insertAdjacentHTML('beforebegin',uiButton('file-target','smallerThanOriginal','tune','button subtle file-target','aria-controls="compression-settings"'))
    syncFileTarget()
    if(el('audio')) {
      el('audio').value=videos.some(v=>v.dataset.media===state.audio)?state.audio:'muted'
      videos.forEach(v=>{v.muted=v.dataset.media!==el('audio').value})
    }
    for (const m of stage.querySelectorAll('[data-media]')) {
      m.addEventListener('error',()=>{
        if(!m.isConnected) return
        const fallback=document.createElement('span'); fallback.className='preview-na'; fallback.textContent=t('noPreview'); m.replaceWith(fallback)
      })
    }
    for (const v of videos) {
      v.addEventListener('loadedmetadata',()=>{
        if(sample && Number.isFinite(sample.time)) v.currentTime=Math.min(sample.time,v.duration||sample.time)
        if(el('seek') && v===videos[0] && Number.isFinite(v.duration)) {
          el('seek').max=v.duration; el('time').textContent=`${seconds(v.currentTime)} / ${seconds(v.duration)}`
        }
      })
    }
    videos[0]?.addEventListener('timeupdate',()=>{
      if(!el('seek')) return
      const master=videos[0]
      el('seek').value=master.currentTime; el('time').textContent=`${seconds(master.currentTime)} / ${seconds(master.duration)}`
      if(videos[1]&&!master.paused&&!videos[1].seeking&&Math.abs(videos[1].currentTime-master.currentTime)>.18) videos[1].currentTime=master.currentTime
    })
    videos[0]?.addEventListener('ended',()=>{videos.forEach(v=>v.pause());state.playing=false; updatePlay()})
    renderSamples(); sizePreview()
    if(focusQuery)el('previewPanel').querySelector(focusQuery)?.focus({preventScroll:true})
  }
  function sizePreview() {
    el('stage').dataset.zoom=state.zoom
    if(!state.source) return
    const w=state.source.width||el('stage').querySelector('img')?.naturalWidth||640
    const h=state.source.height||el('stage').querySelector('img')?.naturalHeight||360
    el('stage').querySelectorAll('.media-scroll').forEach(pane=>{
      const scale=state.zoom==='fit'? Math.min(pane.clientWidth/w, pane.clientHeight/h) : Number(state.zoom)
      pane.style.setProperty('--plane-w',Math.max(1,w*scale)+'px'); pane.style.setProperty('--plane-h',Math.max(1,h*scale)+'px')
    })
  }
  function toggleExpanded(){
    state.expanded=!state.expanded
    el('previewPanel').classList.toggle('expanded',state.expanded)
    document.body.classList.toggle('has-expanded',state.expanded)
    const button=$('[data-action="full"]')
    button.title=t(state.expanded?'fullScreen':'full')
    button.setAttribute('aria-label',button.title)
    button.innerHTML=icon(state.expanded?'close':'full')
    sizePreview()
    button.focus({preventScroll:true})
  }
  function updatePlay() {
    const button=root.querySelector('[data-action="play"]')
    if(!button) return
    const key=state.playing?'pause':'play'; button.innerHTML=icon(key); button.title=t(key); button.setAttribute('aria-label',t(key))
  }
  function renderSamples() {
    const strip=el('samples'); strip.hidden=!state.samples.length||!state.source
    if(strip.hidden){strip.textContent=''; return}
    strip.innerHTML=`<div class="strip-heading"><strong>${t('frames')}</strong>${state.sampleIndex>=0?uiButton('source-playback','showSource','','text-button'):''}</div><div class="sample-list">${state.samples.map((s,i)=>`<button type="button" data-frame="${i}" aria-pressed="${i===state.sampleIndex}" title="${esc(s.label || `${t('sampledFrame')} ${i+1}`)}">${s.url ? `<img alt="" src="${esc(s.url)}">`:''}<span>${esc(s.label || (Number.isFinite(s.time)?seconds(s.time):`${i+1}`))}</span></button>`).join('')}</div>`
  }
  function restoreProfile(profile){
    if(!profile || !formatById(profile.format))return
    state.editFormat=profile.format
    if(Number.isFinite(profile.scale)) state.scale=profile.scale
    if(Number.isFinite(profile.fps)) state.fps=profile.fps
    state.values[profile.format]=Object.fromEntries((formatById(profile.format)?.controls||[]).filter(c=>profile[c.key]!=null).map(c=>[c.key,profile[c.key]]))
    renderExpert()
  }
  function resultSettings(p) {
    const profile=p.profile??{}
    const values=[]
    if(Number.isFinite(profile.scale)) values.push(`${t('scale')} ${Math.round(profile.scale)}%`)
    if(profile.fps>0&&state.source?.kind!=='still') values.push(`${Number(profile.fps.toFixed(2))} fps`)
    for(const c of formatById(profile.format)?.controls||[]) {
      const val=profile[c.key]; if(val!=null) values.push(`${phrases[c.key]?t(c.key):c.label||c.key} ${val}`)
    }
    return values.join(' · ') || t('defaultProfile')
  }
  function goalLabel(){
    return state.mode==='size'
      ? `${state.size.toLocaleString(language,{maximumSignificantDigits:15})}\u00a0${unitLabel(state.unit,language)}`
      : `${state.similarity.toLocaleString(language)}%`
  }
  function chart(points) {
    const valid=points.filter(p=>Number.isFinite(scoreOf(p))&&Number.isFinite(p.bytes)&&p.bytes>=0)
    if(!valid.length)return ''
    const low=Math.min(...valid.map(p=>p.bytes)), high=Math.max(...valid.map(p=>p.bytes))
    const log=high/Math.max(1,low)>20 && low>0
    const x=(value)=>low===high?50:100*(log?Math.log(Math.max(low,value)/low)/Math.log(high/low):(value-low)/(high-low))
    const goal=settings().goal
    const target=goal.mode==='size'?(automaticSize()?state.source?.bytes:goal.targetBytes):goal.targetSimilarity*100
    const {position:y,ticks}=similarityScale(valid.map(scoreOf))
    const targetPosition=goal.mode==='size'?x(target):y(target)
    const targetInRange=goal.mode==='size'?target>=low&&target<=high:targetPosition>=0&&targetPosition<=100
    const percent=scorePercent
    const tickLabels=ticks.map(({top,score,digits})=>`<span style="top:${top}%">${digits===undefined?percent(score):score.toLocaleString(language,{maximumFractionDigits:digits})+'%'}</span>`).join('')
    const guides=ticks.map(tick=>`<i class="plot-guide" style="top:${tick.top}%"></i>`).join('')
    const targetLabel=automaticSize()?t('originalFileSize'):`${t(state.mode==='size'?'sizeLimit':'scoreMinimum')} ${goalLabel()}`
    const targetMark=targetInRange ? `<i class="chart-target ${state.mode}" style="${state.mode==='size'?'left':'top'}:${targetPosition}%" title="${targetLabel}"></i>`:''
    const groups=new Map()
    for(const point of valid){
      const stage=isFull(point)?'full':'sample'
      const kind=formatById(point.profile?.format)?.kind||'unknown'
      const group=stage+'/'+kind
      if(!groups.has(group))groups.set(group,[])
      groups.get(group).push(point)
    }
    const lines=[],legend=new Set()
    for(const [group,points] of groups){
      const ordered=points.slice().sort((a,b)=>a.bytes-b.bytes||scoreOf(b)-scoreOf(a))
      const frontier=[]
      for(const point of ordered)if(!frontier.length||scoreOf(point)>scoreOf(frontier.at(-1))) frontier.push(point)
      if(frontier.length<2)continue
      const stage=group.startsWith('full/')?'full':'sample'
      legend.add(stage)
      lines.push(`<polyline class="${stage}" points="${frontier.map(p=>x(p.bytes)+','+y(scoreOf(p))).join(' ')}" fill="none" vector-effect="non-scaling-stroke"/>`)
    }
    const curves=`<svg class="frontier-curves" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">${lines.join('')}</svg>`
    const legendMarkup=[...legend].map(stage=>`<span class="legend-line ${stage}">${t(stage==='full'?'verified':state.source?.animated&&!state.source.vector?'sampled':'trial')}</span>`).join('')
    const normal=valid.filter(p=>String(p.id)!==String(state.selectedId)), current=valid.find(p=>String(p.id)===String(state.selectedId))
    if(current) normal.push(current)
    return `<figure class="tradeoff"><figcaption><span>${t('logSimAxis')} ↑</span><span class="curve-legend">${targetInRange?`<span class="legend-line target">${targetLabel}</span>`:''}${legendMarkup}</span></figcaption><div class="plot-row"><div class="plot-y">${tickLabels}</div><div class="plot-grid">${guides}${curves}${targetMark}
      ${normal.map((p,i)=>`<button type="button" data-point="${esc(p.id)}" tabindex="${current?p===current?0:-1:i===0?0:-1}" class="plot-point ${isFull(p)?'full-point':''} ${String(p.id)===String(state.selectedId)?'active':''}" style="left:${x(p.bytes)}%;top:${y(scoreOf(p))}%" aria-label="${esc(`${p.profile?.format??''}, ${fileBytes(p.bytes,language)}, ${percent(scoreOf(p))}`)}" title="${esc(`${p.profile?.format??''} · ${fileBytes(p.bytes,language)} · ${percent(scoreOf(p))}`)}"></button>`).join('')}
      </div></div><div class="plot-x"><span>${fileBytes(low,language)}</span><span>${t('sizeAxis')} →</span><span>${fileBytes(high,language)}</span></div></figure>`
  }
  function renderResults() {
    root.classList.toggle('has-output',Boolean(state.download))
    el('results').closest('section').hidden=!state.source&&!state.points.length
    const container=el('results'); const p=selectedPoint(), hasPoints=state.points.length>0
    el('count').textContent=hasPoints?String(state.points.length):''
    const measurements=el('measurements')
    el('options').hidden=!hasPoints
    container.hidden=!p || (!state.download && (activeJob(state.progress.state)||state.progress.noSavings))
    if(!hasPoints){
      measurements.replaceChildren()
      container.replaceChildren();resultMarkup='';return
    }
    const oldFocus=measurements.contains(document.activeElement)?document.activeElement:null
    const focused=oldFocus?.dataset.resultId, focusedDot=oldFocus?.matches('.plot-point')?oldFocus.dataset.point:null
    const sorted=state.points
    const displayed=state.showAll?sorted:sorted.slice(0,8)
    if(p&&!displayed.includes(p)&&!state.showAll) displayed.push(p)
    const fmt=p=>formatById(p.profile?.format)?.label||p.profile?.format||p.format||'—'
    const pct=p=>Number.isFinite(scoreOf(p))?scorePercent(scoreOf(p),2):'—'
    let choiceReason=''
    const helpOpen=measurements.querySelector('.score-help')?.open
    const profileOpen=measurements.querySelector('.result-profile')?.open
    if(p){
      const bySize=state.mode==='size', goal=settings().goal
      const fits=point=>bySize?point.bytes<=goal.targetBytes:scoreOf(point)>=goal.targetSimilarity*100
      // The controller ranks full encodes by the active goal before passing them to the workbench.
      const best=sorted.find(point=>isFull(point) && fits(point) && state.formatsSelected.includes(point.profile?.format))
      const recommended=best===p && Boolean(state.download)
      const reason=recommended?(automaticSize()?'bestSmaller':bySize?'bestUnderSize':'bestAtScore'):!isFull(p)?'trialEstimate':fits(p)?(bySize?'withinSize':'withinScore'):(bySize?'outsideSize':'outsideScore')
      const heading=recommended?'recommendedFile':isFull(p)?'selectedFile':'trialFile'
      const reasonText=t(reason).replace('{limit}',goalLabel())
      choiceReason=reasonText
      const pending=activeJob(state.progress.state)
      const delta=state.source?.bytes-p.bytes
      const percent=state.source?.bytes?Math.abs(100*delta/state.source.bytes):0
      const saving=delta===0?t('sameSize'):t(delta>0?'smallerBy':'largerBy').replace('{n}',percent.toLocaleString(language,{maximumFractionDigits:1}))
      const fileType=formatById(p.profile?.format)?.ext?.toUpperCase()||fmt(p)
      const markup=`<div class="current-result"><div class="result-info"><h3 class="sr-only">${t(heading)}</h3><div class="result-format"><span class="original-bytes">${esc(fileBytes(state.source?.bytes,language))}</span> <span aria-hidden="true">→</span> ${esc(fileBytes(p.bytes,language))}</div>
        <p class="result-stats">${esc(saving)} · ${esc(fileType)} · ${t('matchOriginal')} ${pct(p)}</p>${!state.download||!fits(p)?`<p class="goal-note">${esc(reasonText)}</p>`:''}</div>
        <div class="result-actions">${state.download ? `<a class="button download-button" data-el="download" href="${esc(state.download.url)}" download="${esc(state.download.name || 'output')}">${icon('download')}${t('download')}</a>` : uiButton('export',pending?'preparing':isFull(p)?'prepareFile':'verify',pending?'':'download','button secondary',pending?'disabled':'')}
        ${best && best!==p?`<button type="button" class="text-button" data-point="${esc(best.id)}">${t('useRecommended')}</button>`:''}</div></div>`
      if(markup!==resultMarkup){container.innerHTML=markup;resultMarkup=markup}
    }else {container.replaceChildren();resultMarkup=''}
    if(!el('options').open)return
    const rows=displayed.map(p=>`<tr data-row="${esc(p.id)}" class="${String(p.id)===String(state.selectedId)?'is-selected':''}"><td><button type="button" data-result-id="${esc(p.id)}" data-point="${esc(p.id)}" aria-pressed="${String(p.id)===String(state.selectedId)}" aria-label="${esc([fmt(p),fileBytes(p.bytes,language),pct(p)].join(', '))}" title="${t('selectRow')}">${esc(fmt(p))}</button></td><td title="${esc(p.bytes?.toLocaleString(language))} B">${esc(fileBytes(p.bytes,language))}</td><td>${esc(pct(p))}</td><td><span class="measure ${isFull(p)?'verified':''}"><i></i>${t(trialLabel(p))}</span></td></tr>`).join('')
    measurements.innerHTML=`<p class="choice-reason">${esc(choiceReason)}</p>${chart(state.points)}<div class="table-scroll"><table><caption>${t('chooseByNumbers')}</caption><thead><tr><th>${t('format')}</th><th>${t('bytes')}</th><th>${t('similarity')}</th><th>${t('state')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${sorted.length>8?uiButton('more',state.showAll?'showLess':'showMore','chevron','text-button more-results'):''}
      ${p?`<details class="result-profile"${profileOpen?' open':''}><summary>${t('resultProfile')}</summary><p>${esc(p.bytes?.toLocaleString(language))} B · ${esc(resultSettings(p))}</p></details>`:''}
      ${state.points.some(p=>trialLabel(p)==='sampled')?`<p class="measurement-note">${t('samplesHint')}</p>`:''}<details class="score-help"><summary>${t('scoreHelp')}</summary><p>${t('scoreDetail')}</p>${p?`<p>${esc([p.metricWidth&&p.metricHeight?`${p.metricWidth} × ${p.metricHeight} px`:'',Number.isFinite(p.sampleCount)?`${p.sampleCount} ${t('frameUnits')}`:'',Number.isFinite(p.decodeMs)?`${t('decodeTime')} ${Number(p.decodeMs.toFixed(1))} ms`:''].filter(Boolean).join(' · '))}</p>`:''}</details>`
    if(helpOpen)measurements.querySelector('.score-help').open=true
    if(focusedDot) [...measurements.querySelectorAll('.plot-point')].find(btn=>btn.dataset.point===focusedDot)?.focus({preventScroll:true})
    if(focused) [...measurements.querySelectorAll('[data-result-id]')].find(btn=>btn.dataset.resultId===focused)?.focus({preventScroll:true})
  }
  function renderLibrary() {
    const input=state.libraryTab==='input'
    const previousSearch=el('librarySearch')
    const query=el('library').open && previousSearch ? previousSearch.value : ''
    const restoreFocus=previousSearch && document.activeElement===previousSearch
    const entries=input?state.imports:state.inventory||state.formats
    const base='https://github.com/N1ades/nyades-optimizer'
    const groups=new Map()
    for(const entry of entries){
      const f=typeof entry==='string'?{id:entry,label:entry}:entry
      const family=f.kind||f.family||'other'
      if(!groups.has(family))groups.set(family,[])
      groups.get(family).push(f)
    }
    const groupName=key=>({still:t('stills'),animation:t('animations'),video:t('videos'),vector:t('vectors'),other:t('otherFormats')}[key]||key)
    el('libraryBody').innerHTML=`<div class="library-tabs" role="group" aria-label="${t('library')}">${['output','input'].map(key=>`<button type="button" data-library-tab="${key}" aria-pressed="${key===state.libraryTab}">${t(key==='input'?'imports':'exports')}</button>`).join('')}</div>
      <p>${t(input?'importIntro':'supportIntro')}</p>
      <input type="search" data-el="librarySearch" class="library-search" aria-label="${t('findFormat')}" placeholder="${t('findFormat')}">
      <p data-el="noMatches" role="status" hidden>${t('noMatches')}</p>
      ${!entries.length?`<p>${t(input?'readDocs':'noLibrary')}</p>`:[...groups].map(([group,matches])=>`<section><h3>${esc(groupName(group))}</h3><div class="codec-library-grid">${matches.map(f=>{
        const suffix=Array.isArray(f.ext)?f.ext.map(e=>'.'+e).join(', '):f.ext?'.'+f.ext:''
        const detail=[suffix,localized(f.note)||'',f.available===false||f.supported===false?t('unsupported'):''].filter(Boolean).join(' · ')
        return `<div><strong>${esc(f.label||f.id)}</strong>${detail?`<small>${esc(detail)}</small>`:''}</div>`
      }).join('')}</div></section>`).join('')}
      <nav class="library-links" aria-label="${t('documentation')}"><a href="${base}/blob/main/docs/FORMATS.md" target="_blank" rel="noopener noreferrer">${t('formatDocs')}</a><a href="${base}/blob/main/docs/RESEARCH.md" target="_blank" rel="noopener noreferrer">${t('researchDocs')}</a><a href="${base}" target="_blank" rel="noopener noreferrer">GitHub</a></nav>`
    el('librarySearch').value=query
    filterLibrary()
    if(restoreFocus)el('librarySearch').focus({preventScroll:true})
  }
  function filterLibrary(){
    const query=el('librarySearch').value.trim().toLowerCase()
    let found=false
    for(const group of el('libraryBody').querySelectorAll('section')){
      let visible=false
      for(const card of group.querySelector('.codec-library-grid').children){
        card.hidden=!card.textContent.toLowerCase().includes(query)
        if(!card.hidden)visible=true
      }
      group.hidden=!visible
      if(visible)found=true
    }
    el('noMatches').hidden=!query || found
  }
  function markPrevious(){
    state.download=null
    if(!state.preview)return
    state.previewStale=true
    const caption=el('stage').querySelector('.view-caption.right')
    if(caption)caption.textContent=t('previous')
  }
  function choosePoint(id) {
    const match=state.points.find(p=>String(p.id)===String(id))
    if(!match) return
    if(String(state.selectedId)!==String(match.id)) {
      state.selectedId=match.id;markPrevious();renderResults()
    }
    restoreProfile(match.profile);call('onPoint',match.id)
  }
  async function playback() {
    const videos=[...el('stage').querySelectorAll('video')]
    if(!videos.length)return
    if(state.playing){videos.forEach(v=>v.pause());state.playing=false}
    else {
      const t=videos[0].ended?0:videos[0].currentTime
      videos.forEach(v=>{if(Number.isFinite(v.duration))v.currentTime=Math.min(t,v.duration)})
      const started=await Promise.allSettled(videos.map(v=>v.play()))
      state.playing=started[0].status==='fulfilled'
    }
    updatePlay(); call('onPlayback',state.playing,videos[0].currentTime)
  }
  function requestFile(file) {
    if(!file)return
    state.error=''; renderError(); call('onFile',file)
  }
  function syncEntryTarget(){
    const toggle=$('[data-action="entry-target"]')
    toggle.querySelector('span').textContent=t(state.source?'settings':'entryTarget')
    toggle.setAttribute('aria-expanded',String(state.entryTargetOpen))
    $('.settings-body').hidden=!state.entryTargetOpen
    el('searchAction').hidden=!state.source
    syncFileTarget()
  }
  function syncFileTarget(){
    const button=$('[data-action="file-target"]')
    if(!button)return
    button.setAttribute('aria-expanded',String(state.entryTargetOpen))
    button.querySelector('span').textContent=automaticSize()?t('smallerThanOriginal'):
      `${t(state.mode==='size'?'sizeLimit':'scoreMinimum')} ${goalLabel()}`
  }
  root.addEventListener('click', event=>{
    const button=event.target.closest('button,[data-action],tr[data-row]')
    if(!button || button.disabled)return
    const {action,demo,point,row,frame,libraryTab}=button.dataset
    if(libraryTab){state.libraryTab=libraryTab;renderLibrary();el('libraryBody').querySelector(`[data-library-tab="${libraryTab}"]`)?.focus();return}
    if(demo){call('onDemo',demo);return}
    if(point!==undefined || row!==undefined){choosePoint(point??row);return}
    if(frame!==undefined){state.sampleIndex=Number(frame);state.samplePreview=null;state.preview=null;renderPreview();call('onSample',state.sampleIndex);return}
    switch(action){
      case 'discord':
        state.discord=true;state.wantedTypes=null;state.mode='size';state.size=Number(button.dataset.limit);state.unit='MB';state.targetEdited=true
        renderGoal();commitTypes();break
      case 'auto-types':state.discord=false;state.wantedTypes=null;commitTypes();$('[data-action="auto-types"]').focus();break
      case 'more-types':state.moreTypes=!state.moreTypes;renderTypeChoices();$('[data-action="more-types"]')?.focus();break
      case 'open': el('file').click(); break
      case 'entry-target': state.entryTargetOpen=!state.entryTargetOpen;syncEntryTarget();break
      case 'file-target':
        if(state.expanded)toggleExpanded()
        state.entryTargetOpen=true;syncEntryTarget()
        el(state.mode==='size'?'size':'similarity').focus()
        break
      case 'auto-size':
        state.targetEdited=false
        setSourceSize(state.source?.bytes);renderGoal();el('size').focus()
        changed();break
      case 'remove': call('onRemove');root.querySelector('[data-action=open]')?.focus();break
      case 'library': renderLibrary();el('library').showModal();break
      case 'dismiss-library':el('library').close();break
      case 'search':call('onSearch',settings());break
      case 'stop':call('onStop');break
      case 'export':if(state.selectedId!=null)call('onExport',state.selectedId);break
      case 'manual':call('onManual',settings());break
      case 'more':state.showAll=!state.showAll;renderResults();break
      case 'more-formats':state.moreFormats=!state.moreFormats;renderFormats();break
      case 'all-formats':{
        const ids=state.formats.filter(f=>f.available!==false&&f.supported!==false).map(f=>f.id)
        state.formatsSelected=ids.every(id=>state.formatsSelected.includes(id))?[]:ids
        reflectEncoders();renderFormats();changed();break
      }
      case 'dismiss-error':state.error='';renderError();break
      case 'source-playback':state.sampleIndex=-1;state.samplePreview=null;renderPreview();call('onSample',-1);break
      case 'full':toggleExpanded();break
      case 'play':void playback();break
    }
  })
  root.addEventListener('input',event=>{
    const target=event.target,key=target.dataset.el
    if(key==='librarySearch'){filterLibrary();return}
    if(key==='wipe'){state.wipe=Number(target.value);el('stage').style.setProperty('--wipe',state.wipe+'%');return}
    if(key==='seek'){el('stage').querySelectorAll('video').forEach(v=>{if(Number.isFinite(v.duration))v.currentTime=Math.min(Number(target.value),v.duration)});return}
    if(key==='sizeRange'){
      const bytes=Math.max(1,Math.round(10**Number(target.value)))
      state.targetEdited=true;state.size=bytes/multiplier();el('size').value=String(state.size)
      syncSizeRange();changed();return
    }
    if(target.dataset.forParam||target.dataset.forField){
      const input=target.dataset.forParam?el('expertBody').querySelector(`[data-param="${CSS.escape(target.dataset.forParam)}"]`):el(target.dataset.forField)
      if(input){input.value=target.value;input.dispatchEvent(new Event('change',{bubbles:true}))}
      return
    }
    if(key==='simRange'){state.similarity=Number(target.value);el('similarity').value=target.value;changed();return}
    if(key==='size'||key==='similarity'){
      if(target.value!=='' && target.validity.valid){
        state[key]=Number(target.value)
        if(key==='size'){state.targetEdited=true;syncSizeRange()}
        else el('simRange').value=target.value
        changed()
      }else renderActions()
    }
  })
  root.addEventListener('change',event=>{
    const input=event.target,key=input.dataset.el
    if(input.dataset.outputType){
      const current=state.discord?[...el('typeChoices').querySelectorAll('[data-output-type]:checked')].map(n=>n.dataset.outputType):state.wantedTypes||[]
      const types=new Set(current),type=input.dataset.outputType
      if(input.checked)types.add(type);else types.delete(type)
      state.discord=false;state.wantedTypes=[...types];commitTypes()
      el('typeChoices').querySelector(`[data-output-type="${CSS.escape(type)}"]`)?.focus()
      return
    }
    if(key==='file'){requestFile(input.files?.[0]);input.value='';return}
    if(key==='theme'){
      applyTheme(input.value)
      try{localStorage.setItem('optimizer.theme',theme)}catch{}
      return
    }
    if(key==='language'){
      language=input.value;try{localStorage.setItem('nyades.optimizer.language',language)}catch{}
      shell();return
    }
    if(input.name==='goal-mode'){
      state.mode=input.value;renderGoal();changed();return
    }
    if(key==='audio'){state.audio=input.value;el('stage').querySelectorAll('video').forEach(v=>{v.muted=v.dataset.media!==state.audio});return}
    if(key==='continuous'){state.continuous=input.checked;changed();return}
    if(key==='unit'){state.targetEdited=true;state.unit=input.value;syncSizeRange();changed();return}
    if(input.dataset.format!==undefined){
      const ids=new Set(state.formatsSelected)
      if(input.checked)ids.add(input.dataset.format);else ids.delete(input.dataset.format)
      state.formatsSelected=state.formats.filter(f=>ids.has(f.id)).map(f=>f.id)
      reflectEncoders()
      if(!ids.has(state.editFormat)&&ids.size){state.editFormat=state.formatsSelected[0];renderExpert()}
      const all=root.querySelector('[data-action="all-formats"]')
      if(all)all.textContent=t(state.formatsSelected.length===state.formats.length?'none':'all')
      updateFormatSummary();el('formatNotes').innerHTML=formatNotes()
      changed();return
    }
    if(key==='editFormat'){state.editFormat=input.value;renderExpert();changed();return}
    if(['scale','fps','sampleCount','concurrency'].includes(key)){
      const val=clamp(num(input.value,state[key]),Number(input.min),Number(input.max))
      state[key]=['sampleCount','concurrency'].includes(key)?Math.round(val):val
      if(key==='concurrency')el('autoWorkers').textContent=state.concurrency?'':t('auto')
      input.value=state[key];const slider=el('expertBody').querySelector(`[data-for-field="${key}"]`);if(slider)slider.value=state[key];changed();return
    }
    if(input.dataset.lock){state.locks[input.dataset.lock]=input.checked;changed();return}
    if(input.dataset.param){
      const c=formatById(state.editFormat)?.controls?.find(c=>c.key===input.dataset.param)
      if(!c)return
      let value
      if(input.type==='number'){
        value=clamp(num(input.value,c.value),num(c.min,-Infinity),num(c.max,Infinity))
        input.value=value
        const slider=el('expertBody').querySelector(`[data-for-param="${CSS.escape(c.key)}"]`);if(slider)slider.value=value
      }else if(input.type==='checkbox')value=input.checked
      else {const o=(c.options??c.values??[]).find(o=>String(optionValue(o))===input.value);value=o!==undefined?optionValue(o):input.value}
      state.values[state.editFormat]??={};state.values[state.editFormat][c.key]=value
      changed();return
    }
    if(key==='zoom'){state.zoom=input.value;sizePreview();return}
    if(key==='view'){state.view=input.value;renderPreview();return}
  })
  root.addEventListener('keydown',event=>{
    if(event.target.matches('.plot-point')&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)){
      const byId=new Map(state.points.map(p=>[String(p.id),p]))
      const buttons=[...el('measurements').querySelectorAll('.plot-point')].sort((a,b)=>{
        const pa=byId.get(a.dataset.point),pb=byId.get(b.dataset.point)
        return pa.bytes-pb.bytes||scoreOf(pa)-scoreOf(pb)
      })
      const current=buttons.indexOf(event.target)
      const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:clamp(current+(['ArrowRight','ArrowUp'].includes(event.key)?1:-1),0,buttons.length-1)
      event.preventDefault();buttons.forEach((b,i)=>{b.tabIndex=i===next?0:-1});buttons[next]?.focus({preventScroll:true});return
    }
    if(event.key==='Escape'&&state.expanded)toggleExpanded()
    if(event.key==='Tab'&&state.expanded){
      const nodes=[...el('previewPanel').querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled)')].filter(n=>n.getClientRects().length)
      if(event.shiftKey && document.activeElement===nodes[0]){event.preventDefault();nodes.at(-1)?.focus()}
      if(!event.shiftKey && document.activeElement===nodes.at(-1)){event.preventDefault();nodes[0]?.focus()}
    }
  })
  let dragDepth=0
  const files=event=>Array.from(event.dataTransfer?.types||[]).includes('Files')
  root.addEventListener('dragenter',event=>{if(files(event)){event.preventDefault();dragDepth++;root.classList.add('file-dragging')}})
  root.addEventListener('dragover',event=>{if(files(event)){event.preventDefault();event.dataTransfer.dropEffect='copy'}})
  root.addEventListener('dragleave',event=>{if(files(event)&&--dragDepth<=0){dragDepth=0;root.classList.remove('file-dragging')}})
  root.addEventListener('drop',event=>{
    if(!files(event))return
    event.preventDefault();dragDepth=0;root.classList.remove('file-dragging');requestFile(event.dataTransfer.files[0])
  })
  const resize=new ResizeObserver(()=>sizePreview())
  shell()
  return {
    getSettings:settings,
    setInitialBudget(sourceBytes){
      if(state.targetEdited)return
      setSourceSize(sourceBytes);renderGoal();renderActions()
    },
    setProfile:restoreProfile,
    setSource(source){
      if(source || state.source)state.entryTargetOpen=false
      state.source=source||null;state.samples=[];state.sampleIndex=-1;state.samplePreview=null;state.preview=null;state.previewStale=false;state.download=null
      state.points=[];state.selectedId=null;state.error='';state.showAll=false;state.zoom='fit';state.expanded=false;state.progress={state:'idle'}
      state.fps=0;state.audio='muted';state.view=matchMedia('(min-width:760px)').matches?'split':'swipe'
      el('formats').closest('details').open=false
      el('options').open=false
      renderGoal();renderPreview();renderResults();renderExpert();renderError();renderProgress()
    },
    setFormats(formats,preferred){
      const previous=new Set(state.formatsSelected);const first=!state.formats.length
      state.formats=Array.isArray(formats)?formats:[]
      const ids=state.formats.filter(f=>f.available!==false&&f.supported!==false).map(f=>f.id)
      const offered=Array.isArray(preferred)?preferred:ids.filter(id=>previous.has(id))
      state.formatsSelected=Array.isArray(preferred)||(!first&&offered.length)?ids.filter(id=>offered.includes(id)):ids
      state.defaultFormats=state.formatsSelected
      syncTypes()
      state.moreFormats=false
      renderFormats();renderExpert();renderActions()
      if(el('library').open)renderLibrary()
    },
    setImportInventory(inputs){state.imports=Array.isArray(inputs)?inputs:[];if(el('library').open)renderLibrary()},
    setInventory(inventory){state.inventory=Array.isArray(inventory)?inventory:null;renderTypeChoices();if(el('library').open)renderLibrary()},
    setSamplePreview(frame){if(state.sampleIndex<0)return;state.samplePreview=frame;renderPreview()},
    setSamples(samples){state.samples=Array.isArray(samples)?samples:[];if(state.sampleIndex>=state.samples.length)state.sampleIndex=-1;renderSamples()},
    setPoints(points,selectedId){
      state.points=Array.isArray(points)?points:[]
      if(selectedId!==undefined && String(selectedId)!==String(state.selectedId)) {
        state.selectedId=selectedId;markPrevious()
      }
      if(state.selectedId!=null&&!selectedPoint()){state.selectedId=null;markPrevious()}
      renderResults()
    },
    setSelected(id){
      if(String(id)!==String(state.selectedId)){state.selectedId=id;markPrevious()}
      renderResults()
    },
    setPreview(output){
      const previous=state.preview
      state.preview=output||null;state.previewStale=false
      if(output && previous?.url===output.url && previous?.sampled===output.sampled && previous?.posterOnly===output.posterOnly){
        const caption=el('stage').querySelector('.view-caption.right')
        if(caption)caption.textContent=t(output.sampled?'samplePreview':output.posterOnly?'outputPoster':'encoded')
        return
      }
      const oldVideo=el('stage').querySelector('video')
      const at=oldVideo?.currentTime||0,playing=oldVideo&&!oldVideo.paused&&!oldVideo.ended
      renderPreview()
      if(!output||state.sampleIndex>=0||(!at&&!playing))return
      const media=[...el('stage').querySelectorAll('video')]
      for(const video of media){
        const restore=()=>{
          if(!video.isConnected)return
          if(Number.isFinite(video.duration))video.currentTime=Math.min(at,video.duration)
          if(playing)video.play().then(()=>{if(video.isConnected){state.playing=true;updatePlay()}}).catch(()=>{})
        }
        if(video.readyState>=1)restore();else video.addEventListener('loadedmetadata',restore,{once:true})
      }
    },
    setProgress(progress){
      const prev=state.progress.state
      state.progress=progress||{state:'idle'};renderProgress()
      if(prev!==state.progress.state)renderResults()
    },
    setError(message){state.error=message?.message||message||'';renderError()},
    setDownload(output){state.download=output?.url?output:null;renderResults()}
  }
}
