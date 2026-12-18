import unittest
import struct
from audio_profiles import context_for, trim_edges
from resident import multipart, wav_from_pcm

SILENCE = b"\x00\x00"*16000
TONE = struct.pack("<h", 2000)*16000

class Profiles(unittest.TestCase):
    def test_context_profiles(self):
        for s in (0.1, 3.8, 8.3, 12):
            self.assertEqual(context_for(s,"precision"),0)
            self.assertGreater(context_for(s,"balanced"),context_for(s,"fast"))
            self.assertGreaterEqual(context_for(s,"fast"),384)
        for p in ("fast","precision","balanced"):
            self.assertEqual(context_for(12.01,p),0)
        with self.assertRaises(ValueError):
            context_for(1,"unknown")
    def test_explicit_context_zero(self):
        body,_=multipart(wav_from_pcm(TONE),"en",0)
        self.assertIn(b'name="audio_ctx"\r\n\r\n0\r\n',body)
    def test_neural_vad_explicit_per_turn(self):
        for flag,expected in [(True,b"true"),(False,b"false")]:
            body,_=multipart(wav_from_pcm(TONE),"en",0,flag)
            self.assertIn(b'name="vad"\r\n\r\n'+expected+b'\r\n',body)
    def test_trim_only_edges_with_padding(self):
        middle=TONE+SILENCE+TONE
        original=SILENCE+middle+SILENCE
        trimmed=trim_edges(original)
        self.assertEqual(trimmed,SILENCE[-12800:]+middle+SILENCE[:12800])
        self.assertEqual(original,SILENCE+middle+SILENCE)
    def test_quiet_and_digital_silence_unchanged(self):
        quiet=struct.pack("<h", 100)*16000*2
        for pcm in (quiet,SILENCE*2,TONE):
            self.assertEqual(trim_edges(pcm),pcm)
    def test_short_impulse_not_speech(self):
        impulse=SILENCE+TONE[:640]+SILENCE
        self.assertEqual(trim_edges(impulse),impulse)
    def test_very_short_and_odd_unchanged(self):
        for pcm in (b"",b"1",TONE[:3200]):
            self.assertEqual(trim_edges(pcm),pcm)

if __name__=="__main__":unittest.main()
