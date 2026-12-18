"use strict";
const vm=require("node:vm"),fs=require("node:fs"),assert=require("node:assert/strict"),test=require("node:test");
const NorugContinuous=require("../web/continuous.js");
const script=fs.readFileSync("web/app.js","utf8"),html=fs.readFileSync("web/index.html","utf8");
class Element {
 constructor(tag="div"){this.tag=tag;this.value="";this.textContent="";this.hidden=false;this.disabled=false;this.checked=false;this.files=[];this.handlers={};this.children=[];this.classList={toggle(){},add(){},remove(){}};}
 addEventListener(type,fn){this.handlers[type]=fn;}async fire(type){return this.handlers[type]?.();}
 append(child){this.children.push(child);child.parent=this;}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
 get firstElementChild(){return this.children[0];}replaceChildren(){this.children=[];}
 pause(){} load(){} removeAttribute(k){delete this[k];}
}
const tick=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
function harness(){
 const els=Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>[x[1],new Element()]));
 els.source.value="en";els.target.value="es";els.profile.value="fast";els.micMode.value="normal";els.sensitivity.value="normal";els.qualityMode.value="off";els.pauseMs.value="700";els.token.value="test";
 const requests=[],pending=[],playbacks=[],docHandlers={},revoked=[],constraints=[];let node=null,closed=0,stopped=0;
 const track={enabled:true,stop(){stopped++;},addEventListener(){}};
 const stream={getTracks:()=>[track]};
 const connectable=()=>({connect(){},disconnect(){}});
 class Context{constructor(){this.sampleRate=16000;this.audioWorklet={addModule:async path=>assert.equal(path,"/pcm-worklet.js")};this.destination={};}async resume(){}async close(){closed++;}createMediaStreamSource(){return connectable();}createGain(){return {...connectable(),gain:{value:1}};}}
 class Worklet{constructor(ctx,name){assert.equal(name,"norug-pcm");this.port={onmessage:null};node=this;}connect(){}disconnect(){}}
 class FakeAudio{constructor(url){this.url=url;}async play(){playbacks.push(this);}pause(){} }
 const document={hidden:false,getElementById(id){assert.ok(els[id],id);return els[id];},createElement(tag){return new Element(tag);},querySelectorAll(){return els.continuousResults.children.flatMap(r=>r.children.filter(c=>c.tag==="button"));},addEventListener(t,fn){docHandlers[t]=fn;},body:{appendChild(){}}};
 const result=(i)=>({source:"en",target:"es",original:"Turn "+i,translation:"Turno "+i,profile:"fast",timings_ms:{total:1000,decode:10,recognition:800,translation:190}});
 const fetch=async(path,options)=>{
  requests.push({path,options});
  if(path==="/api/status")return {ok:true,json:async()=>({whisper_configured:true,stt_backend:"resident",translation_port:8082,default_profile:"fast",tts_available:true,tts:"espeak",neural_vad_available:true})};
  if(path==="/api/speak")return {ok:true,headers:new Headers({"Content-Type":"audio/wav"}),blob:async()=>new Blob(["wav"],{type:"audio/wav"})};
  assert.match(path,/^\/api\/(audio|transcribe)\?/);assert.equal(options.body.type,"audio/wav");
  return new Promise((resolve,reject)=>{
   const index=pending.length+1;
   const entry={done:false,resolve:(data=result(index))=>{entry.done=true;resolve({ok:true,json:async()=>data});},noSpeech:()=>{entry.done=true;resolve({ok:false,status:422,json:async()=>({error:"NO_SPEECH",message:"Sin voz"})});}};
   pending.push(entry);options.signal?.addEventListener("abort",()=>{entry.done=true;reject(Error("aborted"));},{once:true});
  });
 };
 const context=vm.createContext({document,window:{AudioContext:Context,AudioWorkletNode:Worklet,addEventListener(){}},navigator:{mediaDevices:{getUserMedia:async c=>{constraints.push(c);return stream;}}},NorugContinuous,Audio:FakeAudio,AbortController,fetch,Headers,Blob,URLSearchParams,URL:{createObjectURL:()=>"blob:synthetic",revokeObjectURL(url){revoked.push(url);}},setTimeout,clearTimeout,setInterval,clearInterval,Date,console});
 vm.runInContext(script,context);
 function feed(n,power){for(let i=0;i<n;i++)node?.port.onmessage?.({data:new Float32Array(320).fill(power)});}
 function speech(){feed(10,.1);feed(35,0);}
 return {els,requests,pending,playbacks,revoked,constraints,track,feed,speech,docHandlers,document,get stopped(){return stopped;},get closed(){return closed;},get audioCalls(){return requests.filter(x=>x.path.startsWith("/api/audio"));}};
}
test("foreground text mode captures while inference is pending, then drains FIFO",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");await e.startContinuous.fire("click");h.feed(100,0);assert.equal(h.audioCalls.length,0);
 h.speech();assert.equal(h.audioCalls.length,1);h.speech();assert.equal(h.audioCalls.length,1);assert.equal(h.stopped,0);
 h.pending[0].resolve();await tick();assert.equal(h.audioCalls.length,2);await e.stopContinuous.fire("click");assert.equal(h.stopped,1);
 h.pending[1].resolve();await tick();assert.equal(e.continuousResults.children.length,2);assert.equal(e.startContinuous.disabled,false);assert.equal(h.closed,1);
 assert.equal(e.continuousResults.children[0].children[2].textContent,"Turno 1");
 assert.equal(e.continuousResults.children[1].children[2].textContent,"Turno 2");
});
test("cancel stops microphone, aborts request, discards pending segment",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");await e.startContinuous.fire("click");h.speech();h.speech();assert.equal(h.audioCalls.length,1);await e.cancelContinuous.fire("click");await tick();
 assert.equal(h.stopped,1);assert.equal(h.audioCalls.length,1);assert.equal(h.audioCalls[0].options.signal.aborted,true);assert.equal(e.continuousResults.children.length,0);assert.equal(e.startContinuous.disabled,false);
});
test("read-aloud mode disables microphone from finalized turn through playback",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");e.autoVoice.checked=true;e.neuralVad.checked=true;await e.startContinuous.fire("click");h.speech();assert.equal(h.track.enabled,false);assert.match(h.audioCalls[0].path,/neural_vad=1/);h.speech();assert.equal(h.audioCalls.length,1);
 h.pending[0].resolve();await tick();assert.equal(h.playbacks.length,1);assert.equal(h.track.enabled,false);h.playbacks[0].onended();await tick();assert.equal(h.track.enabled,true);await e.stopContinuous.fire("click");assert.equal(h.stopped,1);
});
test("queue backpressure stops capture, retains accepted turns",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");await e.startContinuous.fire("click");for(let i=0;i<4;i++)h.speech();assert.equal(h.stopped,1);assert.equal(h.audioCalls.length,1);
 h.speech();assert.equal(h.audioCalls.length,1);
 for(let i=0;i<4;i++){h.pending[i].resolve();await tick();}
 assert.equal(h.audioCalls.length,4);assert.equal(e.continuousResults.children.length,4);assert.equal(e.startContinuous.disabled,false);
});
test("hidden page cancels microphone and pending queue",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");await e.startContinuous.fire("click");h.speech();h.document.hidden=true;h.docHandlers.visibilitychange();await tick();assert.equal(h.stopped,1);assert.equal(h.audioCalls[0].options.signal.aborted,true);
});
test("no-speech segment does not translate or stop live capture",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");await e.startContinuous.fire("click");h.speech();h.pending[0].noSpeech();await tick();assert.equal(h.stopped,0);assert.match(e.continuousResults.children[0].children[2].textContent,/Sin voz/);h.speech();h.pending[1].resolve();await tick();await e.stopContinuous.fire("click");
});

