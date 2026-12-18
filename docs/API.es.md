# API local · v0.1.0-alpha.7

Base: http://127.0.0.1:8765 — usa Bearer de sesión. JSON UTF-8. Solo localhost; no usar como endpoint remoto.

| Ruta | Método | Entrada | Salida |
|---|---|---|---|
| /api/status | GET | Bearer | Configuración local (no implica que el LLM esté disponible) |
| /api/translate | POST | JSON: source, target, text | original, translation, source, target, timings_ms |
| /api/audio?source=es&target=en&profile=fast&trim=0 | POST | cuerpo binario (audio/*, video/webm, video/mp4 o application/octet-stream) | igual que translate |
| /api/speak | POST | JSON: text, language | audio/wav eSpeak o JSON Android |
| / | GET | sin token | Interfaz; las acciones sí necesitan token |

source/target/language: es, en, fr, pt, it, de. source y target han de ser distintos. Texto: 1–4000 caracteres. JSON: 32 KiB. Audio: 24 MiB, máximo 120 s; el navegador limita grabaciones a 12 s. Sin multipart en la API propia; envía bytes directamente. FFmpeg admite contenedores comunes mediante stdin, aunque archivos MP4 que necesiten seeking pueden requerir convertir previamente a WAV. Transcripción y traducción devuelven tiempos medidos en los motores, excluyendo grabación, reproducción y transporte.

Errores JSON: {"error":"CODE","message":"Mensaje legible"}. 400 datos inválidos; 401 token; 403 host/origen; 404 ruta; 411 longitud; 413 tamaño/duración; 415 MIME; 422 falta de voz/truncado; 429 ocupado; 502 fallo de motor/respuesta; 503 motor no disponible; 504 timeout subprocess. No se devuelven trazas ni datos privados del motor.

La API no permite elegir rutas, comandos, URL del LLM, permisos, modelos arbitrarios ni herramientas mediante petición. El operador selecciona motores al arrancar. La respuesta del modelo es texto no confiable y nunca se ejecuta. Autenticación y redirecciones están controladas en el cliente LLM; no hay proxy de red.

## Perfiles y métricas alpha.5

POST /api/audio y POST /api/transcribe admiten parámetros opcionales `profile=precision|balanced|fast`, `trim=0|1` y `neural_vad=0|1`. Sin parámetros se usa el perfil predeterminado de arranque y no se recorta. Valores inválidos, vacíos o duplicados se rechazan con 400. La configuración es por solicitud; no hay una ruta de mutación global ni selección remota de modelos.

`/api/status` devuelve `profiles`, `default_profile`, `edge_trim_available` además de los datos existentes. `profile` en una respuesta describe el modo solicitado. `stt_backend` distingue CLI/resident y sus modos; `audio_ctx=0` indica contexto completo enviado, incluso en los modos rápidos con audio original superior a 12 s. El reconocimiento puede diferir en precisión y latencia; no hay certificación de motores por perfil.

`timings_ms`: `stt`, `translation`, `total`, `decode` (FFmpeg), `preprocess` (preparación/recorte), `recognition` (incluye preparación WAV y transporte, no solo el cómputo neuronal), `duration_ms` (original), `effective_duration_ms`, `trimmed_ms`, `trim_requested` (booleano) y `audio_ctx` (entero, no tiempo). El recorte es una heurística local de energía, exclusivamente en los extremos y desactivada por defecto. Puede conservar todo el audio; no sustituye un VAD neuronal.

POST /api/transcribe?source=en&profile=precision&trim=0: autenticación Bearer, mismo formato y límites de cuerpo binario que /api/audio. No requiere target ni consulta Qwen. Devuelve source, original, profile, stt_backend y timings_ms; translation es 0 dentro de timings_ms y no existe campo de texto de traducción. No guarda la grabación. La interfaz mantiene un Blob del audio original en memoria para escucharlo, descargarlo explícitamente o descartarlo.

## Conversación continua y VAD neuronal

La interfaz usa AudioWorklet y envía WAV mono por cada segmento al mismo endpoint autenticado `/api/audio`. No hay WebSocket ni endpoint remoto de captura: la cola está en memoria de la pestaña, un máximo de tres pendientes y uno activo; cada petición tiene los mismos límites de audio/JSON y gate de alpha.4. `/continuous.js` y `/pcm-worklet.js` son recursos estáticos locales. Cerrar/ocultar cancela captura; una petición recibida por el servidor puede finalizar incluso si el cliente aborta.

`/api/status` agrega `continuous_capture` y `neural_vad_available`. `neural_vad=1` se rechaza con 503 si no hay modelo local configurado; valores inválidos o duplicados se rechazan 400. El operador selecciona la ruta al arrancar, nunca por HTTP. `timings_ms.neural_vad_requested` indica la solicitud, no mide actividad vocal ni certifica su ejecución. El backend residente transmite `vad=true/false` y `audio_ctx` explícitos por turno; el VAD neuronal se aplica después del cierre de segmento, no a flujo en vivo.

## Control experimental de reconocimiento (alpha.6)

Los endpoints de audio admiten `quality=0|1`, predeterminado 0; valor inválido, vacío o duplicado devuelve 400. En 1, el residente solicita `verbose_json`; se devuelven `quality` (review_required, reasons, min_avg_logprob, max_no_speech_prob) y `review_required`. Si no hay métricas válidas (incluido CLI), o si avg_logprob de un segmento es inferior a -0.75 o no_speech_prob es >= 0.55, se marca revisión. /api/audio retorna HTTP 200 con original, translation=null y timings_ms.translation=0, **sin llamada al LLM**. /api/transcribe jamás llama al LLM. Una respuesta incompatible de Whisper puede dar 502; usar Revisión manual o revisar binario, no ignorar el fallo. Las puntuaciones no certifican la fiabilidad lingüística. Sin quality se conserva el contrato alpha.5.

## Alpha.7

La pausa seleccionable es local al navegador, sin nuevos endpoints. Los contratos de calidad de alpha.6 siguen igual. Los enteros ASCII aislados con puntuación terminal opcional se devuelven literalmente, sin LLM; no es una verificación de números dentro de frases ni una corrección de Whisper.
