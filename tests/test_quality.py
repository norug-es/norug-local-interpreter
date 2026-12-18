import unittest
from unittest.mock import patch, MagicMock
from quality import assess
from resident import multipart, ResidentWhisper
import interpreter as ni

class QualityTests(unittest.TestCase):
    def test_gate_values(self):
        for metadata in [None, {}, {"segments":[]}, {"segments":[{}]},
                         {"segments":[{"avg_logprob":float("nan"),"no_speech_prob":0.1}]},
                         {"segments":[{"avg_logprob":-0.8,"no_speech_prob":0.1}]},
                         {"segments":[{"avg_logprob":-0.2,"no_speech_prob":0.55}]},
                         {"segments":[{"avg_logprob":-0.2,"no_speech_prob":0.1},{}]}]:
            with self.subTest(metadata=metadata): self.assertTrue(assess(metadata)["review_required"])
        self.assertFalse(assess({"segments":[{"avg_logprob":-0.2,"no_speech_prob":0.1}]})["review_required"])
    def test_verbose_requested_only_on_opt_in(self):
        self.assertIn(b"verbose_json", multipart(b"RIFF","en",quality=True)[0])
        self.assertNotIn(b"verbose_json", multipart(b"RIFF","en")[0])
    def test_gate_blocks_translation(self):
        e=ni.Engines(ni.Config())
        def fake(audio,src,metrics,**kwargs):
            metrics["quality"]=assess({"segments":[{"avg_logprob":-1.0,"no_speech_prob":0.8}]})
            return "suspect"
        with patch.object(e,"transcribe",side_effect=fake), patch.object(e,"translate") as llm:
            result=e.interpret(src="en",dst="es",audio=b"audio",quality=True)
            self.assertTrue(result["review_required"]);self.assertIsNone(result["translation"]);self.assertEqual(result["timings_ms"]["translation"],0);llm.assert_not_called()
    def test_gate_passes_eligible_translation(self):
        e=ni.Engines(ni.Config())
        def fake(audio,src,metrics,**kwargs):
            metrics["quality"]=assess({"segments":[{"avg_logprob":-0.2,"no_speech_prob":0.1}]})
            return "Hi"
        with patch.object(e,"transcribe",side_effect=fake), patch.object(e,"translate",return_value="Hola") as llm:
            result=e.interpret(src="en",dst="es",audio=b"audio",quality=True)
            self.assertFalse(result["review_required"]);self.assertEqual(result["translation"],"Hola");llm.assert_called_once_with("Hi","en","es")
    def test_resident_verbose_response(self):
        import json
        from unittest.mock import PropertyMock
        engine=ResidentWhisper("whisper-server","model",4)
        obj={"text":"Hello","segments":[{"avg_logprob":-0.2,"no_speech_prob":0.1}]}
        with patch.object(ResidentWhisper,"ready",new_callable=PropertyMock,return_value=True), patch("resident.UnixHTTPConnection") as conn:
            response=conn.return_value.getresponse.return_value
            response.status=200;response.read.return_value=json.dumps(obj).encode()
            text,meta=engine.transcribe(b"\x00\x01"*4000,"en",quality=True)
            self.assertEqual(text,"Hello");self.assertFalse(assess(meta)["review_required"])
            self.assertIn(b"verbose_json",conn.return_value.request.call_args.args[2])
            conn.return_value.close.assert_called_once()

    def test_isolated_integer_preserves_number_without_llm(self):
        e=ni.Engines(ni.Config())
        with patch.object(e.http,"open",side_effect=AssertionError("Unexpected LLM call")):
            for number in ("4.","5","2000","00042!"):
                self.assertEqual(e.translate(number,"en","es"),number)
