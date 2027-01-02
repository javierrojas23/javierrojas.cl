import { WorkletSynthesizer, Sequencer } from "spessasynth_lib";

// Experimento: un solo AudioContext y una sola instancia de SpessaSynth.
// El canal elegido para el metalófono se reserva para la ejecución manual
// cuando el usuario activa "Silenciar metalófono" durante la reproducción.
let audioContext=null, synth=null, midiSequencer=null;
let outputGain=null, initPromise=null;
const SOUNDFONT_URL="https://recursos.javierrojas.cl/metalofono/MuseScore_General.sf3";
const channelPrograms=new Map();
const MANUAL_PROGRAM=9;
let manualChannel=0, manualProgramReady=false;

function reportProgress(percent,message){
  window.dispatchEvent(new CustomEvent("soundfont-progress",{detail:{percent,message}}));
}
async function readSoundFont(response){
  const total=Number(response.headers.get("content-length"))||0;
  if(!response.body?.getReader){
    reportProgress(total?8:null,"Descargando MuseScore General SF3...");
    const buffer=await response.arrayBuffer();
    reportProgress(76,"Descarga completa. Preparando el motor de audio...");
    return buffer;
  }
  const reader=response.body.getReader(),chunks=[];
  let loaded=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    chunks.push(value);loaded+=value.byteLength;
    const mb=(loaded/1048576).toFixed(1);
    if(total>0)reportProgress(8+(loaded/total)*68,`Descargando MuseScore General SF3... ${mb} MB de ${(total/1048576).toFixed(1)} MB`);
    else reportProgress(null,`Descargando MuseScore General SF3... ${mb} MB recibidos`);
  }
  const bytes=new Uint8Array(loaded);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  reportProgress(76,"Descarga completa. Preparando el motor de audio...");
  return bytes.buffer;
}
function selectedManualChannel(){
  const value=Number(document.getElementById("midiChannel")?.value??0);
  return Number.isInteger(value)&&value>=0&&value<=15?value:0;
}
function configureManualChannel(channel=selectedManualChannel()){
  if(!synth)return false;
  manualChannel=channel;
  synth.programChange(manualChannel,MANUAL_PROGRAM);
  channelPrograms.set(manualChannel,MANUAL_PROGRAM);
  manualProgramReady=true;
  return true;
}
export async function initSoundFont(){
  if(synth&&audioContext)return {synth};
  if(initPromise)return initPromise;
  initPromise=(async()=>{
    reportProgress(1,"Iniciando un único motor de audio...");
    const AudioContextClass=window.AudioContext||window.webkitAudioContext;
    if(!AudioContextClass)throw new Error("Este navegador no admite Web Audio.");
    audioContext=new AudioContextClass({latencyHint:"interactive"});
    const initialResume=audioContext.resume().catch(()=>{});
    reportProgress(3,"Preparando AudioWorklet...");
    await audioContext.audioWorklet.addModule("./vendor/spessasynth_lib/dist/spessasynth_processor.min.js");
    synth=new WorkletSynthesizer(audioContext);
    midiSequencer=new Sequencer(synth,{skipToFirstNoteOn:false});
    reportProgress(6,"Esperando que SpessaSynth esté listo...");
    let readyTimer;
    try{
      await Promise.race([
        synth.isReady,
        new Promise((_,reject)=>{readyTimer=setTimeout(()=>reject(new Error("El sintetizador no respondió a tiempo.")),30000);})
      ]);
    }finally{clearTimeout(readyTimer);}
    reportProgress(8,"Descargando MuseScore General SF3...");
    const response=await fetch(SOUNDFONT_URL,{mode:"cors",credentials:"omit",cache:"force-cache"});
    if(!response.ok)throw new Error("No se pudo cargar MuseScore General SF3 desde R2 (HTTP "+response.status+").");
    if(response.type==="opaque")throw new Error("R2 no permite leer el SoundFont por CORS.");
    const soundFont=await readSoundFont(response);
    reportProgress(80,"Cargando MuseScore General SF3 en el motor...");
    await synth.soundBankManager.addSoundBank(soundFont,"musescore-main");
    reportProgress(95,"Configurando Glockenspiel manual...");
    configureManualChannel();
    const gain=audioContext.createGain();
    gain.gain.value=Number(document.getElementById("volume")?.value||72)/100;
    synth.connect(gain);gain.connect(audioContext.destination);outputGain=gain;
    await new Promise(resolve=>setTimeout(resolve,0));
    if(!synth||audioContext?.state==="closed")throw new Error("El sistema de audio se cerró durante la preparación.");
    initialResume.catch(()=>{});
    reportProgress(100,"¡El motor de audio está listo!");
    window.dispatchEvent(new CustomEvent("soundfont-ready"));
    return {synth};
  })().catch(async error=>{
    initPromise=null;
    try{synth?.destroy();}catch(_){}
    synth=null;midiSequencer=null;outputGain=null;manualProgramReady=false;
    const context=audioContext;audioContext=null;
    if(context&&context.state!=="closed"){try{await context.close();}catch(_){}}
    window.dispatchEvent(new CustomEvent("soundfont-error",{detail:{message:error?.message||String(error)}}));
    throw error;
  });
  return initPromise;
}
export async function noteOn(channel,note,velocity,program=0,scheduledTime,forceProgramChange=false){
  await initSoundFont();
  if(audioContext.state==="suspended")await audioContext.resume();
  const opts=Number.isFinite(scheduledTime)?{time:scheduledTime}:undefined;
  if(channel!==9){
    const previous=channelPrograms.get(channel);
    if(forceProgramChange||previous!==program){synth.programChange(channel,program,opts);channelPrograms.set(channel,program);}
  }
  synth.noteOn(channel,note,Math.max(1,Math.min(127,velocity)),opts);
}
export async function noteOff(channel,note,scheduledTime){
  if(!synth)return;
  synth.noteOff(channel,note,Number.isFinite(scheduledTime)?{time:scheduledTime}:undefined);
}
export async function stopAll(){synth?.stopAll(true);}
export async function setVolume(value){
  const v=Math.max(0,Math.min(1,value));
  if(outputGain&&audioContext)outputGain.gain.setTargetAtTime(v,audioContext.currentTime,.02);
}

