"use strict";
const $=id=>document.getElementById(id);
let continuousSession=null,neuralAvailable=false,autoVoiceAvailable=false,segmentNumber=0,segmentCount=0,diagnostics=[];
let connected=false,busy=false,recording=false,starting=false,recorder=null,stream=null,tick=null,started=0,last=null,voiceURL=null,ttsAvailable=false,clip=null,clipURL=null;
function status(message,error=false){$("status").textContent=message;$("status").classList.toggle("error",error);}
function sync(){
 const locked=busy||recording||starting||!!continuousSession;
 for(const id of ["source","target","swap","file","token","connect","clear","micMode","profile","trimEdges","sensitivity","qualityMode","keepDiagnostic","pauseMs"]) $(id).disabled=locked;
 $("record").disabled=!connected||busy||starting||!!continuousSession;
 $("neuralVad").disabled=locked||!neuralAvailable;
 $("autoVoice").disabled=locked||!autoVoiceAvailable;
 $("startContinuous").disabled=!connected||locked||typeof NorugContinuous==="undefined";
 $("stopContinuous").disabled=!continuousSession?.capturing;
 $("cancelContinuous").disabled=!continuousSession;
 $("clearContinuous").disabled=locked||!segmentCount;
 $("clipAudio").controls=!continuousSession;$("audio").controls=!continuousSession;
 for(const button of (document.querySelectorAll?.(".segment button")||[]))button.disabled=locked;
 for(const entry of diagnostics){entry.audio.controls=!locked;entry.audio.hidden=locked;entry.download.disabled=locked;}
 $("processClip").disabled=!connected||locked||!clip;
 $("transcribeClip").disabled=!connected||locked||!clip;
 $("discardClip").disabled=locked||!clip;
 $("downloadClip").disabled=locked||!clip;
 $("translate").disabled=!connected||locked||!$("original").value.trim();
 $("original").readOnly=locked;
 $("speak").disabled=!connected||locked||!last||!ttsAvailable;
 $("copy").disabled=!last||locked;
 $("reply").disabled=!last||locked;
}
function resetResult(){
 last=null;$("result").textContent="La traducción aparecerá aquí.";$("latency").textContent="";$("breakdown").hidden=true;$("breakdown").textContent="";
 $("audio").pause();$("audio").hidden=true;$("audio").removeAttribute("src");
 if(voiceURL){URL.revokeObjectURL(voiceURL);voiceURL=null;}
 sync();
}
const profileNames={precision:"Precisión",balanced:"Equilibrado",fast:"Rápido"};
function profileHint(){
 const hints={precision:"Contexto completo. Prioriza la fidelidad.",balanced:"Contexto intermedio experimental; hasta 12 s.",fast:"Contexto reducido experimental; hasta 12 s."};
 $("profileHint").textContent=hints[$("profile").value]||hints.precision;
}
function audioMetrics(data,only=false){
 const m=data.timings_ms,sec=v=>(v/1000).toFixed(2)+" s";
 const parts=["Audio "+sec((m.decode||0)+(m.preprocess||0)),"Whisper "+sec(m.recognition??m.stt)];
 if(!only)parts.push("LLM "+sec(m.translation));
 parts.push(profileNames[data.profile]||data.stt_backend||"cli");
 if(m.audio_ctx!==undefined)parts.push(m.audio_ctx?"Ctx "+m.audio_ctx:"Ctx completo");
 if(m.duration_ms!==undefined&&m.effective_duration_ms!==undefined)parts.push("Audio "+sec(m.duration_ms)+" → "+sec(m.effective_duration_ms));
 if(m.trim_requested)parts.push("Recorte "+sec(m.trimmed_ms||0));
 if(m.neural_vad_requested)parts.push("Silero solicitado");
 return parts.join(" · ");
}
function pair(){const source=$("source").value,target=$("target").value;if(source===target)throw Error("Elige dos idiomas distintos.");return {source,target};}
async function request(path,options={}){
 const headers=new Headers(options.headers||{});headers.set("Authorization","Bearer "+$("token").value.trim());
 const res=await fetch(path,{...options,headers,cache:"no-store"});
 if(!res.ok){let msg="Error HTTP "+res.status,code;try{const info=await res.json();msg=info.message||msg;code=info.error;}catch{}const err=Error(msg);err.code=code;err.status=res.status;throw err;}
 return res;
}
async function connect(){
 busy=true;sync();try{const info=await (await request("/api/status")).json();
 connected=true;ttsAvailable=info.tts_available;neuralAvailable=!!info.neural_vad_available;autoVoiceAvailable=!!ttsAvailable&&info.tts==="espeak";
 if(!neuralAvailable)$("neuralVad").checked=false;
 if(!autoVoiceAvailable)$("autoVoice").checked=false;
 $("vadHint").textContent=neuralAvailable?"Silero local disponible para filtrar los segmentos (experimental).":"Modelo Silero no configurado; los otros modos siguen disponibles.";
 if(info.default_profile in profileNames)$("profile").value=info.default_profile;
 profileHint();
 $("connection").textContent=(info.whisper_configured?("Whisper "+((info.stt_backend||"cli").split("-")[0])):"Whisper no configurado")+" · "+(ttsAvailable?"Voz: "+info.tts:"Voz desactivada")+" · Puerto LLM "+info.translation_port;
 status("API conectada. La disponibilidad del LLM se comprueba al traducir.");
 }catch(e){connected=false;ttsAvailable=false;neuralAvailable=false;autoVoiceAvailable=false;status(e.message,true);}finally{busy=false;sync();}
}
async function task(operation){
 if(busy||continuousSession)return;busy=true;sync();try{await operation();}catch(e){status(e.message||"Error local.",true);}finally{busy=false;sync();}
}
function show(data){
 resetResult();last=data;$("original").value=data.original;$("result").textContent=data.translation;
 const m=data.timings_ms, sec=v=>(v/1000).toFixed(2)+" s";
 $("latency").textContent=sec(m.total)+" · motores";
 $("breakdown").textContent=data.stt_backend==="text"?"Traducción "+sec(m.translation):audioMetrics(data);
 $("breakdown").hidden=false;
 status("Traducción terminada. Verifica nombres, cifras y términos técnicos.");sync();
}
function clearClip(){
 $("clipAudio").pause();$("clipAudio").removeAttribute("src");$("clipAudio").load();
 if(clipURL){URL.revokeObjectURL(clipURL);clipURL=null;}
 clip=null;$("clipInfo").textContent="";$("clipPanel").hidden=true;sync();
}
function setClip(blob,info){
 if(!blob?.size)throw Error("La grabación está vacía.");
 if(blob.size>24*1024*1024)throw Error("El audio excede 24 MB.");
 clearClip();resetResult();$("original").value="";
 clip=blob;clipURL=URL.createObjectURL(blob);$("clipAudio").src=clipURL;
 $("clipInfo").textContent=info+" · "+Math.round(blob.size/1024)+" KB · "+(blob.type||"formato desconocido");
 $("clipPanel").hidden=false;
 status("Audio listo. Escúchalo y luego pulsa Solo transcribir para comprobar Whisper.");sync();
}
async function audioRequest(blob,langs,only=false){
 if(!blob?.size)throw Error("No se grabó audio.");
 if(blob.size>24*1024*1024)throw Error("El archivo excede 24 MB.");
 $("clipAudio").pause();resetResult();status(only?"Reconociendo voz localmente…":"Transcribiendo y traduciendo localmente…");
 const query=new URLSearchParams(only?{source:langs.source}:langs);
 query.set("profile",$("profile").value);query.set("trim",$("trimEdges").checked?"1":"0");query.set("neural_vad",$("neuralVad").checked?"1":"0");
 const res=await request((only?"/api/transcribe?":"/api/audio?")+query,{method:"POST",headers:{"Content-Type":blob.type||"application/octet-stream"},body:blob});
 const data=await res.json();
 if(!only){show(data);return;}
 $("original").value=data.original;$("result").textContent="Revisa el texto original y pulsa Traducir texto.";
 const m=data.timings_ms,sec=v=>(v/1000).toFixed(2)+" s";
 $("latency").textContent=sec(m.total)+" · reconocimiento";
 $("breakdown").textContent=audioMetrics(data,true);
 $("breakdown").hidden=false;status("Transcripción completada. Corrige el texto antes de traducir si es necesario.");sync();
}
function stopRecording(){
 if(recorder&&recorder.state==="recording")recorder.stop();
}
function micInfo(settings,raw){
 const flag=v=>v===true?"sí":v===false?"no":"n/d";
 return (raw?"Sin filtros (solicitado)":"Normal")+" · "+(settings.sampleRate?settings.sampleRate+" Hz · ":"")+"Eco "+flag(settings.echoCancellation)+", ruido "+flag(settings.noiseSuppression)+", ganancia "+flag(settings.autoGainControl);
}
async function startRecording(){
 if(continuousSession)return;
 if(recording){stopRecording();return;}
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status("El navegador no admite grabación local. Usa un archivo de audio.",true);return;}
 starting=true;sync();
 try{
 $("clipAudio").pause();$("audio").pause();
 const raw=$("micMode").value==="raw";
 const constraints=raw?{echoCancellation:false,noiseSuppression:false,autoGainControl:false}:{echoCancellation:true,noiseSuppression:true};
 stream=await navigator.mediaDevices.getUserMedia({audio:constraints});
 const settings=stream.getAudioTracks()[0]?.getSettings?.()||{};
 const capture=micInfo(settings,raw);
 clearClip();resetResult();$("file").value="";$("original").value="";
 const current=new MediaRecorder(stream);recorder=current;const chunks=[];let failed=false;
 current.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
 current.onerror=()=>{failed=true;status("Falló la grabación.",true);stopRecording();};
 current.onstop=()=>{
 clearInterval(tick);stream?.getTracks().forEach(t=>t.stop());stream=null;
 recording=false;$("record").classList.remove("active");$("recordLabel").textContent="Pulsa para grabar";$("timer").textContent="00:00";
 const duration=((Date.now()-started)/1000).toFixed(1);
 const blob=new Blob(chunks,{type:current.mimeType||chunks[0]?.type||"audio/webm"});recorder=null;
 if(!failed){try{setClip(blob,duration+" s · "+capture);}catch(e){status(e.message,true);}}
 sync();};
 current.start();recording=true;started=Date.now();$("record").classList.add("active");$("recordLabel").textContent="Pulsa para terminar";
 tick=setInterval(()=>{const secs=Math.floor((Date.now()-started)/1000);$("timer").textContent="00:"+String(secs).padStart(2,"0");if(secs>=12)stopRecording();},125);
 status("Grabando. Pulsa nuevamente para escuchar el audio original.");
 }catch(e){stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null;recording=false;status("Micrófono no disponible: "+e.message,true);}
 finally{starting=false;sync();}
}
/* Continuous mode: bounded queue, per-session options, no overlapping API calls. */
function continuousStatus(message){$("continuousStatus").textContent=message;}
function releaseCapture(s){
 s.capturing=false;s.paused=false;
 if(s.node){s.node.port.onmessage=null;try{s.node.disconnect();}catch{}s.node=null;}
 try{s.source?.disconnect();}catch{}try{s.silent?.disconnect();}catch{}
 s.stream?.getTracks().forEach(t=>t.stop());s.stream=null;
 if(s.ctx){const c=s.ctx;s.ctx=null;c.close().catch(()=>{});}
 s.segmenter?.reset();
}
function finishContinuous(s){
 if(continuousSession!==s||s.starting||s.capturing||s.pumping||s.queue.size)return;
 continuousSession=null;continuousStatus(s.notice||"Captura detenida. Puedes revisar los segmentos o iniciar otra conversación.");sync();
}
function pauseForVoice(s){
 if(!s.capturing)return;s.paused=true;s.segmenter.reset();
 s.stream?.getTracks().forEach(t=>{t.enabled=false;});
}
function resumeAfterVoice(s){
 if(!s.capturing||s.cancelled||!s.paused)return;s.segmenter.reset();s.paused=false;
 s.stream?.getTracks().forEach(t=>{t.enabled=true;});
}
function removeDiagnostic(entry){
 entry.audio.pause();entry.audio.removeAttribute("src");entry.audio.load();URL.revokeObjectURL(entry.url);
 entry.audio.remove();entry.download.remove();diagnostics=diagnostics.filter(d=>d!==entry);
}
function clearDiagnostics(){for(const entry of [...diagnostics])removeDiagnostic(entry);}
function addSegment(data,number,error=null,blob=null){
 const row=document.createElement("article");row.className="segment"+(error?" error":data.review_required?" review":"");
 const meta=document.createElement("p");meta.className="segmentMeta";
 meta.textContent=error?"Segmento "+number+" · error":"Segmento "+number+" · "+(data.timings_ms.total/1000).toFixed(2)+" s motores · "+(profileNames[data.profile]||data.stt_backend)+(Number.isFinite(data.timings_ms.duration_ms)?" · Audio "+(data.timings_ms.duration_ms/1000).toFixed(2)+" s":"");
 if(!error){
  const q=data.quality;
  if(q){const lp=q.min_avg_logprob,ns=q.max_no_speech_prob;meta.textContent+=Number.isFinite(lp)&&Number.isFinite(ns)?" · logp "+lp.toFixed(2)+" · no voz "+ns.toFixed(2):" · métricas no disponibles";}
  if(!data.review_required&&/[0-9€$£]|\b(euros?|dollars?|pounds?|libras?|dólares?)\b/i.test(data.original+" "+data.translation))meta.textContent+=" · Revisa cifras/importes";
 }
 row.append(meta);
 const original=document.createElement("p");original.className="segmentSource";original.textContent=error?"No se procesó el audio.":data.original;row.append(original);
 const result=document.createElement("p");result.className="segmentResult";result.textContent=error||(data.review_required?"Revisión necesaria · No traducido. "+(data.quality?.reasons||[]).join(" "):data.translation);row.append(result);
 if(!error){
  const button=document.createElement("button");button.className="ghost";button.textContent=data.review_required?"Revisar texto":"Usar / escuchar";button.disabled=true;
  button.addEventListener("click",()=>{if(!continuousSession&&!busy){$("source").value=data.source;$("target").value=data.target;if(data.review_required){$("original").value=data.original;resetResult();status("Revisa el texto original antes de pulsar Traducir texto.");}else{show(data);status("Segmento seleccionado. Pulsa Escuchar si quieres reproducirlo.");}}});row.append(button);
 }
 if(blob){
  const audio=document.createElement("audio"),url=URL.createObjectURL(blob);
  audio.src=url;audio.preload="none";audio.controls=false;audio.hidden=true;audio.setAttribute?.("aria-label","Audio original del segmento "+number);
  const download=document.createElement("button");download.className="ghost";download.textContent="Guardar audio "+number;
  download.addEventListener("click",()=>{if(continuousSession||busy||recording||starting)return;const a=document.createElement("a");a.href=url;a.download="norug-segment-"+number+".wav";a.click();});
  row.append(audio);row.append(download);diagnostics.push({row,audio,download,url});if(diagnostics.length>5)removeDiagnostic(diagnostics[0]);
 }
 const list=$("continuousResults");list.append(row);list.hidden=false;segmentCount++;
 if(segmentCount>20){const old=list.firstElementChild;for(const entry of [...diagnostics])if(entry.row===old)removeDiagnostic(entry);old?.remove();segmentCount=20;}
 sync();
}
async function playAuto(s,data){
 const res=await request("/api/speak",{method:"POST",signal:s.abort.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({text:data.translation,language:data.target})});
 if(s.cancelled)return;
 if(!res.headers.get("Content-Type")?.startsWith("audio/"))throw Error("Lectura automática requiere eSpeak; usa Escuchar manualmente.");
 const blob=await res.blob();if(s.cancelled)return;
 const url=URL.createObjectURL(blob),player=new Audio(url);
 try{
  await new Promise((resolve,reject)=>{
   let done=false;let timer;
   const finish=err=>{if(done)return;done=true;clearTimeout(timer);player.onended=null;player.onerror=null;player.pause();s.stopPlayback=null;err?reject(err):resolve();};
   s.stopPlayback=()=>finish();player.onended=()=>finish();player.onerror=()=>finish(Error("No se pudo reproducir el segmento."));
   timer=setTimeout(()=>finish(Error("Tiempo de reproducción agotado.")),90000);
   player.play().catch(e=>finish(e));
  });
 }finally{URL.revokeObjectURL(url);}
}
async function pumpContinuous(s){
 if(s.pumping||s.cancelled)return;s.pumping=true;sync();
 try{
  while(s.queue.size&&!s.cancelled){
   const item=s.queue.shift();s.abort=new AbortController();
   continuousStatus((s.paused?"Micrófono pausado · ":"")+"Procesando segmento "+item.number+" · "+s.queue.size+" en cola");
   const q=new URLSearchParams({...s.options.langs,profile:s.options.profile,trim:s.options.trim?"1":"0",neural_vad:s.options.neural?"1":"0"});
   try{
    if(s.options.quality==="guarded")q.set("quality","1");
    const res=await request((s.options.quality==="review"?"/api/transcribe?":"/api/audio?")+q,{method:"POST",signal:s.abort.signal,headers:{"Content-Type":"audio/wav"},body:item.blob});
    const data=await res.json();if(s.cancelled)break;
    if(s.options.quality==="review"){data.target=s.options.langs.target;data.review_required=true;data.translation=null;data.quality={reasons:["Revisión manual solicitada."]};}
    // Unknown or malformed guard result must not trigger playback.
    if(s.options.quality==="guarded"&&(data.review_required!==false||typeof data.translation!=="string")){data.review_required=true;}
    addSegment(data,item.number,null,s.options.diagnostic?item.blob:null);
    if(s.options.autoVoice&&!data.review_required){
     continuousStatus("Micrófono pausado · leyendo segmento "+item.number);
     try{await playAuto(s,data);}catch(e){if(!s.cancelled){s.options.autoVoice=false;s.notice="Lectura automática no disponible. Usa Usar / escuchar al terminar.";status(s.notice,true);}}
    }
   }catch(e){
    if(!s.cancelled&&e.code==="NO_SPEECH"){addSegment(null,item.number,"Sin voz reconocible; no se tradujo.",s.options.diagnostic?item.blob:null);continue;}
    if(!s.cancelled){addSegment(null,item.number,e.message||"Error local",s.options.diagnostic?item.blob:null);const dropped=s.queue.clear();s.notice="Error: captura detenida; "+dropped+" segmentos pendientes descartados. Repite el turno.";releaseCapture(s);status(s.notice,true);}
    break;
   }finally{s.abort=null;}
  }
 }finally{
  s.pumping=false;
  if(s.capturing&&!s.cancelled){resumeAfterVoice(s);continuousStatus(s.notice||"Escuchando · habla normalmente.");}
  finishContinuous(s);sync();
 }
}
function queueSegment(s,frames){
 if(!frames||s.cancelled)return;
 const item={number:++segmentNumber,blob:NorugContinuous.encodeWav(frames,s.rate)};
 if(!s.queue.push(item)){s.notice="Cola llena: captura detenida; el último segmento no se envió.";releaseCapture(s);continuousStatus(s.notice);return;}
 if(s.options.autoVoice)pauseForVoice(s);
 if(s.queue.full){s.notice="Cola llena: captura detenida; se completan los segmentos aceptados. Reinicia después.";releaseCapture(s);continuousStatus(s.notice);}
 void pumpContinuous(s);sync();
}
async function startContinuous(){
 if(!connected||busy||recording||starting||continuousSession)return;
 if(typeof NorugContinuous==="undefined"||!navigator.mediaDevices?.getUserMedia||!window.AudioContext||!window.AudioWorkletNode){continuousStatus("Este navegador no admite AudioWorklet. Usa el modo manual.");return;}
 let langs;try{langs=pair();}catch(e){continuousStatus(e.message);return;}
 const s={queue:new NorugContinuous.BoundedQueue(3),starting:true,capturing:false,pumping:false,paused:false,cancelled:false,notice:"",stream:null,ctx:null,node:null,segmenter:null,abort:null,stopPlayback:null,options:{langs,profile:$("profile").value,trim:$("trimEdges").checked,neural:$("neuralVad").checked,autoVoice:$("autoVoice").checked&&autoVoiceAvailable,sensitivity:$("sensitivity").value,quality:$("qualityMode").value,diagnostic:$("keepDiagnostic").checked,pauseMs:Number($("pauseMs").value)||1500,raw:$("micMode").value==="raw"}};
 continuousSession=s;sync();continuousStatus("Solicitando micrófono para conversación continua…");$("clipAudio").pause();$("audio").pause();for(const d of diagnostics)d.audio.pause();
 try{
  s.ctx=new window.AudioContext();const resumed=s.ctx.resume().then(()=>true,()=>false);
  const media=await navigator.mediaDevices.getUserMedia({audio:s.options.raw?{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}:{echoCancellation:true,noiseSuppression:true,channelCount:1}});
  if(s.cancelled){media.getTracks().forEach(t=>t.stop());return;}
  s.stream=media;if(!await resumed)throw Error("No se pudo activar el contexto de audio.");
  if(s.cancelled)return;
  await s.ctx.audioWorklet.addModule("/pcm-worklet.js");if(s.cancelled)return;
  s.rate=s.ctx.sampleRate;s.segmenter=new NorugContinuous.Segmenter(s.rate,s.options.sensitivity,s.options.quality!=="off",s.options.pauseMs);
  s.source=s.ctx.createMediaStreamSource(media);s.node=new window.AudioWorkletNode(s.ctx,"norug-pcm",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
  s.silent=s.ctx.createGain();s.silent.gain.value=0;s.source.connect(s.node);s.node.connect(s.silent);s.silent.connect(s.ctx.destination);
  s.node.port.onmessage=e=>{if(s.capturing&&!s.paused&&!s.cancelled){try{const calibrating=s.segmenter.calibrating;const frames=s.segmenter.push(e.data);if(calibrating&&!s.segmenter.calibrating)continuousStatus("Escuchando · habla normalmente.");if(frames)queueSegment(s,frames);}catch(err){s.notice="Captura detenida: "+err.message;releaseCapture(s);finishContinuous(s);}}};
  s.capturing=true;for(const t of media.getTracks())t.addEventListener?.("ended",()=>{if(s.capturing){s.notice="Micrófono desconectado.";stopContinuous();}});
  if(s.segmenter.calibrating)continuousStatus("Calibrando ambiente · guarda silencio un segundo.");else continuousStatus("Escuchando · el turno se cierra tras " +(s.segmenter.pauseFrames*0.02).toFixed(1)+" s de pausa. "+(s.options.autoVoice?"Lectura por turnos.":"Captura mientras procesa."));
 }catch(e){if(!s.cancelled)s.notice="No se pudo iniciar: "+(e.message||"AudioWorklet no disponible")+". Usa el modo manual.";releaseCapture(s);}
 finally{s.starting=false;finishContinuous(s);sync();}
}
function stopContinuous(){
 const s=continuousSession;if(!s||!s.capturing)return;
 s.capturing=false;const frames=s.segmenter?.flush();
 // The final partial speech turn is retained when it meets the minimum voice length.
 if(frames&&!s.queue.full){try{queueSegment(s,frames);}catch(e){s.notice="No se pudo preparar el último segmento: "+e.message;}}
 else if(frames)s.notice="Cola llena: no se pudo enviar el último segmento.";
 releaseCapture(s);if(!s.notice)s.notice="Captura detenida; finalizando segmentos pendientes.";continuousStatus(s.notice);
 finishContinuous(s);sync();
}
function cancelContinuous(){
 const s=continuousSession;if(!s)return;s.cancelled=true;const dropped=s.queue.clear();s.abort?.abort();s.stopPlayback?.();releaseCapture(s);
 s.notice="Captura cancelada; "+dropped+" segmentos sin enviar descartados. El motor puede terminar la solicitud ya iniciada.";continuousStatus(s.notice);finishContinuous(s);sync();
}
$("startContinuous").addEventListener("click",startContinuous);
$("stopContinuous").addEventListener("click",stopContinuous);
$("cancelContinuous").addEventListener("click",cancelContinuous);
$("clearContinuous").addEventListener("click",()=>{if(continuousSession||busy)return;clearDiagnostics();$("continuousResults").replaceChildren();$("continuousResults").hidden=true;segmentCount=0;sync();});
document.addEventListener?.("visibilitychange",()=>{if(document.hidden&&continuousSession)cancelContinuous();});
$("profile").addEventListener("change",profileHint);
$("connect").addEventListener("click",connect);
$("token").addEventListener("input",()=>{connected=false;ttsAvailable=false;neuralAvailable=false;autoVoiceAvailable=false;$("connection").textContent="Token modificado. Conecta nuevamente.";sync();});
$("original").addEventListener("input",()=>{if(last)resetResult();sync();});
$("file").addEventListener("change",()=>{const f=$("file").files[0];if(!f)return;try{setClip(f,"Archivo seleccionado");}catch(e){clearClip();status(e.message,true);}});
$("source").addEventListener("change",resetResult);$("target").addEventListener("change",resetResult);
$("swap").addEventListener("click",()=>{const a=$("source").value;$("source").value=$("target").value;$("target").value=a;resetResult();});
$("clear").addEventListener("click",()=>{$("original").value="";$("file").value="";clearClip();resetResult();status("Audio, texto y resultado eliminados de la interfaz.");});
$("record").addEventListener("click",startRecording);
$("processClip").addEventListener("click",()=>task(()=>audioRequest(clip,pair())));
$("transcribeClip").addEventListener("click",()=>task(()=>audioRequest(clip,{source:$("source").value},true)));
$("discardClip").addEventListener("click",()=>{$("file").value="";clearClip();status("Audio descartado; la transcripción visible no ha cambiado.");});
$("downloadClip").addEventListener("click",()=>{
 if(!clip||!clipURL)return;
 const t=clip.type.toLowerCase(),ext=t.includes("webm")?"webm":t.includes("ogg")?"ogg":t.includes("mp4")||t.includes("m4a")?"m4a":t.includes("wav")?"wav":t.includes("mpeg")?"mp3":t.includes("flac")?"flac":t.includes("aac")?"aac":"audio";
 const a=document.createElement("a");a.href=clipURL;a.download="norug-audio-"+Date.now()+"."+ext;document.body.appendChild(a);a.click();a.remove();
 status("Descarga solicitada. El archivo guardado queda bajo tu control.");
});
$("translate").addEventListener("click",()=>task(async()=>{const langs=pair();const text=$("original").value;resetResult();status("Traduciendo localmente…");show(await (await request("/api/translate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...langs,text})})).json());}));
$("copy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(last.translation);status("Traducción copiada.");}catch{status("No se pudo copiar. Selecciona manualmente el resultado.",true);}});
$("reply").addEventListener("click",()=>{const a=last.source;$("source").value=last.target;$("target").value=a;$("original").value="";resetResult();status("Idiomas invertidos; listo para responder.");});
$("speak").addEventListener("click",()=>task(async()=>{$("clipAudio").pause();status("Sintetizando voz…");const res=await request("/api/speak",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:last.translation,language:last.target})});
 if(res.headers.get("Content-Type").startsWith("audio/")){
  if(voiceURL)URL.revokeObjectURL(voiceURL);voiceURL=URL.createObjectURL(await res.blob());$("audio").src=voiceURL;$("audio").hidden=false;
  try{await $("audio").play();status("Reproduciendo voz local.");}catch{status("Audio preparado. Pulsa reproducir.");}
 }else{status("Solicitud aceptada por el motor Android; confirma que escuchas la voz.");}
}));
window.addEventListener("pagehide",()=>{clearDiagnostics();if(continuousSession)cancelContinuous();stream?.getTracks().forEach(t=>t.stop());if(voiceURL)URL.revokeObjectURL(voiceURL);if(clipURL)URL.revokeObjectURL(clipURL);});
sync();
