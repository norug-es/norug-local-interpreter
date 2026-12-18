"""Optional desktop browser integration test. Requires Playwright + Chromium."""
import os
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from test_interpreter import Tests, TOKEN, wav_bytes

Tests.setUpClass()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"), args=["--no-sandbox","--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream"])
        page = browser.new_page(viewport={"width":390,"height":844}, device_scale_factor=1, permissions=["microphone"])
        failures=[]
        page.on("pageerror",lambda e:failures.append(str(e)))
        page.goto(Tests.url)
        assert page.title()=="NORUG Interpreter"
        page.locator("#token").fill(TOKEN)
        page.locator("#connect").click()
        page.get_by_text("API conectada.",exact=False).wait_for()
        page.locator("#original").fill("Hola, ¿cómo estás?")
        page.locator("#translate").click()
        page.get_by_text("Hello, how are you?",exact=True).wait_for()
        assert "motores" in page.locator("#latency").inner_text()
        assert page.locator("#speak").is_disabled()
        page.locator("#reply").click()
        assert page.locator("#source").input_value()=="en"
        assert page.locator("#target").input_value()=="es"
        assert page.locator("#original").input_value()==""
        page.locator("#swap").click()
        page.locator("#file").set_input_files({"name":"test.wav","mimeType":"audio/wav","buffer":wav_bytes()})
        page.locator("#processClip").click()
        page.get_by_text("Hello, how are you?",exact=True).wait_for()
        assert page.locator("#original").input_value()=="Hola, ¿cómo estás?"
        page.locator("#clear").click()
        page.locator("#record").click()
        page.get_by_text("Pulsa para terminar",exact=True).wait_for(timeout=10000)
        page.wait_for_timeout(600)
        page.locator("#record").click()
        page.locator("#clipPanel").wait_for(state="visible")
        page.locator("#transcribeClip").click()
        page.get_by_text("Transcripción completada.",exact=False).wait_for(timeout=15000)
        page.locator("#translate").click()
        page.get_by_text("Hello, how are you?",exact=True).wait_for(timeout=15000)
        assert not failures, failures
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        browser.close()
        print("PASS: UI móvil 390px, sesión local, texto, archivo WAV, grabación de micrófono simulado, invertir idiomas, limpiar y sin errores JS.")
finally:
    Tests.tearDownClass()
