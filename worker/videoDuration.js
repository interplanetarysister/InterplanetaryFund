// Bounded container metadata inspection; this is not a full media decoder.
// MP4 movie duration and WebM Segment Info duration must be finite.
function mp4Duration(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const boxes=(begin,end)=>{
    const entries=[];
    for(let p=begin;p+8<=end;) {
      let size=view.getUint32(p),width=8;
      const type=String.fromCharCode(...bytes.subarray(p+4,p+8));
      if(size===1) {
        if(p+16>end)return [];
        const n=view.getBigUint64(p+8);
        if(n>BigInt(end-p))return [];
        size=Number(n);width=16;
      } else if(size===0)size=end-p;
      if(size<width||size>end-p)return [];
      entries.push({type,begin:p+width,end:p+size});
      if(entries.length>2048)return [];
      p+=size;
    }
    return entries;
  };
  const moov=boxes(0,bytes.length).find(x=>x.type==='moov');
  if(!moov)return null;
  const mvhd=boxes(moov.begin,moov.end).find(x=>x.type==='mvhd');
  if(!mvhd)return null;
  const p=mvhd.begin,version=bytes[p];
  if(version===0&&p+20<=mvhd.end) {
    const scale=view.getUint32(p+12),duration=view.getUint32(p+16);
    return scale&&duration!==0xffffffff?duration/scale:null;
  }
  if(version===1&&p+32<=mvhd.end) {
    const scale=view.getUint32(p+20),duration=view.getBigUint64(p+24);
    return scale&&duration<=BigInt(Number.MAX_SAFE_INTEGER)?Number(duration)/scale:null;
  }
  return null;
}
function webmDuration(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const vint=(p,max,keep=false)=>{
    if(p>=bytes.length||bytes[p]===0)return null;
    let mask=128,w=1;
    while(!(bytes[p]&mask)){mask>>=1;w++;}
    if(w>max||p+w>bytes.length)return null;
    let n=BigInt(keep?bytes[p]:bytes[p]&(mask-1));
    for(let i=1;i<w;i++)n=n*256n+BigInt(bytes[p+i]);
    return {n,w,unknown:!keep&&n===(1n<<BigInt(7*w))-1n};
  };
  const scan=(begin,end,id)=>{
    let count=0;
    for(let p=begin;p<end&&count++<2048;) {
      const tag=vint(p,4,true);if(!tag)return null;
      const len=vint(p+tag.w,8);if(!len)return null;
      const start=p+tag.w+len.w;
      const finish=len.unknown?end:start+Number(len.n);
      if(!Number.isSafeInteger(finish)||finish>end||finish<start)return null;
      if(tag.n===BigInt(id))return {start,finish};
      if(len.unknown)return null;
      p=finish;
    }
    return null;
  };
  const segment=scan(0,bytes.length,0x18538067);
  if(!segment)return null;
  const info=scan(segment.start,segment.finish,0x1549a966);
  if(!info)return null;
  const time=scan(info.start,info.finish,0x2ad7b1);
  let scale=1000000;
  if(time) {
    if(time.finish-time.start>6||time.finish===time.start)return null;
    scale=0;for(let p=time.start;p<time.finish;p++)scale=scale*256+bytes[p];
  }
  const d=scan(info.start,info.finish,0x4489);
  if(!d||scale<=0)return null;
  const width=d.finish-d.start;
  const duration=width===4?view.getFloat32(d.start):width===8?view.getFloat64(d.start):NaN;
  return duration*scale/1e9;
}
export function videoDurationSeconds(bytes,type) {
  try {
    const value=type==='video/mp4'?mp4Duration(bytes):type==='video/webm'?webmDuration(bytes):null;
    return Number.isFinite(value)&&value>0?value:null;
  } catch {return null;}
}