window.midiSoundfontInit=initSoundFont;
window.midiSoundfontResume=async()=>{
  if(!synth||!audioContext||audioContext.state==="closed")await initSoundFont();
  if(audioContext.state!=="running")await audioContext.resume();
  if(audioContext.state!=="running")throw new Error("Safari no pudo activar el sistema de audio. Toca nuevamente Reproducir.");
  if(!manualProgramReady||manualChannel!==selectedManualChannel())configureManualChannel();
};
window.sfNoteOn=(ch,note,vel,program,time)=>noteOn(ch,note,vel,program,time).catch(error=>{
  console.error("SoundFont Note On:",error);
  const status=document.getElementById("status");if(status)status.textContent="Error de audio: "+error.message;
  throw error;
});
window.sfNoteOff=(ch,note,time)=>noteOff(ch,note,time);
window.sfScheduleNoteOn=(ch,note,vel,program=0,time)=>{
  if(!synth||!audioContext||audioContext.state!=="running")throw new Error("El sintetizador no está activo.");
  const opts=Number.isFinite(time)?{time}:undefined;
  if(ch!==9&&channelPrograms.get(ch)!==program){synth.programChange(ch,program,opts);channelPrograms.set(ch,program);}
  synth.noteOn(ch,note,Math.max(1,Math.min(127,vel)),opts);
};
window.sfScheduleNoteOff=(ch,note,time)=>{
  if(!synth)return;
  synth.noteOff(ch,note,Number.isFinite(time)?{time}:undefined);
};
window.sfGetCurrentTime=()=>synth?.currentTime??audioContext?.currentTime??0;
window.sfLoadSequence=async buffer=>{
  await initSoundFont();
  if(!midiSequencer)midiSequencer=new Sequencer(synth,{skipToFirstNoteOn:false});
  return new Promise((resolve,reject)=>{
    const id="metalofono-load-"+Date.now();let timeout;
    const cleanup=()=>{clearTimeout(timeout);midiSequencer.eventHandler.removeEvent("songChange",id);midiSequencer.eventHandler.removeEvent("midiError",id);};
    timeout=setTimeout(()=>{
      cleanup();
      const state=midiSequencer.isLoading?"El motor sigue ocupado procesando la secuencia.":"El motor no confirmó la secuencia.";
      reject(new Error(state+" Comprueba el formato MIDI generado desde MusicXML."));
    },20000);
    midiSequencer.eventHandler.addEvent("songChange",id,data=>{cleanup();resolve(data);});
    midiSequencer.eventHandler.addEvent("midiError",id,data=>{
      cleanup();const detail=data?.message||data?.error?.message||(typeof data==="string"?data:JSON.stringify(data));
      reject(new Error("SpessaSynth rechazó el MIDI: "+detail));
    });
    try{
      let bytes;
      if(buffer instanceof ArrayBuffer)bytes=new Uint8Array(buffer);
      else if(ArrayBuffer.isView(buffer))bytes=new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength);
      else throw new TypeError("La secuencia no es un ArrayBuffer ni una vista binaria.");
      if(bytes.byteLength<14)throw new Error("La secuencia MIDI está vacía o incompleta ("+bytes.byteLength+" bytes).");
      const signature=String.fromCharCode(...bytes.subarray(0,4));
      if(signature!=="MThd")throw new Error("La secuencia generada no tiene cabecera MIDI válida: "+JSON.stringify(signature)+" ("+bytes.byteLength+" bytes).");
      midiSequencer.loadNewSongList([{binary:bytes.slice().buffer,fileName:"metalofono-sequence.mid"}]);
    }catch(error){cleanup();reject(error);}
  });
};
window.sfPlaySequence=()=>{
  if(!midiSequencer)throw new Error("No hay secuencia cargada.");
  midiSequencer.playbackRate=Number(window.metalofonoTempoRate||1);midiSequencer.play();
};
window.sfPauseSequence=()=>midiSequencer?.pause();
window.sfStopSequence=()=>{
  if(midiSequencer){midiSequencer.pause();try{midiSequencer.currentTime=0;}catch(_){}}
  synth?.stopAll(true);channelPrograms.clear();manualProgramReady=false;
};
window.sfMuteChannel=(channel,muted)=>{
  if(!synth)return;
  const midiChannel=synth.midiChannels?.[Number(channel)];
  if(!midiChannel||typeof midiChannel.setSystemParameter!=="function")throw new Error("SpessaSynth no expone el canal MIDI "+(Number(channel)+1)+" para silenciarlo.");
  midiChannel.setSystemParameter("isMuted",Boolean(muted));
};
window.sfSeekSequence=time=>{if(midiSequencer)midiSequencer.currentTime=time;};
window.sfSequenceTime=()=>midiSequencer?.currentHighResolutionTime??midiSequencer?.currentTime??0;
window.sfSequenceFinished=()=>!!midiSequencer?.isFinished;
window.sfResetManualInstrument=()=>configureManualChannel();
const manualNoteOffTimers=new Map();
// Diagnóstico temporal: registra la ruta táctil sin alterar la programación de audio.
window.__metalLatency=window.__metalLatency||{samples:[],lastPointerAt:0};
window.sfGetLatencyDiagnostics=()=>({
  samples:window.__metalLatency.samples.slice(-30),
  contextState:audioContext?.state||"unavailable",
  sampleRate:audioContext?.sampleRate||null,
  baseLatency:audioContext?.baseLatency??null,
  outputLatency:audioContext?.outputLatency??null,
  currentTime:audioContext?.currentTime??null
});
window.sfPlayMetalNote=(note,channel=selectedManualChannel())=>{
  const calledAt=performance.now();
  if(!synth||!audioContext||audioContext.state==="closed")return Promise.reject(new Error("El sintetizador Glockenspiel no está preparado."));
  const play=()=>{
    const beforeNoteOn=performance.now();
    if(!synth||!audioContext||audioContext.state==="closed")throw new Error("El sintetizador Glockenspiel no está disponible.");
    if(channel!==manualChannel||!manualProgramReady)configureManualChannel(channel);
    const previousTimer=manualNoteOffTimers.get(note);
    if(previousTimer)clearTimeout(previousTimer);
    synth.noteOn(channel,note,112);
    const afterNoteOn=performance.now();
    const diag=window.__metalLatency;
    if(diag){
      diag.samples.push({
        pointerToPlayMs:diag.lastPointerAt?+(calledAt-diag.lastPointerAt).toFixed(2):null,
        playToNoteOnMs:+(beforeNoteOn-calledAt).toFixed(2),
        noteOnCallMs:+(afterNoteOn-beforeNoteOn).toFixed(2),
        contextState:audioContext.state,
        baseLatency:audioContext.baseLatency??null,
        outputLatency:audioContext.outputLatency??null,
        sampleRate:audioContext.sampleRate,
        at:new Date().toISOString()
      });
      if(diag.samples.length>60)diag.samples.shift();
    }
    const timer=window.setTimeout(()=>{
      synth?.noteOff(channel,note);
      manualNoteOffTimers.delete(note);
    },1100);
    manualNoteOffTimers.set(note,timer);
  };
  if(audioContext.state==="running"){
    try{play();return Promise.resolve();}
    catch(error){return Promise.reject(error);}
  }
  return audioContext.resume().then(play);
};
window.sfStopAll=stopAll;
window.sfSetVolume=setVolume;
window.dispatchEvent(new Event("soundfont-module-ready"));
initSoundFont().catch(error=>console.error("No se pudo preparar SpessaSynth:",error));
