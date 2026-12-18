"""Build the stand-alone editor with Python 3 and no external dependencies."""
from base64 import b64encode
from pathlib import Path

root = Path(__file__).resolve().parent
src = root / "src"
html = (src / "template.html").read_text(encoding="utf-8")
css = (src / "style.css").read_text(encoding="utf-8")
js = (src / "app.js").read_text(encoding="utf-8")
sheet = b64encode((root / "assets/scenes.png").read_bytes()).decode("ascii")
logo = b64encode((root / "assets/logo.png").read_bytes()).decode("ascii")
html = html.replace("__LOGO__", "data:image/png;base64," + logo)
assert js.count("__SCENES__") == 1
assert html.count("<!-- STYLES -->") == html.count("<!-- APP -->") == 1
js = js.replace("__SCENES__", "data:image/png;base64," + sheet)
html = html.replace("<!-- STYLES -->", f"<style>\n{css}</style>")
html = html.replace("<!-- APP -->", f"<script>\n{js}</script>")
(root / "index.html").write_text(html, encoding="utf-8")
