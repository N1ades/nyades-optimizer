// Frame durations use seconds. A play count of zero means infinite playback.
const four = (bytes, p) => String.fromCharCode(...bytes.subarray(p,p+4));
const u24 = (bytes, p) => bytes[p] + (bytes[p+1] << 8) + (bytes[p+2] << 16);
const set24 = (bytes, p, n) => { bytes[p]=n; bytes[p+1]=n>>>8; bytes[p+2]=n>>>16; };

export function animationInfo(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u32 = (p,little=false) => view.getUint32(p,little);
  const u16 = (p,little=false) => view.getUint16(p,little);
  const durations = [];
  if (four(bytes,0)==='RIFF' && four(bytes,8)==='WEBP') {
    const parts=[];
    let plays=1, width=0, height=0, alpha=false, loopOffset=0;
    for (let p=12;p+8<=bytes.length;) {
      const kind=four(bytes,p), size=u32(p+4,true), d=p+8;
      if (d+size>bytes.length) throw new Error('Truncated WebP chunk.');
      if (kind==='VP8X' && size>=10) {
        width=u24(bytes,d+4)+1; height=u24(bytes,d+7)+1; alpha=!!(bytes[d]&16);
      } else if (kind==='VP8L' && size>=5) {
        alpha ||= !!(bytes[d+4]&16);
      } else if (kind==='ANIM' && size>=6) {
        plays=u16(d+4,true); loopOffset=d+4;
      } else if (kind==='ANMF' && size>=16) {
        const delay=u24(bytes,d+12)/1000;
        durations.push(delay);
        parts.push({x:2*u24(bytes,d),y:2*u24(bytes,d+3),w:u24(bytes,d+6)+1,h:u24(bytes,d+9)+1,
          delayOffset:d+12,dispose:!!(bytes[d+15]&1),replace:!!(bytes[d+15]&2),start:d+16,end:d+size});
      }
      p=d+size+(size&1);
    }
    return {type:'webp',plays,durations,parts,width,height,alpha,loopOffset};
  }
  if (four(bytes,0)==='GIF8' && bytes.length>=13) {
    let p=13, delay=.1, plays=1, alpha=false;
    if(bytes[10]&128) p+=3*(2<<(bytes[10]&7));
    const skipBlocks=()=>{ while(p<bytes.length) {const n=bytes[p++]; if(!n) break; p+=n;} };
    while(p<bytes.length) {
      const marker=bytes[p++];
      if(marker===0x3b) break;
      if(marker===0x21) {
        const label=bytes[p++];
        if(label===0xf9 && bytes[p]===4 && p+6<=bytes.length) {
          delay=u16(p+2,true)/100; alpha ||= !!(bytes[p+1]&1);
        } else if(label===0xff && bytes[p]===11 && p+17<=bytes.length) {
          const app=String.fromCharCode(...bytes.subarray(p+1,p+12));
          if(['NETSCAPE2.0','ANIMEXTS1.0'].includes(app) && bytes[p+12]===3 && bytes[p+13]===1) {
            const repetitions=u16(p+14,true);
            plays=repetitions===0 ? 0 : repetitions+1;
          }
        }
        skipBlocks();
      } else if(marker===0x2c && p+9<=bytes.length) {
        durations.push(delay); delay=.1;
        const flags=bytes[p+8]; p+=9;
        if(flags&128) p+=3*(2<<(flags&7));
        p++; skipBlocks();
      } else break;
    }
    return {type:'gif',durations,plays,alpha};
  }
  if (bytes[0]===137 && four(bytes,1)==='PNG\r') {
    let plays=1;
    for(let p=8;p+12<=bytes.length;) {
      const size=u32(p), type=four(bytes,p+4);
      if(p+12+size>bytes.length) throw new Error('Truncated PNG chunk.');
      if(type==='acTL' && size===8) plays=u32(p+12);
      if(type==='fcTL' && size===26) durations.push(u16(p+28)/(u16(p+30)||100));
      p+=12+size;
    }
    return {type:durations.length?'apng':'png',plays,durations};
  }
  return null;
}

function subframe(bytes, frame) {
  // VP8X is required to decode a lossy WebP subframe carrying a separate ALPH chunk.
  const chunks=bytes.subarray(frame.start,frame.end);
  const ext=four(chunks,0)==='ALPH' ? 18 : 0;
  const header=new Uint8Array(12+ext);
  header.set([82,73,70,70]); header.set([87,69,66,80],8);
  const view=new DataView(header.buffer);
  view.setUint32(4,4+ext+chunks.length,true);
  if(ext) {
    header.set([86,80,56,88],12); view.setUint32(16,10,true); header[20]=16;
    set24(header,24,frame.w-1); set24(header,27,frame.h-1);
  }
  return new Blob([header,chunks],{type:'image/webp'});
}

export async function* webpFrames(bytes, info) {
  const canvas=new OffscreenCanvas(info.width,info.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  for(const frame of info.parts) {
    const image=await createImageBitmap(subframe(bytes,frame));
    if(frame.replace) ctx.clearRect(frame.x,frame.y,frame.w,frame.h);
    ctx.drawImage(image,frame.x,frame.y); image.close();
    yield canvas;
    if(frame.dispose) ctx.clearRect(frame.x,frame.y,frame.w,frame.h);
  }
}

export function finishWebp(bytes, duration, plays) {
  const info=animationInfo(bytes);
  if(!info?.parts?.length) return;
  const last=info.parts.at(-1), previous=info.durations.slice(0,-1).reduce((a,b)=>a+b,0);
  set24(bytes,last.delayOffset,Math.max(1,Math.min(0xffffff,Math.round((duration-previous)*1000))));
  new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).setUint16(info.loopOffset,plays,true);
}
