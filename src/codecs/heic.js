import {fs, rawFrames, remove, run} from './core.js';
import {encodeHevcPicture} from './hevc.js';
import {sizing} from './encoding.js';

const text=new TextEncoder();
const u16=n=>Uint8Array.of(n>>>8,n);
const u32=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n);
function join(...parts) {
  const size=parts.reduce((sum,p)=>sum+p.length,0);
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const p of parts) {bytes.set(p,offset);offset+=p.length;}
  return bytes;
}
const box=(type,...parts)=>join(u32(8+parts.reduce((n,p)=>n+p.length,0)),text.encode(type),...parts);
const full=(type,version,flags,...parts)=>box(type,Uint8Array.of(version,flags>>>16,flags>>>8,flags),...parts);

function picture(annexB) {
  const nals=[];
  let start=-1;
  for(let i=0;i<annexB.length-2;) {
    const three=annexB[i]===0 && annexB[i+1]===0 && annexB[i+2]===1;
    const four=annexB[i]===0 && annexB[i+1]===0 && annexB[i+2]===0 && annexB[i+3]===1;
    if(!three && !four) {i++; continue;}
    if(start>=0) nals.push(annexB.subarray(start,i));
    start=i+(four?4:3); i=start;
  }
  if(start>=0) nals.push(annexB.subarray(start));
  const tag=nal=>(nal[0]>>1)&63;
  const parameters=[32,33,34].map(type=>nals.find(nal=>tag(nal)===type));
  if(parameters.some(nal=>!nal)) throw new Error('HEVC picture is missing its parameter sets.');
  // The SPS profile_tier_level follows one byte of sequence identifiers. Remove
  // emulation-prevention bytes before copying the 12-byte profile and level.
  const sps=parameters[1].slice(2);
  const rbsp=[];
  for(let i=0;i<sps.length;i++) if(!(i>=2 && sps[i]===3 && sps[i-1]===0 && sps[i-2]===0)) rbsp.push(sps[i]);
  const header=Uint8Array.of(1,...rbsp.slice(1,13),0xf0,0,0xfc,0xfd,0xf8,0xf8,0,0,15,3);
  const config=join(header,...parameters.map(nal=>join(Uint8Array.of(128|tag(nal)),u16(1),u16(nal.length),nal)));
  const slices=nals.filter(nal=>tag(nal)<32 || tag(nal)===39 || tag(nal)===40);
  return {config,data:join(...slices.flatMap(nal=>[u32(nal.length),nal]))};
}

function heif(items,width,height,codedWidth,codedHeight) {
  const ftyp=box('ftyp',text.encode('heic'),u32(0),text.encode('mif1heic'));
  function metadata(firstOffset) {
    const entries=[],locations=[],associations=[],properties=[];
    let offset=firstOffset;
    for(let i=0;i<items.length;i++){
      const id=i+1, props=[];
      const property=(value,essential=false)=>{properties.push(value);props.push(properties.length|(essential?128:0));};
      entries.push(full('infe',2,i?1:0,u16(id),u16(0),text.encode('hvc1'),text.encode(i?'Alpha\0':'Image\0')));
      locations.push(join(u16(id),u16(0),u16(1),u32(offset),u32(items[i].data.length)));
      offset+=items[i].data.length;
      property(full('ispe',0,0,u32(codedWidth),u32(codedHeight)));
      property(box('hvcC',items[i].config),true);
      property(full('pixi',0,0,i?Uint8Array.of(1,8):Uint8Array.of(3,8,8,8)));
      if(codedWidth!==width || codedHeight!==height) {
        property(box('clap',u32(width),u32(1),u32(height),u32(1),u32(width-codedWidth),u32(2),u32(height-codedHeight),u32(2)),true);
      }
      if(i) property(full('auxC',0,0,text.encode('urn:mpeg:hevc:2015:auxid:1\0')),true);
      else property(box('colr',text.encode('nclx'),u16(1),u16(13),u16(6),Uint8Array.of(0)));
      associations.push(join(u16(id),Uint8Array.of(props.length,...props)));
    }
    const refs=items.length>1 ? full('iref',0,0,box('auxl',u16(2),u16(1),u16(1))) : new Uint8Array();
    return full('meta',0,0,
      full('hdlr',0,0,u32(0),text.encode('pict'),new Uint8Array(12),text.encode('PictureHandler\0')),
      full('pitm',0,0,u16(1)),full('iloc',0,0,Uint8Array.of(0x44,0),u16(items.length),...locations),
      full('iinf',0,0,u16(items.length),...entries),refs,
      box('iprp',box('ipco',...properties),full('ipma',0,0,u32(items.length),...associations)));
  }
  const meta=metadata(ftyp.length+metadata(0).length+8);
  return join(ftyp,meta,box('mdat',...items.map(item=>item.data)));
}

export async function encodeHeic(input,format,controls,profile) {
  const [width,height]=sizing(input.metadata,format,profile);
  const cw=Math.ceil(width/2)*2,ch=Math.ceil(height/2)*2;
  const path='heic-picture.yuv';
  const filter='scale='+width+':'+height+':flags=lanczos,format=rgba,pad='+cw+':'+ch+':0:0,scale=iw:ih:out_color_matrix=bt601:out_range=tv,format=yuv420p';
  let color;
  try {
    run([...input.inputFlags,'-i',input.path,'-map','0:v:0','-an','-frames:v','1','-vf',filter,'-threads','1','-f','rawvideo',path]);
    color=picture(await encodeHevcPicture(fs.readFile(path),cw,ch,controls.quality,controls.effort-1));
  } finally { remove(path); }
  const items=[color];
  if(input.metadata.hasAlpha) {
    const [rgba]=rawFrames(input,[0],width,height);
    const alpha=new Uint8Array(cw*ch*3/2);
    alpha.fill(128);
    let translucent=false;
    for(let y=0;y<height;y++) {
      for(let x=0;x<width;x++) {
        const a=rgba[(y*width+x)*4+3];
        alpha[y*cw+x]=a;
        translucent ||= a!==255;
      }
    }
    if(translucent) items.push(picture(await encodeHevcPicture(alpha,cw,ch,100,controls.effort-1)));
  }
  return {bytes:heif(items,width,height,cw,ch)};
}
