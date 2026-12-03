// Inventory the exact shipped WASM module. Node supplies only its binary and worker URL.
import {readFile, writeFile} from 'node:fs/promises';
const url=new URL('../vendor/ffmpeg/ffmpeg-core.js',import.meta.url);
globalThis.self={location:{href:url.href}};
const {default:create}=await import(url.href);
const core=await create({wasmBinary:await readFile(new URL('ffmpeg-core.wasm',url))});
const inventory={package:'@ffmpeg/core',version:'0.12.10'};
for(const group of ['encoders','decoders','muxers','demuxers','filters']) {
  const lines=[];
  core.setLogger(({message})=>lines.push(message));
  core.reset();
  core.exec('-hide_banner','-'+group);
  const pattern=/^(?:\s*[VAS][A-Z.]{5}|\s*[DE]{1,2}|\s*[TSC.]{3})\s+([\w,-]+)\s+(.*)$/;
  inventory[group]=Object.fromEntries(lines.flatMap(line=>{
    const match=line.match(pattern);
    return match?[[match[1],match[2].trim()]]:[];
  }));
}
await writeFile(new URL('../vendor/ffmpeg/capabilities.json',import.meta.url),JSON.stringify(inventory,null,2)+'\n');
console.log(Object.fromEntries(Object.entries(inventory).filter(([,v])=>typeof v==='object').map(([k,v])=>[k,Object.keys(v).length])));
