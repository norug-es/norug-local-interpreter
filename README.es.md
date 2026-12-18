<p align="center">
  <img src="assets/banner.gif" alt="NORUG Local Interpreter — señal animada de voz a traducción" width="100%">
</p>

<p align="center">
  <a href="README.md"><strong>English</strong></a> · <a href="README.es.md"><strong>Español</strong></a>
</p>

<p align="center">
  <img src="assets/badge-alpha.png" alt="Alpha.7">
  <a href="LICENSE"><img src="assets/badge-license.png" alt="Licencia MIT"></a>
  <img src="assets/badge-platform.png" alt="Android ARM64 / Termux">
  <img src="assets/badge-inference.png" alt="Inferencia local">
</p>

# NORUG Local Interpreter

**Habla con naturalidad. Conserva tus conversaciones en tu dispositivo.**

Intérprete de voz experimental local para Android ARM64 / Termux. NORUG combina una interfaz web ligera, FFmpeg, whisper.cpp, un modelo de traducción local en llama.cpp y síntesis de voz sin conexión opcional. No necesita claves de servicios en la nube ni suscripción para inferir. Los motores y modelos se instalan por separado; la preparación inicial puede requerir Internet.

> **Alpha, no un traductor de producción.** Procesa turnos de voz una vez cerrados; no traduce palabra por palabra simultáneamente ni llamadas en dúplex completo. Verifica nombres, importes, fechas y negaciones.