test("text mode does not reset a new turn when previous inference completes",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");await e.startContinuous.fire("click");h.speech();h.feed(10,.1);h.pending[0].resolve();await tick();
 h.feed(35,0);assert.equal(h.audioCalls.length,2);h.pending[1].resolve();await tick();await e.stopContinuous.fire("click");
});
test("protected mode requests gate, keeps original for review, never reads rejected result",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");e.qualityMode.value="guarded";e.keepDiagnostic.checked=true;e.autoVoice.checked=true;await e.startContinuous.fire("click");
 h.feed(50,.01);h.feed(20,.1);h.feed(35,0);assert.match(h.audioCalls[0].path,/quality=1/);
 h.pending[0].resolve({source:"en",target:"es",original:"Ardu",translation:null,review_required:true,quality:{reasons:["Puntuación baja"]},profile:"fast",timings_ms:{total:1000}});await tick();
 assert.equal(h.playbacks.length,0);assert.equal(h.track.enabled,true);await e.stopContinuous.fire("click");
 const row=e.continuousResults.children[0];assert.match(row.children[2].textContent,/No traducido/);assert.equal(row.children[3].textContent,"Revisar texto");assert.equal(row.children[4].controls,true);await row.children[3].fire("click");assert.equal(e.original.value,"Ardu");assert.equal(e.speak.disabled,true);
 await e.clearContinuous.fire("click");assert.equal(h.revoked.length,1);
});
test("manual review uses transcription endpoint and never auto-speaks",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");e.qualityMode.value="review";e.autoVoice.checked=true;await e.startContinuous.fire("click");h.feed(50,0);h.feed(20,.1);h.feed(35,0);
 assert.match(h.requests.at(-1).path,/^\/api\/transcribe\?/);h.pending[0].resolve({source:"en",original:"Hi",profile:"fast",timings_ms:{total:1000}});await tick();
 assert.equal(h.playbacks.length,0);assert.match(e.continuousResults.children[0].children[2].textContent,/Revisión manual/);await e.stopContinuous.fire("click");
});
test("opt-in diagnostics retains only five recordings",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");e.keepDiagnostic.checked=true;await e.startContinuous.fire("click");
 for(let i=0;i<6;i++){h.speech();h.pending[i].resolve();await tick();}
 await e.stopContinuous.fire("click");assert.equal(e.continuousResults.children.flatMap(r=>r.children.filter(c=>c.tag==="audio")).length,5);assert.equal(h.revoked.length,1);
 await e.clearContinuous.fire("click");assert.equal(h.revoked.length,6);
});

test("new natural pause produces one request across internal pause and displays quality signals",async()=>{
 const h=harness(),e=h.els;await e.connect.fire("click");e.qualityMode.value="guarded";e.pauseMs.value="1500";e.micMode.value="raw";await e.startContinuous.fire("click");
 assert.equal(h.constraints[0].audio.noiseSuppression,false);assert.equal(h.constraints[0].audio.autoGainControl,false);
 h.feed(50,0);h.feed(20,.1);h.feed(40,0);assert.equal(h.audioCalls.length,0);h.feed(20,.1);h.feed(75,0);assert.equal(h.audioCalls.length,1);
 h.pending[0].resolve({source:"en",target:"es",original:"Two thousand euros",translation:"Dos mil euros",review_required:false,quality:{min_avg_logprob:-.35,max_no_speech_prob:.1},profile:"fast",timings_ms:{total:1000}});await tick();await e.stopContinuous.fire("click");
 const meta=e.continuousResults.children[0].children[0].textContent;assert.match(meta,/logp -0.35/);assert.match(meta,/no voz 0.10/);assert.match(meta,/Revisa cifras/);
});
