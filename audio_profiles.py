"""Per-turn Whisper context profiles and optional conservative edge-silence trimming."""
from array import array
import math
import sys

PROFILES = ("precision", "balanced", "fast")
RATE = 16000
FRAME = 320  # 20 ms
PAD = 6400   # retain 400 ms on each edge


def context_for(seconds, profile):
    if profile not in PROFILES:
        raise ValueError("Invalid profile")
    if profile == "precision" or not 0 < seconds <= 12:
        return 0
    if profile == "balanced":
        return min(1500, max(768, math.ceil((seconds + 5.12) * 50 / 64) * 64))
    return min(1500, max(384, math.ceil((seconds + 2.56) * 50 / 64) * 64))


def adaptive_context(seconds):
    return context_for(seconds, "fast")


def trim_edges(pcm):
    """Optional energy heuristic, NOT neural VAD. Keep internal pauses and quiet/ambiguous audio.

    Return unchanged PCM unless a sustained signal exists and at least 200 ms can be removed.
    Operates on a copy of the decoded 16-kHz mono PCM, never the original recording.
    """
    if len(pcm) % 2 or len(pcm) < RATE * 2:
        return pcm
    samples = array("h")
    samples.frombytes(pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    rms = []
    for i in range(0, len(samples), FRAME):
        frame = samples[i:i+FRAME]
        rms.append(math.sqrt(sum(v*v for v in frame) / len(frame)))
    peak = max(rms, default=0)
    if peak < 400:
        return pcm
    threshold = max(80, min(160, peak * 0.025))
    active = [v >= threshold for v in rms]
    if not any(all(active[i:i+3]) for i in range(len(active)-2)):
        return pcm
    first = active.index(True)
    last = len(active) - 1 - active[::-1].index(True)
    start = max(0, first * FRAME - PAD)
    end = min(len(samples), (last+1) * FRAME + PAD)
    if len(samples) - (end-start) < RATE * 0.2 or end-start < RATE * 0.4:
        return pcm
    return pcm[start*2:end*2]
