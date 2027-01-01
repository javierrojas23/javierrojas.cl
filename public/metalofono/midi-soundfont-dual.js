import { WorkletSynthesizer, Sequencer } from "spessasynth_lib";

// Experimento: separar también los AudioContext. El motor de archivos y el
// motor manual tienen Worklet, grafo de audio, reloj y salida Gain propios.
let fileContext=null, manualContext=null;
let fileSynth=null, manualSynth=null, midiSequencer=null;
let fileOutput=null, manualOutput=null, initPromise=null;
const SOUNDFONT_URL="https://recursos.javierrojas.cl/metalofono/MuseScore_General.sf3";
const filePrograms=new Map();
const MANUAL_CHANNEL=0, MANUAL_PROGRAM=9;
let manualProgramReady=false;

function reportProgress(percent,message){
  window.dispatchEvent(new CustomEvent("soundfont-progress",{detail:{percent,message}}));
}
async function readSoundFont(response){
  const total=Number(response.headers.get("content-length"))||0;
  if(!response.body?.getReader){
    reportProgress(total?8:null,"Descargando MuseScore General SF3...");
    const buffer=await response.arrayBuffer();
    reportProgress(76,"Descarga completa. Preparando motores de audio...");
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
  reportProgress(76,"Descarga completa. Preparando motores de audio...");
  return bytes.buffer;
}
function connectOutput(synth,audioContext,volume){
  const gain=audioContext.createGain();gain.gain.value=volume;
  synth.connect(gain);gain.connect(audioContext.destination);return gain;
}
async function closeContexts(){
  const contexts=[fileContext,manualContext].filter(Boolean);
  fileContext=null;manualContext=null;
  await Promise.all(contexts.map(async ctx=>{
    if(ctx.state!=="closed"){try{await ctx.close();}catch(_){}}
  }));
}

export async function initSoundFont(){
  if(fileSynth&&manualSynth)return {fileSynth,manualSynth};
  if(initPromise)return initPromise;
  initPromise=(async()=>{
    reportProgress(1,"Iniciando dos sistemas de audio aislados...");
    await closeContexts();
    fileSynth=null;manualSynth=null;midiSequencer=null;
    fileOutput=null;manualOutput=null;filePrograms.clear();manualProgramReady=false;
    const AudioContextClass=window.AudioContext||window.webkitAudioContext;
    if(!AudioContextClass)throw new Error("Este navegador no admite Web Audio.");
    fileContext=new AudioContextClass({latencyHint:"interactive"});
    manualContext=new AudioContextClass({latencyHint:"interactive"});
    // Safari puede mantenerlos suspendidos hasta el gesto explícito del usuario.
    const initialResume=Promise.all([
      fileContext.resume().catch(()=>{}),
      manualContext.resume().catch(()=>{})
    ]);
    reportProgress(3,"Preparando motores de audio independientes...");
    const workletPath="./vendor/spessasynth_lib/dist/spessasynth_processor.min.js";
    await Promise.all([
      fileContext.audioWorklet.addModule(workletPath),
      manualContext.audioWorklet.addModule(workletPath)
    ]);
    fileSynth=new WorkletSynthesizer(fileContext);
    manualSynth=new WorkletSynthesizer(manualContext);
    midiSequencer=new Sequencer(fileSynth,{skipToFirstNoteOn:false});
    reportProgress(6,"Esperando que ambos motores estén listos...");
    let readyTimer;
    try{
      await Promise.race([
        Promise.all([fileSynth.isReady,manualSynth.isReady]),
        new Promise((_,reject)=>{readyTimer=setTimeout(()=>reject(new Error("Los dos sintetizadores no respondieron a tiempo.")),30000);})
      ]);
    }finally{clearTimeout(readyTimer);}
    reportProgress(8,"Descargando MuseScore General SF3...");
    const response=await fetch(SOUNDFONT_URL,{mode:"cors",credentials:"omit",cache:"force-cache"});
    if(!response.ok)throw new Error("No se pudo cargar MuseScore General SF3 desde R2 (HTTP "+response.status+").");
    if(response.type==="opaque")throw new Error("R2 no permite leer el SoundFont por CORS.");
    const soundFont=await readSoundFont(response);
    reportProgress(78,"Cargando el banco para la reproducción de archivos...");
    await fileSynth.soundBankManager.addSoundBank(soundFont.slice(0),"musescore-files");
    reportProgress(89,"Cargando el banco exclusivo del instrumento manual...");
    await manualSynth.soundBankManager.addSoundBank(soundFont.slice(0),"musescore-manual");
    reportProgress(96,"Configurando Glockenspiel manual...");
    manualSynth.programChange(MANUAL_CHANNEL,MANUAL_PROGRAM);
    manualProgramReady=true;
    const volume=Number(document.getElementById("volume")?.value||72)/100;
    fileOutput=connectOutput(fileSynth,fileContext,volume);
    manualOutput=connectOutput(manualSynth,manualContext,volume);
    await new Promise(resolve=>setTimeout(resolve,0));
    if(!fileSynth||!manualSynth||fileContext?.state==="closed"||manualContext?.state==="closed"){
      throw new Error("Uno de los sistemas de audio se cerró durante la preparación.");
    }
    initialResume.catch(()=>{});
    reportProgress(100,"¡Los dos sistemas de audio están listos!");
    window.dispatchEvent(new CustomEvent("soundfont-ready"));
    return {fileSynth,manualSynth};
  })().catch(async error=>{
    initPromise=null;fileSynth=null;manualSynth=null;midiSequencer=null;
    fileOutput=null;manualOutput=null;manualProgramReady=false;
    await closeContexts();
    window.dispatchEvent(new CustomEvent("soundfont-error",{detail:{message:error?.message||String(error)}}));
    throw error;
  });
  return initPromise;
}

export async function noteOn(channel,note,velocity,program=0,scheduledTime,forceProgramChange=false){
  await initSoundFont();
  if(fileContext.state==="suspended")await fileContext.resume();
  const opts=Number.isFinite(scheduledTime)?{time:scheduledTime}:undefined;
  if(channel!==9){
    const previous=filePrograms.get(channel);
    if(forceProgramChange||previous!==program){fileSynth.programChange(channel,program,opts);filePrograms.set(channel,program);}
  }
  fileSynth.noteOn(channel,note,Math.max(1,Math.min(127,velocity)),opts);
}
export async function noteOff(channel,note,scheduledTime){
  if(!fileSynth)return;
  fileSynth.noteOff(channel,note,Number.isFinite(scheduledTime)?{time:scheduledTime}:undefined);
}
// Prueba diagnóstica: cerrar únicamente el motor de archivos y conservar intacto
// el sintetizador manual. Es una operación de una sola vía; recargar la PWA
// restaura ambos motores y permite volver a reproducir archivos.
window.sfReleaseFileEngineForTest=async()=>{
  if(midiSequencer){try{midiSequencer.pause();}catch(_){}}
  fileSynth?.stopAll(true);
  const context=fileContext;
  midiSequencer=null;fileSynth=null;fileContext=null;fileOutput=null;
  filePrograms.clear();
  if(context&&context.state!=="closed"){
    try{await context.close();}catch(error){console.warn("No se pudo cerrar el contexto de archivos:",error);}
  }
  return {manualContextState:manualContext?.state||"unavailable",fileEngineClosed:!fileContext};
};
export async function stopAll(){fileSynth?.stopAll(true);manualSynth?.stopAll(true);}
export async function setVolume(value){
  const v=Math.max(0,Math.min(1,value));
  if(fileOutput&&fileContext)fileOutput.gain.setTargetAtTime(v,fileContext.currentTime,.02);
  if(manualOutput&&manualContext)manualOutput.gain.setTargetAtTime(v,manualContext.currentTime,.02);
}

window.midiSoundfontInit=initSoundFont;
window.midiSoundfontResume=async()=>{
  if(!fileSynth||!manualSynth||!fileContext||!manualContext||
     fileContext.state==="closed"||manualContext.state==="closed")await initSoundFont();
  await Promise.all([
    fileContext.state!=="running"?fileContext.resume():Promise.resolve(),
    manualContext.state!=="running"?manualContext.resume():Promise.resolve()
  ]);
  if(fileContext.state!=="running"||manualContext.state!=="running"){
    throw new Error("Safari no pudo activar ambos sistemas de audio. Toca nuevamente Reproducir.");
  }
  if(!manualProgramReady&&manualSynth){manualSynth.programChange(MANUAL_CHANNEL,MANUAL_PROGRAM);manualProgramReady=true;}
};
window.sfNoteOn=(ch,note,vel,program,time)=>noteOn(ch,note,vel,program,time).catch(error=>{
  console.error("SoundFont Note On:",error);
  const status=document.getElementById("status");if(status)status.textContent="Error de audio: "+error.message;
  throw error;
});
window.sfNoteOff=(ch,note,time)=>noteOff(ch,note,time);
window.sfScheduleNoteOn=(ch,note,vel,program=0,time)=>{
  if(!fileSynth||!fileContext||fileContext.state!=="running")throw new Error("El sintetizador de archivos no está activo.");
  const opts=Number.isFinite(time)?{time}:undefined;
  if(ch!==9&&filePrograms.get(ch)!==program){fileSynth.programChange(ch,program,opts);filePrograms.set(ch,program);}
  fileSynth.noteOn(ch,note,Math.max(1,Math.min(127,vel)),opts);
};
window.sfScheduleNoteOff=(ch,note,time)=>{
  if(!fileSynth)return;
  fileSynth.noteOff(ch,note,Number.isFinite(time)?{time}:undefined);
};
window.sfGetCurrentTime=()=>fileSynth?.currentTime??fileContext?.currentTime??0;

window.sfLoadSequence=async buffer=>{
  await initSoundFont();
  if(!midiSequencer)midiSequencer=new Sequencer(fileSynth,{skipToFirstNoteOn:false});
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
  fileSynth?.stopAll(true);filePrograms.clear();
};
window.sfMuteChannel=(channel,muted)=>{
  if(!fileSynth)return;
  const midiChannel=fileSynth.midiChannels?.[Number(channel)];
  if(!midiChannel||typeof midiChannel.setSystemParameter!=="function")throw new Error("SpessaSynth no expone el canal MIDI "+(Number(channel)+1)+" para silenciarlo.");
  midiChannel.setSystemParameter("isMuted",Boolean(muted));
};
window.sfSeekSequence=time=>{if(midiSequencer)midiSequencer.currentTime=time;};
window.sfSequenceTime=()=>midiSequencer?.currentHighResolutionTime??midiSequencer?.currentTime??0;
window.sfSequenceFinished=()=>!!midiSequencer?.isFinished;

window.sfResetManualInstrument=()=>!!(manualSynth&&manualProgramReady);
const manualNoteOffTimers=new Map();
window.sfPlayMetalNote=note=>{
  if(!manualSynth||!manualProgramReady||!manualContext||manualContext.state==="closed"){
    return Promise.reject(new Error("El sintetizador manual Glockenspiel no está preparado."));
  }
  const play=()=>{
    if(!manualSynth||!manualProgramReady||!manualContext||manualContext.state==="closed"){
      throw new Error("El sintetizador manual Glockenspiel no está disponible.");
    }
    const previousTimer=manualNoteOffTimers.get(note);
    if(previousTimer)clearTimeout(previousTimer);
    manualSynth.noteOn(MANUAL_CHANNEL,note,112);
    const timer=window.setTimeout(()=>{
      manualSynth?.noteOff(MANUAL_CHANNEL,note);
      manualNoteOffTimers.delete(note);
    },1100);
    manualNoteOffTimers.set(note,timer);
  };
  if(manualContext.state==="running"){
    try{play();return Promise.resolve();}
    catch(error){return Promise.reject(error);}
  }
  return manualContext.resume().then(play);
};
window.sfStopAll=stopAll;
window.sfSetVolume=setVolume;

window.dispatchEvent(new Event("soundfont-module-ready"));
initSoundFont().catch(error=>console.error("No se pudieron preparar los dos sistemas de audio:",error));
