"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {Segmenter,encodeWav,BoundedQueue,MAX_FRAMES}=require("../web/continuous.js");
const RATE=16000, frame=(power=0)=>new Float32Array(320).fill(power);
function push(s,n,power){const result=[];for(let i=0;i<n;i++){const out=s.push(frame(power));if(out)result.push(out);}return result;}
test("silence does not emit audio; speech plus pause creates one segment",()=>{
 const s=new Segmenter(RATE,"normal",false,700);assert.deepEqual(push(s,100,0),[]);assert.deepEqual(push(s,12,.06),[]);assert.deepEqual(push(s,20,0),[]);
 const outputs=push(s,15,0);assert.equal(outputs.length,1);assert.ok(outputs[0].length>=47);assert.equal(s.active,false);
});
test("short impulse and silence are discarded; explicit stop flushes speech",()=>{
 const s=new Segmenter(RATE,"normal",false,700);push(s,1,.1);assert.deepEqual(push(s,45,0),[]);
 push(s,8,.06);const out=s.flush();assert.ok(out);assert.equal(s.active,false);assert.equal(s.flush(),null);
});
test("long speech forces bounded turns without oversized frames",()=>{
 const s=new Segmenter(RATE,"normal",false,700);const out=push(s,MAX_FRAMES*2+10,.06);assert.equal(out.length,2);assert.ok(out.every(a=>a.length<=MAX_FRAMES));assert.ok(s.flush());
});
test("sensitivity changes threshold; silent and paused reset do not keep prior speech",()=>{
 const s=new Segmenter(RATE,"high");push(s,8,.009);assert.equal(s.active,true);s.reset();assert.equal(s.flush(),null);
 const low=new Segmenter(RATE,"low");push(low,30,.009);assert.equal(low.active,false);
});
test("WAV encodes mono PCM with correct sample rate, length and clamping",async()=>{
 const b=encodeWav([new Float32Array([-2,-.5,0,.5,2])],48000);const a=await b.arrayBuffer(),v=new DataView(a);
 assert.equal(b.type,"audio/wav");assert.equal(a.byteLength,54);assert.equal(v.getUint32(24,true),48000);assert.equal(v.getUint32(40,true),10);assert.equal(v.getInt16(44,true),-32768);assert.equal(v.getInt16(52,true),32767);
});
test("queue bound, FIFO and explicit discard",()=>{
 const q=new BoundedQueue(3);assert.ok(q.push(1));assert.ok(q.push(2));assert.ok(q.push(3));assert.equal(q.push(4),false);assert.equal(q.shift(),1);assert.ok(q.push(4));assert.equal(q.shift(),2);assert.equal(q.clear(),2);assert.equal(q.size,0);
});
test("worklet copies 20 ms frames and emits silence to speakers",()=>{
 const vm=require("node:vm"),fs=require("node:fs");let Processor;
 const messages=[];class Base{constructor(){this.port={postMessage(frame){messages.push(frame);}};}}
 const context=vm.createContext({AudioWorkletProcessor:Base,sampleRate:16000,registerProcessor:(name,p)=>{assert.equal(name,"norug-pcm");Processor=p;},Float32Array});
 vm.runInContext(fs.readFileSync("web/pcm-worklet.js","utf8"),context);const p=new Processor();
 for(let i=0;i<5;i++){const out=new Float32Array(128).fill(1);assert.equal(p.process([[new Float32Array(128).fill(.25)]],[[out]]),true);assert.ok(out.every(x=>x===0));}
 assert.equal(messages.length,2);assert.equal(messages[0].length,320);assert.ok(messages[0].every(x=>x===.25));
});
test("guarded energy calibration filters background and short bursts, then accepts sustained voice",()=>{
 const s=new Segmenter(RATE,"normal",true,700);
 assert.equal(s.calibrating,true);push(s,50,.02);assert.equal(s.calibrating,false);
 assert.deepEqual(push(s,100,.03),[]);assert.equal(s.active,false);
 push(s,10,.12);assert.deepEqual(push(s,40,0),[]);
 push(s,20,.12);assert.equal(push(s,35,0).length,1);s.reset();assert.equal(s.calibrating,false);
});

test("natural pause keeps hesitation inside one utterance and closes after 1.5 s",()=>{
 const s=new Segmenter(RATE,"normal",true);push(s,50,0);
 push(s,50,0);push(s,20,.10);assert.deepEqual(push(s,40,0),[]);push(s,20,.10);
 assert.deepEqual(push(s,74,0),[]);const out=push(s,1,0);assert.equal(out.length,1);
 assert.ok(out[0].length>=30+15+40+20+75);
});
test("next turn retains 600ms quiet pre-roll, not above-threshold voice; explicit reset discards carryover",()=>{
 const s=new Segmenter(RATE,"normal",true,1500);push(s,50,0);push(s,50,0);push(s,20,.10);
 const first=push(s,75,0);assert.equal(first.length,1);assert.equal(s.pre.length,30);
 assert.ok(s.pre.every(f=>f.every(x=>x===0)));push(s,15,.20);
 const next=s.flush();assert.ok(next);assert.equal(next.length,30+10);
 assert.ok(next.slice(0,25).every(f=>f.every(x=>x===0)));
 assert.equal(s.pre.length,0);assert.equal(s.flush(),null);
});
test("long pause selection does not commit after 1.5s, forced bound still holds",()=>{
 const s=new Segmenter(RATE,"normal",true,2200);push(s,50,0);push(s,20,.1);
 assert.deepEqual(push(s,75,0),[]);assert.equal(push(s,35,0).length,1);
 const max=push(s,MAX_FRAMES,.1);assert.equal(max.length,1);assert.equal(max[0].length,MAX_FRAMES);
});
