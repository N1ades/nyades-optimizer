// Ogg Theora represents a repeated picture with a zero-length packet. FFmpeg 5's
// demuxer omits those packets from ffprobe and its encoder may omit a static tail.
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  let v=i<<24;
  for(let b=0;b<8;b++) v=(v<<1)^((v&0x80000000)?0x04c11db7:0);
  return v>>>0;
});
function checksum(bytes) {
  let crc=0;
  for(const byte of bytes) crc=(crc<<8)^crcTable[((crc>>>24)^byte)&255];
  return crc>>>0;
}
export function readTheora(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let stream=null, fps=0, shift=0, headers=0, length=0, decoded=-1, last=null;
  const frameMap=[];
  for(let p=0;p+27<=bytes.length;) {
    if(String.fromCharCode(...bytes.subarray(p,p+4))!=='OggS') return null;
    const serial=view.getUint32(p+14,true);
    const table=p+27, count=bytes[p+26], data=table+count;
    let size=0;
    for(let i=0;i<count;i++) size+=bytes[table+i];
    if(data+size>bytes.length) throw new Error('Truncated Ogg stream.');
    if((bytes[p+5]&2) && bytes[data]===128 && String.fromCharCode(...bytes.subarray(data+1,data+7))==='theora') {
      stream=serial;
      fps=view.getUint32(data+22)/view.getUint32(data+26);
      shift=(view.getUint16(data+40)>>>5)&31;
    }
    if(stream===serial) {
      for(let i=0;i<count;i++) {
        const part=bytes[table+i];length+=part;
        if(part===255) continue;
        if(headers<3) headers++;
        else {if(length) decoded++;frameMap.push(Math.max(0,decoded));}
        length=0;
      }
      last={p,end:data+size,serial,sequence:view.getUint32(p+18,true),granule:view.getBigInt64(p+6,true)};
    }
    p=data+size;
  }
  return stream===null ? null : {fps,shift,frameMap,last};
}

export function padTheora(bytes,frames) {
  const info=readTheora(bytes);
  if(!info || frames<=info.frameMap.length) return bytes;
  const {p,end,serial,sequence}=info.last;
  const previous=bytes.slice(p,end);
  previous[5]&=~4;
  const pv=new DataView(previous.buffer);
  pv.setUint32(22,0,true);pv.setUint32(22,checksum(previous),true);
  const pages=[bytes.subarray(0,p),previous];
  let gap=frames-info.frameMap.length, index=sequence, granule=info.last.granule;
  while(gap>0) {
    // Limit the granule delta to the capacity of this stream's keyframe shift.
    const delta=Number(granule&((1n<<BigInt(info.shift))-1n));
    const max=(2**info.shift)-1-delta;
    if(max<1) throw new Error('The trailing duplicate interval exceeds this Theora keyframe period.');
    const n=Math.min(255,gap,max);
    const page=new Uint8Array(27+n),v=new DataView(page.buffer);
    page.set([79,103,103,83]);page[5]=n===gap?4:0;page[26]=n;
    granule+=BigInt(n);
    v.setBigInt64(6,granule,true);v.setUint32(14,serial,true);v.setUint32(18,++index,true);
    v.setUint32(22,checksum(page),true);pages.push(page);gap-=n;
  }
  pages.push(bytes.subarray(end));
  const result=new Uint8Array(pages.reduce((s,page)=>s+page.length,0));
  let offset=0;for(const page of pages){result.set(page,offset);offset+=page.length;}
  return result;
}
