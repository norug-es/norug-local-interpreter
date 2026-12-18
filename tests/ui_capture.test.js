"use strict";
const vm=require("node:vm");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const test=require("node:test");
const source=fs.readFileSync("web/app.js","utf8");
const html=fs.readFileSync("web/index.html","utf8");
class Element {
 constructor(){this.value="";this.textContent="";this.hidden=false;this.disabled=false;this.files=[];this.handlers={};this.classList={toggle(){},add(){},remove(){}};}
 addEventListener(type,fn){this.handlers[type]=fn;}
 async fire(type){return this.handlers[type]?.();}
 pause(){} load(){} removeAttribute(k){delete this[k];}
}
function harness(){
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 const els=Object.fromEntries(ids.map(id=>[id,new Element()]));
 els.source.value="en";els.target.value="es";els.micMode.value="normal";els.profile.value="precision";els.trimEdges.checked=false;
 els.token.value="test-token";els.clipPanel.hidden=true;
 const requests=[], constraints=[], stopped=[], revoked=[];
 let blobCount=0;
 const stream={
  getAudioTracks:()=>[{getSettings:()=>({sampleRate:48000,echoCancellation:false,noiseSuppression:false,autoGainControl:false})}],
  getTracks:()=>[{stop(){stopped.push(true);}}]
 };
 class Recorder{
  constructor(s){this.stream=s;this.state="inactive";this.mimeType="audio/webm";}
  start(){this.state="recording";}
  stop(){this.state="inactive";this.ondataavailable({data:new Blob(["synthetic bytes"],{type:"audio/webm"})});this.onstop();}
 }
 const document={getElementById(id){assert.ok(els[id],"unknown DOM id "+id);return els[id];},createElement(){return {click(){},remove(){}};},body:{appendChild(){}}};
 const fetch=async(path,options)=>{
  requests.push({path,options});
  let data;
  if(path==="/api/status")data={whisper_configured:true,stt_backend:"cli",tts_available:true,tts:"espeak",translation_port:8081,default_profile:"precision"};
  else if(path.startsWith("/api/transcribe"))data={source:"en",original:"The meeting starts tomorrow at nine.",stt_backend:"cli",timings_ms:{decode:150,recognition:1000,stt:1150,translation:0,total:1150}};
  else data={source:"en",target:"es",original:"The meeting starts tomorrow at nine.",translation:"La reunión comienza mañana a las nueve.",stt_backend:"cli",timings_ms:{decode:150,recognition:1000,stt:1150,translation:200,total:1350}};
  return {ok:true,json:async()=>data};
 };
 const context=vm.createContext({document,window:{MediaRecorder:Recorder,addEventListener(){}},MediaRecorder:Recorder,navigator:{mediaDevices:{getUserMedia:async c=>{constraints.push(c);return stream;}},clipboard:{writeText:async()=>{}}},fetch,Headers,Blob,URLSearchParams,URL:{createObjectURL:()=> "blob:local/"+(++blobCount),revokeObjectURL:u=>revoked.push(u)},setInterval:()=>1,clearInterval(){},Date,console});
 vm.runInContext(source,context);
 return {els,requests,constraints,stopped,revoked};
}
test("recording is previewed before any audio upload",async()=>{
 const h=harness();const e=h.els;
 await e.connect.fire("click");
 await e.record.fire("click");await e.record.fire("click");
 assert.equal(h.requests.length,1);
 assert.equal(e.clipPanel.hidden,false);
 assert.equal(e.clipAudio.src,"blob:local/1");
 assert.equal(h.stopped.length,1);
 assert.equal(e.transcribeClip.disabled,false);
 await e.transcribeClip.fire("click");
 assert.equal(h.requests[1].path,"/api/transcribe?source=en&profile=precision&trim=0&neural_vad=0");
 assert.equal(e.original.value,"The meeting starts tomorrow at nine.");
 assert.equal(e.translate.disabled,false);
 assert.equal(e.clipPanel.hidden,false);
 await e.translate.fire("click");
 assert.equal(h.requests[2].path,"/api/translate");
 assert.match(e.result.textContent,/La reunión/);
});
test("raw microphone test requests all three filters off",async()=>{
 const h=harness();const e=h.els;
 await e.connect.fire("click");e.micMode.value="raw";
 await e.record.fire("click");await e.record.fire("click");
 const c=h.constraints[0].audio;
 assert.equal(c.echoCancellation,false);
 assert.equal(c.noiseSuppression,false);
 assert.equal(c.autoGainControl,false);
 assert.match(e.clipInfo.textContent,/Sin filtros/);
 await e.discardClip.fire("click");
 assert.equal(e.clipPanel.hidden,true);
 assert.equal(e.transcribeClip.disabled,true);
 assert.equal(h.revoked.length,1);
});
test("file selection previews and sends only on explicit processing",async()=>{
 const h=harness();const e=h.els;
 await e.connect.fire("click");
 e.file.files=[new Blob(["wav test"],{type:"audio/wav"})];
 await e.file.fire("change");
 assert.equal(h.requests.length,1);
 assert.equal(e.clipPanel.hidden,false);
 await e.processClip.fire("click");
 assert.equal(h.requests[1].path,"/api/audio?source=en&target=es&profile=precision&trim=0&neural_vad=0");
 assert.equal(h.requests[1].options.body,e.file.files[0]);
 assert.match(e.result.textContent,/La reunión/);
});
test("mode and edge trimming can change for the same clip without restart",async()=>{
 const h=harness();const e=h.els;
 await e.connect.fire("click");
 const original=new Blob(["wav test"],{type:"audio/wav"});
 e.file.files=[original];await e.file.fire("change");
 e.profile.value="fast";await e.profile.fire("change");e.trimEdges.checked=true;
 await e.transcribeClip.fire("click");
 assert.equal(h.requests[1].path,"/api/transcribe?source=en&profile=fast&trim=1&neural_vad=0");
 assert.equal(h.requests[1].options.body,original);
 e.profile.value="precision";await e.profile.fire("change");e.trimEdges.checked=false;
 await e.processClip.fire("click");
 assert.equal(h.requests[2].path,"/api/audio?source=en&target=es&profile=precision&trim=0&neural_vad=0");
 assert.equal(h.requests[2].options.body,original);
 assert.equal(e.clipPanel.hidden,false);
});
