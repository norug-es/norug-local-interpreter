/* AudioWorklet: copy mono microphone samples into 20 ms frames, never play microphone output. */
class NorugPCM extends AudioWorkletProcessor {
 constructor(){super();this.size=Math.round(sampleRate*0.02);this.frame=new Float32Array(this.size);this.offset=0;}
 process(inputs,outputs){
  for(const channel of (outputs[0]||[]))channel.fill(0);
  const data=inputs[0]?.[0];if(!data)return true;
  for(let i=0;i<data.length;i++){
   this.frame[this.offset++]=data[i];
   if(this.offset===this.size){const frame=this.frame;this.port.postMessage(frame,[frame.buffer]);this.frame=new Float32Array(this.size);this.offset=0;}
  }
  return true;
 }
}
registerProcessor("norug-pcm",NorugPCM);
