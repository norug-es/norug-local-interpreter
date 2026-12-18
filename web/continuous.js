/* Local continuous capture primitives. No networking, storage or microphone access here. */
(function(root){
 "use strict";
 const FRAME_MS=20, PRE=30, ONSET=3, MIN_VOICE=6, MAX_FRAMES=500;
 const THRESHOLDS={high:0.007,normal:0.012,low:0.025};
 class Segmenter {
  constructor(rate,sensitivity="normal",guarded=false,pauseMs=1500){
   if(!Number.isFinite(rate)||rate<8000||rate>192000)throw Error("Frecuencia de audio no compatible.");
   this.pauseFrames=([700,1500,2200].includes(pauseMs)?pauseMs:1500)/FRAME_MS;this.rate=rate;this.frameSize=Math.round(rate*FRAME_MS/1000);this.threshold=THRESHOLDS[sensitivity]||THRESHOLDS.normal;this.onsetFrames=guarded?5:ONSET;this.minVoice=guarded?15:MIN_VOICE;this.calibration=guarded?[]:null;this.reset();
  }
  reset(){this.pre=[];this.frames=null;this.onset=0;this.voiced=0;this.quiet=0;}
  get calibrating(){return this.calibration!==null;}
  get active(){return this.frames!==null;}
  push(frame){
   if(!(frame instanceof Float32Array)||frame.length!==this.frameSize)return null;
   let power=0;for(const value of frame)power+=value*value;
   const rms=Math.sqrt(power/frame.length);
   if(this.calibrating){this.calibration.push(rms);if(this.calibration.length>=50){const sorted=this.calibration.sort((a,b)=>a-b);this.threshold=Math.max(this.threshold,Math.min(.10,sorted[25]*3));this.calibration=null;}return null;}
   const voice=rms>=this.threshold;
   if(!this.active){
    this.pre.push(frame);if(this.pre.length>PRE)this.pre.shift();
    this.onset=voice?this.onset+1:0;
    if(this.onset>=this.onsetFrames){this.frames=this.pre.slice();this.voiced=this.onset;this.quiet=0;this.pre=[];}
    return null;
   }
   this.frames.push(frame);if(voice){this.voiced++;this.quiet=0;}else this.quiet++;
   if(this.quiet>=this.pauseFrames){
    // Retain only the below-threshold tail, never repeat a voiced frame.
    // The overlap is context for the next turn; reset() still clears it on a real capture stop.
    const tail=this.frames.slice(-Math.min(PRE,this.quiet));
    const completed=this.flush();this.pre=tail;return completed;
   }
   if(this.frames.length>=MAX_FRAMES)return this.flush();
   return null;
  }
  flush(){const frames=this.active&&this.voiced>=this.minVoice?this.frames:null;this.reset();return frames;}
 }
 function encodeWav(frames,rate){
  const length=frames.reduce((n,f)=>n+f.length,0);
  if(!length||length>rate*11)throw Error("Segmento vacío o demasiado largo.");
  const out=new ArrayBuffer(44+length*2),v=new DataView(out);
  const ascii=(offset,s)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i));};
  ascii(0,"RIFF");v.setUint32(4,36+length*2,true);ascii(8,"WAVE");ascii(12,"fmt ");v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
  ascii(36,"data");v.setUint32(40,length*2,true);let offset=44;
  for(const frame of frames)for(const sample of frame){const s=Math.max(-1,Math.min(1,Number.isFinite(sample)?sample:0));v.setInt16(offset,s<0?s*32768:s*32767,true);offset+=2;}
  return new Blob([out],{type:"audio/wav"});
 }
 class BoundedQueue {
  constructor(limit=3){this.limit=limit;this.items=[];}
  get size(){return this.items.length;}
  get full(){return this.size>=this.limit;}
  push(value){if(this.full)return false;this.items.push(value);return true;}
  shift(){return this.items.shift();}
  clear(){const n=this.size;this.items=[];return n;}
 }
 const api={Segmenter,encodeWav,BoundedQueue,FRAME_MS,MAX_FRAMES};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.NorugContinuous=api;
})(globalThis);
