import { WorkletSynthesizer } from "spessasynth_lib";

let context = null;
let synth = null;
let output = null;
let initPromise = null;
const SOUNDFONT_URL = "https://recursos.javierrojas.cl/metalofono/MuseScore_General.sf3";
const channelPrograms = new Map();

export async function initSoundFont() {
  if (synth) return synth;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Este navegador no admite Web Audio.");
    context = new AudioContextClass();
    await context.audioWorklet.addModule("./vendor/spessasynth_lib/dist/spessasynth_processor.min.js");
    synth = new WorkletSynthesizer(context);
    const response = await fetch(SOUNDFONT_URL, { mode: "cors", credentials: "omit", cache: "force-cache" });
    if (!response.ok) throw new Error("No se pudo cargar MuseScore General SF3 desde R2 (HTTP " + response.status + "). Verifica que el archivo esté publicado y que R2 permita CORS para javierrojas.cl.");
    if (response.type === "opaque") throw new Error("R2 no permite leer el SoundFont por CORS. Configura Access-Control-Allow-Origin para https://javierrojas.cl.");
    const soundFont = await response.arrayBuffer();
    await synth.soundBankManager.addSoundBank(soundFont, "musescore-general");
    await synth.isReady;
    output = context.createGain();
    output.gain.value = Number(document.getElementById("volume")?.value || 72) / 100;
    synth.connect(output);
    output.connect(context.destination);
    // Fijar el canal de las láminas en el programa GM 10: Glockenspiel
    // (índice cero-basado 9) antes de permitir la primera nota.
    synth.programChange(0, 9);
    channelPrograms.set(0, 9);
    window.dispatchEvent(new CustomEvent("soundfont-ready"));
    return synth;
  })().catch(error => {
    initPromise = null;
    synth = null;
    throw error;
  });
  return initPromise;
}

export async function noteOn(channel, note, velocity, program = 0) {
  const engine = await initSoundFont();
  if (context.state === "suspended") await context.resume();
  if (channel !== 9) {
    const previous = channelPrograms.get(channel);
    if (previous !== program) {
      engine.programChange(channel, program);
      channelPrograms.set(channel, program);
    }
  }
  engine.noteOn(channel, note, Math.max(1, Math.min(127, velocity)));
}

export async function noteOff(channel, note) {
  if (!synth) return;
  synth.noteOff(channel, note);
}

export async function stopAll() {
  if (synth) synth.stopAll(true);
}

export async function setVolume(value) {
  if (output) output.gain.setTargetAtTime(Math.max(0, Math.min(1, value)), context.currentTime, 0.02);
}

window.midiSoundfontInit = initSoundFont;
window.sfNoteOn = (channel, note, velocity, program) => noteOn(channel, note, velocity, program).catch(error => {
    console.error("SoundFont Note On:", error);
    document.getElementById("status").textContent = "Error de audio: " + error.message;
    throw error;
  });
window.sfNoteOff = (channel, note, generation) => noteOff(channel, note, generation);
window.sfPlayMetalNote = async (note) => {
  await noteOn(0, note, 112, 9);
  window.setTimeout(() => noteOff(0, note), 1100);
};
window.sfStopAll = stopAll;
window.sfSetVolume = setVolume;

// Avisar al instrumento principal cuando el módulo ya puede recibir notas.
// El banco se precarga al abrir la aplicación, pero el AudioContext permanece
// suspendido hasta la primera interacción del usuario cuando el navegador lo exige.
window.dispatchEvent(new Event("soundfont-module-ready"));
initSoundFont().catch(error => {
  console.error("No se pudo precargar MuseScore General SF3:", error);
  const status = document.getElementById("status");
  if (status) status.textContent = "No se pudo preparar Glockenspiel: " + error.message;
});
