Metalófono PWA — versión experimental 13

Cambios principales
- Motor de sonido General MIDI basado en SpessaSynth 4.4.13 / spessasynth_core 4.4.16.
- SoundFont MuseScore General SF3 incluido localmente.
- Dependencias locales fflate 0.8.3 y stb-vorbis 0.0.8 para soporte SF3.
- AudioWorklet local, sin CDN.
- El toque directo de las láminas utiliza también el programa Glockenspiel del SF3.
- Reproducción de los canales MIDI con sus programas GM; canal MIDI 10 (índice 9) queda reservado a percusión.
- El canal seleccionado para metalófono utiliza el programa Glockenspiel (programa GM 10, índice 9).
- Iluminación MIDI con ataque intenso y atenuación progresiva; repetición de la misma nota reinicia el destello.
- Un Note On repetido para el mismo canal/nota cierra la activación anterior, aunque el MIDI omita Note Off.

Instalación de prueba
1. Descomprimir el ZIP.
2. Entrar a la carpeta metalofono-pwa.
3. Ejecutar: python3 -m http.server 8000 --bind 127.0.0.1
4. Abrir http://localhost:8000 en Chrome o Safari.
5. Cargar un archivo MIDI y pulsar Reproducir. La primera carga del banco SF3 puede tardar.

Tamaño y almacenamiento
- El SoundFont SF3 incluido pesa aproximadamente 39,9 MB.
- El Service Worker v13 precarga el banco, la biblioteca, el procesador y sus dependencias para uso posterior sin conexión.
- La instalación inicial requiere espacio de almacenamiento suficiente y conexión local para cargar los recursos.

Estado de validación
- Validación estática de JavaScript, estructura de paquetes y ZIP.
- No se ha realizado una prueba de audio real en Chrome/Safari ni una prueba física de rendimiento en iPhone/iPad.
- Esta versión es experimental y no sustituye la v12.
