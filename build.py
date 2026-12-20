"""Build the motion library and stand-alone editors with Python 3 and no external dependencies."""
from base64 import b64encode
from pathlib import Path
import gzip, json

root = Path(__file__).resolve().parent
src = root / "src"
html = (src / "template.html").read_text(encoding="utf-8")
css = (src / "style.css").read_text(encoding="utf-8")
js = (src / "app.js").read_text(encoding="utf-8")
# Bundle compressed dependencies so a saved HTML also works without a network.
files = ["vision_bundle.mjs", "vision_wasm_internal.js", "vision_wasm_internal.wasm", "person.tflite", "pose.task"]
packed = [b64encode(gzip.compress((root / "vendor" / name).read_bytes(), mtime=0)).decode() for name in files]
tracker = (src / "tracker.js").read_text(encoding="utf-8")
js = (src / "outline.js").read_text(encoding="utf-8")+"\n"+ (src / "lock.js").read_text(encoding="utf-8") + "\n" + js
js += "\n" + (src / "refine.js").read_text(encoding="utf-8")
js = tracker.replace("__VISION_ASSETS__", json.dumps(packed)) + "\n" + js
license_text = (root / "vendor/LICENSE").read_text(encoding="utf-8")
html = html.replace("<!-- STYLES -->", "<!-- MediaPipe Tasks Vision 0.10.32 and Selfie Segmenter, Google.\n"+license_text+"\n-->\n<!-- STYLES -->")
catalog = json.loads((src / "catalog.json").read_text(encoding="utf-8"))
assert len({entry["id"] for entry in catalog}) == len(catalog)
groups = {"转场动效","图文动效","信息可视化","花字动效","人物与物体","手绘与装饰","镜头动效","画面特效","片头与片尾"}
for entry in catalog:
    primary, secondary, tags = entry["group"], entry.get("alsoIn", []), entry["tags"]
    assert entry["editor"] == entry["id"] + ".html" and entry["preview"] == "previews/" + entry["id"] + ".mp4"
    assert all(entry[k] for k in "goal material cues keep adapt risk avoid evidence action media steps canvas render".split())
    assert entry["limits"][0] <= entry["limits"][1]
    assert primary in groups and set(secondary) <= groups - {primary}
    assert len(tags) == len(set(tags)) >= 2 and all(tag.strip() for tag in tags)
logo = b64encode((root / "assets/library.png").read_bytes()).decode("ascii")
html = html.replace("__LOGO__", "data:image/png;base64," + logo)
assert js.count("__SCENES__") == 1
html = html.replace("<!-- STYLES -->", f"<style>\n{css}</style>")
eyes = (src / "eyes.html").read_text()
eyes = eyes.replace("/* THEME */", (src / "library.css").read_text().split("header,")[0])
eyes = eyes.replace("/* MUX */", (root / "vendor/mediabunny.min.cjs").read_text())
face_assets = packed[:3] + [b64encode(gzip.compress((root / "vendor/face.task").read_bytes(), mtime=0)).decode()]
face_js = (src / "face.js").read_text().replace("__FACE_ASSETS__", json.dumps(face_assets))
eyes = eyes.replace("/* FACE */", face_js)
eyes = eyes.replace("<html", "<!-- MediaPipe Tasks Vision and Face Landmarker, Google.\n" + license_text + "\n-->\n<html", 1)
(root / "eyes.html").write_text(eyes)
for name in ("report.html", "report-data.html", "mix.html", "focus.html", "doodle.html"):
    editor = (src / name).read_text()
    editor = editor.replace("/* THEME */", (src / "library.css").read_text().split("header,")[0])
    editor = editor.replace("/* MUX */", (root / "vendor/mediabunny.min.cjs").read_text())
    if name == "report.html":
        runtime = (src / "tracker.js").read_text().split("async function loadSegmenter")[0]
        editor = editor.replace("/* CROP */", runtime.replace("__VISION_ASSETS__", json.dumps(packed[:3]+[packed[4]])))
        editor = editor.replace("<html", "<!-- MediaPipe Tasks Vision and Pose Landmarker, Google.\n" + license_text + "\n-->\n<html", 1)
        # Use the library's existing original illustrations in the public demo.
        samples = (src / "mix.html").read_text().split("    function sample(i) {")[1].split("    async function decode(src)")[0]
        editor = editor.replace("/* SAMPLES */", "function sample(i) {" + samples)
    if name == "doodle.html":
        editor = editor.replace("/* OBJECT */", (src / "doodle-object.js").read_text())
        editor = editor.replace("/* INK */", (src / "doodle-ink.js").read_text())
        runtime = (src / "tracker.js").read_text().split("async function loadSegmenter")[0]
        runtime = runtime.replace("__VISION_ASSETS__", json.dumps(packed[:3]+[packed[4]]))
        editor = editor.replace("/* PERSON */", runtime + (src / "doodle-person.js").read_text())
        editor = editor.replace("<html", "<!-- MediaPipe Tasks Vision and Pose Landmarker, Google.\n" + license_text + "\n-->\n<html", 1)
    (root / name).write_text(editor)
for entry in catalog:
    if "sheet" not in entry:
        assert (root / (entry["id"] + ".html")).exists()
        continue
    sheet = b64encode((root / "assets" / entry["sheet"]).read_bytes()).decode("ascii")
    code = js.replace("__SCENES__", "data:image/png;base64," + sheet)
    page = html.replace("__ID__",entry["id"]).replace("__NAME__",entry["name"])
    page = page.replace("<!-- APP -->", f"<script>\n{code}</script>")
    if entry["id"] == "match-cut":
        (root / "match-cut-classic.html").write_text(page, encoding="utf-8")
        page = (src / "match-cut.html").read_text()
        page = page.replace("/* THEME */", (src / "library.css").read_text().split("header,")[0])
        page = page.replace("/* MUX */", (root / "vendor/mediabunny.min.cjs").read_text())
        page = page.replace("/* FACE */", face_js)
        objects = ["ort.wasm.min.js", "ort-wasm-simd.wasm", "u2netp.onnx"]
        packed_objects = [b64encode(gzip.compress((root / "vendor" / f).read_bytes(), mtime=0)).decode() for f in objects]
        page = page.replace("/* SUBJECT */", (src / "match-subject.js").read_text().replace("__SUBJECT_ASSETS__", json.dumps(packed_objects)))
        notices = "\n".join((root / "vendor" / f).read_text() for f in ["ort-LICENSE", "u2net-LICENSE"])
        page = page.replace("<html", "<!-- ONNX Runtime Web, Microsoft. U²-Net, Qin et al.\n" + notices + "\n-->\n<html", 1)
        motion = (src / "match-motion.js").read_text().replace("__SCENES__", "data:image/png;base64," + sheet)
        page = page.replace("/* TIMING */", motion)
        page = page.replace("<html", "<!-- MediaPipe Tasks Vision and Face Landmarker, Google.\n" + license_text + "\n-->\n<html", 1)
    (root / (entry["id"] + ".html")).write_text(page, encoding="utf-8")

library = (src / "library.html").read_text(encoding="utf-8")
for entry in catalog:
    for ext in ("jpg", "mp4"):
        assert (root / "previews" / (entry["id"] + "." + ext)).is_file()
library = library.replace("/* LIBRARY_CSS */", (src / "library.css").read_text(encoding="utf-8"))
library = library.replace("__CATALOG__", json.dumps(catalog, ensure_ascii=False).replace("<", r"\u003c"))
library = library.replace("// LIBRARY_JS", (src / "library.js").read_text(encoding="utf-8"))
(root / "index.html").write_text(library, encoding="utf-8")
