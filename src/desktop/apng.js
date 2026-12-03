const lut=Uint32Array.from({length:256},(_,x)=>{for(let k=0;k<8;k++)x=x&1?0xedb88320^(x>>>1):x>>>1;return x>>>0;});
const u32=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n);
const u16=n=>Uint8Array.of(n>>>8,n);
function chunk(type,...payload) {
  const name=new TextEncoder().encode(type);let crc=0xffffffff;
  for(const array of [name,...payload])for(const x of array)crc=lut[(crc^x)&255]^(crc>>>8);
  return new Blob([u32(payload.reduce((a,b)=>a+b.length,0)),name,...payload,u32(~crc)]);
}
export async function makeApng(frames,width,height,plays,signal){
  const parts=[Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',u32(width),u32(height),Uint8Array.of(8,6,0,0,0)),chunk('acTL',u32(frames.length),u32(plays??0))];
  const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{willReadFrequently:true});
  let seq=0;
  for(const [i,frame] of frames.entries()){
    signal?.throwIfAborted();
    const bitmap=await createImageBitmap(frame.file);
    try{ctx.clearRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);}finally{bitmap.close();}
    const rgba=ctx.getImageData(0,0,width,height).data,stride=width*4;
    const rows=new Uint8Array((stride+1)*height);
    for(let y=0;y<height;y++)rows.set(rgba.subarray(y*stride,(y+1)*stride),y*(stride+1)+1);
    const denominator=Math.max(1,Math.min(1000,Math.floor(65535/frame.duration)));
    const duration=Math.max(1,Math.round(frame.duration*denominator));
    parts.push(chunk('fcTL',u32(seq++),u32(width),u32(height),u32(0),u32(0),u16(duration),u16(denominator),Uint8Array.of(0,0)));
    const data=new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    parts.push(i?chunk('fdAT',u32(seq++),data):chunk('IDAT',data));
  }
  return new File([...parts,chunk('IEND')],'source.apng',{type:'image/apng'});
}
