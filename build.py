"""Build the stand-alone editor with Python 3 and no external dependencies."""
from base64 import b64encode
from pathlib import Path
import gzip, json

root = Path(__file__).resolve().parent
src = root / "src"
html = (src / "template.html").read_text(encoding="utf-8")
css = (src / "style.css").read_text(encoding="utf-8")
js = (src / "app.js").read_text(encoding="utf-8")
# Bundle compressed dependencies so a saved HTML also works without a network.
files = ["vision_bundle.mjs", "vision_wasm_internal.js", "vision_wasm_internal.wasm", "person.tflite"]
packed = [b64encode(gzip.compress((root / "vendor" / name).read_bytes(), mtime=0)).decode() for name in files]
tracker = (src / "tracker.js").read_text(encoding="utf-8")
js = tracker.replace("__VISION_ASSETS__", json.dumps(packed)) + "\n" + js
license_text = (root / "vendor/LICENSE").read_text(encoding="utf-8")
html = html.replace("<!-- STYLES -->", "<!-- MediaPipe Tasks Vision 0.10.32 and Selfie Segmenter, Google.\n"+license_text+"\n-->\n<!-- STYLES -->")
sheet = b64encode((root / "assets/scenes.png").read_bytes()).decode("ascii")
logo = b64encode((root / "assets/logo.png").read_bytes()).decode("ascii")
html = html.replace("__LOGO__", "data:image/png;base64," + logo)
assert js.count("__SCENES__") == 1
assert html.count("<!-- STYLES -->") == html.count("<!-- APP -->") == 1
js = js.replace("__SCENES__", "data:image/png;base64," + sheet)
html = html.replace("<!-- STYLES -->", f"<style>\n{css}</style>")
html = html.replace("<!-- APP -->", f"<script>\n{js}</script>")
(root / "index.html").write_text(html, encoding="utf-8")