[Capacidades](#capacidades) · [Arquitectura](#arquitectura) · [Instalación](#instalación) · [Validación](#validación) · [Roadmap](#roadmap)

## Capacidades

| Capacidad | Función |
|---|---|
| Conversación continua | Captura en primer plano, detecta pausas y traduce turnos completos con cola acotada. |
| Interpretación manual | Graba, escucha el original, transcribe, corrige, traduce y escucha la salida; admite archivos de audio. |
| Tres perfiles | Rápido, Equilibrado y Precisión; intercambian contexto del encoder por latencia. |
| Pausas | 0,7; 1,5 (predeterminada); 2,2 segundos. Hasta 600 ms de contexto previo. |
| Reconocimiento protegido | Solicita puntuaciones de Whisper; retiene texto dudoso o sin métricas para revisión. |
| VAD opcional | Silero local sobre turnos cerrados; la segmentación web sigue siendo heurística de energía. |
| Voz local | eSpeak; TTS Android opcional, cuya disponibilidad offline debe verificarse. |
| Diagnóstico | Tiempos por etapa y conservación voluntaria de los últimos cinco WAV en la pestaña. |
| Idiomas | Inglés, español, francés, portugués, italiano y alemán. Se ha ejercitado inglés↔español; los demás pares no están certificados. |

## Arquitectura

```mermaid
flowchart LR
    A["Micrófono / archivo"] --> B["Segmentador web"]
    B --> C["API Python · loopback"]
    C --> D["FFmpeg · PCM 16 kHz"]
    D --> E["whisper.cpp · STT"]
    E --> F{"Control de revisión"}
    F -->|Dudoso| G["Editar texto original"]
    G --> H["Traducir explícitamente"]
    F -->|Aceptado| H
    H --> I["llama.cpp · traducción"]
    I --> J["Texto / eSpeak opcional"]
```

Con los motores locales documentados, la inferencia permanece en el dispositivo. Python usa biblioteca estándar; Whisper residente utiliza un socket Unix privado. La API y el LLM se vinculan a loopback. El servidor serializa solicitudes; el navegador mantiene hasta tres pendientes y una activa. No se persisten automáticamente las grabaciones/transcripciones. Los diagnósticos de audio son opcionales y permanecen en la pestaña hasta descartarlos o descargarlos explícitamente.

## Instalación

### 1 · Requisitos

- Android ARM64 con [Termux](https://termux.dev/).
- Python 3.10+, FFmpeg, Git, CMake, Clang, Make y curl.
- whisper.cpp compilado, un modelo GGML multilingüe, servidor llama.cpp local y un modelo GGUF instruct compatible.
- eSpeak/eSpeak NG opcional; usa `NORUG_TTS=off` si no quieres voz.

```bash
pkg install python ffmpeg git clang cmake make curl
# Opcional: pkg install espeak
```

Reutiliza motores/modelos existentes. Para una instalación nueva consulta [whisper.cpp](https://github.com/ggml-org/whisper.cpp) y la [guía Android de llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/docs/android.md). Ejemplo de compilación de Whisper **solo si no está instalado**:

```bash
mkdir -p "$HOME/norug-labs/engines"
cd "$HOME/norug-labs/engines"
git clone https://github.com/ggml-org/whisper.cpp.git
cd whisper.cpp
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --target whisper-cli whisper-server -j 2
bash models/download-ggml-model.sh small
```

Registra revisión, procedencia, checksum y licencia de motores y modelos. No uses modelos `.en` si necesitas español. El servidor Whisper debe admitir socket Unix y las opciones de inferencia utilizadas; si no, usa el modo CLI.

### 2 · Servidor LLM local

Reutiliza tu servidor autenticado si funciona. Para uno nuevo, ajusta las rutas, verifica el modelo y elige un puerto libre. **No** uses `0.0.0.0`.

```bash
LLAMA_BIN="$HOME/llama.cpp/build/bin/llama-server"
LLAMA_MODEL="$HOME/models/model.gguf"   # sustituir por tu GGUF instruct real
KEY_FILE="$HOME/.config/norug-local-interpreter/llama-key"

umask 077
mkdir -p "$(dirname "$KEY_FILE")"
if [ ! -s "$KEY_FILE" ]; then
  python -c 'import secrets; print(secrets.token_urlsafe(32))' > "$KEY_FILE"
fi
"$LLAMA_BIN" -m "$LLAMA_MODEL" --host 127.0.0.1 --port 8082 \
  --api-key-file "$KEY_FILE" --ctx-size 2048 -t 4
```

Deja esta terminal activa. Consulta la [documentación del servidor llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/tools/server). No publiques la clave.

### 3 · Lanzar NORUG

Después de descargar este repositorio, desde su raíz:

```bash
bash scripts/preflight.sh
export NORUG_WHISPER_ROOT="$HOME/norug-labs/engines/whisper.cpp"
export NORUG_WHISPER_MODEL="$NORUG_WHISPER_ROOT/models/ggml-small.bin"
export NORUG_LLAMA_KEY_FILE="$HOME/.config/norug-local-interpreter/llama-key"
NORUG_THREADS=4 bash scripts/start-termux.sh --llama-port 8082 --profile fast
```

Abre **http://127.0.0.1:8765**, introduce el token de sesión que aparece en Termux, selecciona los idiomas y comienza. Mantén la pestaña visible y concede permiso al micrófono. Ctrl+C detiene la aplicación Python y su hijo Whisper, no el servidor LLM.

El lanzador acepta rutas configurables y puede reutilizar la clave de la instalación antigua, siempre fuera de este repositorio. Alternativa CLI:

```bash
NORUG_TTS=off bash scripts/start-termux.sh --cli --llama-port 8082
```

### 4 · VAD local opcional

Descarga explícita de Silero GGML, con verificación SHA-256:

```bash
bash scripts/fetch-vad.sh
bash scripts/start-termux.sh --llama-port 8082 --profile fast \
  --vad-model "$HOME/norug-labs/models/ggml-silero-v5.1.2.bin"
```

Actívalo en la interfaz para una prueba aislada. No es VAD neuronal de streaming.

## Configuración y uso

| Variable de entorno | Función |
|---|---|
| `NORUG_WHISPER_ROOT` | Checkout existente de whisper.cpp |
| `NORUG_WHISPER_MODEL` | Modelo GGML |
| `NORUG_WHISPER_BIN` / `NORUG_WHISPER_SERVER` | Binarios configurables |
| `NORUG_LLAMA_KEY_FILE` | Archivo privado de clave del servidor LLM |
| `NORUG_LLAMA_PORT` | Puerto local LLM (8082 en el lanzador) |
| `NORUG_THREADS` | Hilos de Whisper (4 por defecto) |
| `NORUG_TTS` | `espeak` (predeterminado), `off` o `android` |

Primera prueba: Rápido, sensibilidad Normal, pausa Natural 1,5 s, Protegido, lectura automática desactivada. Guarda silencio durante el primer segundo. Escucha el original y verifica texto antes de habilitar lectura. Las puntuaciones de Whisper son señales experimentales, no confianza calibrada. El habla corta o suave puede perderse. El límite de 10 s puede cortar frases largas.

La interfaz actual está en español; este README permite seleccionar inglés o español. Consulta [API](docs/API.es.md), [seguridad](SECURITY.md) y [limitaciones](docs/VALIDATION.md).

## Validación

```bash
python -m unittest discover -s tests -v
node --test tests/*.test.js
```

Python usa FFmpeg y motores simulados, JavaScript simula captura, segmentación, cola y lectura. Un replay controlado agrupó una frase de tres fragmentos en uno después del ajuste de pausa. Pendiente completar pruebas reales Android; ver [estado de validación](docs/VALIDATION.md). **No hay certificación de producción ni latencia garantizada.**

## Roadmap

- [x] Traducción local de texto/audio, revisión manual y TTS opcional.
- [x] Whisper residente, perfiles y capturas continuas en primer plano.
- [x] Control experimental y conservación voluntaria de audios.
- [ ] Validar voz natural, pausas, silencio, cantidades y negaciones en distintos equipos.
- [ ] Aislar errores restantes con el mismo audio entre perfiles.
- [ ] Medir latencia, batería y temperatura; mejorar segmentación y control de calidad.
- [ ] Interfaz bilingüe y evaluación de más pares lingüísticos.
- [ ] Evaluar VAD en streaming y voz offline más natural.

Continuidad: [ROADMAP](docs/ROADMAP.md).

## Créditos y licencia

La orquestación NORUG y su interfaz local son una implementación independiente. Licencia MIT; ver [LICENSE](LICENSE). Integra [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [llama.cpp](https://github.com/ggml-org/llama.cpp), [FFmpeg](https://ffmpeg.org/), [eSpeak NG](https://github.com/espeak-ng/espeak-ng) y [Silero VAD](https://github.com/snakers4/silero-vad) opcional. No redistribuye los binarios, pesos ni voces. Sus licencias son independientes; verifica condiciones antes de redistribuirlos o hacer uso comercial.

<p align="center"><a href="README.md">Read in English</a> · NORUG — Local AI Lab</p>
