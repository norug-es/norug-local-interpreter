"""Experimental review gate, never a calibrated confidence or hallucination detector."""
import math

def finite(value):
    return type(value) in (float, int) and math.isfinite(value)

def assess(metadata):
    reasons = []
    segments = metadata.get("segments") if isinstance(metadata, dict) else None
    logs, silence = [], []
    if not isinstance(segments, list) or not segments:
        reasons.append("Whisper no proporcionó métricas por segmento.")
    else:
        for seg in segments:
            if not isinstance(seg, dict):
                reasons.append("Métricas incompletas.")
                break
            lp, ns = seg.get("avg_logprob"), seg.get("no_speech_prob")
            if not finite(lp) or lp > 0 or not finite(ns) or not 0 <= ns <= 1:
                reasons.append("Métricas incompletas o incompatibles.")
                break
            logs.append(lp)
            silence.append(ns)
        if logs and min(logs) < -0.75:
            reasons.append("Puntuación baja de reconocimiento.")
        if silence and max(silence) >= 0.55:
            reasons.append("Whisper detecta indicios de ausencia de voz.")
    return {"review_required": bool(reasons), "reasons": reasons,
            "min_avg_logprob": min(logs) if logs else None,
            "max_no_speech_prob": max(silence) if silence else None}
