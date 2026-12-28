"""The large files FlowCraft can fetch: the model that finds the subject of a picture, the one that erases things, and the
two that read the words of a photographed sketch (they come together, in one file).

Nothing is fetched until the person asks for it. The file is accepted only if it
is exactly the known one, so a broken or changed download is never used.
"""
import hashlib
import threading
import urllib.request
import zipfile
from pathlib import Path

KNOWN = {
    "isnet": {
        "file": "isnet-general-use.onnx",
        "size": 178648008,
        "sha256": "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a",
        "url": "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx",
    },
    "lama": {
        "file": "inpainting_lama_2025jan.onnx",
        "size": 92591623,
        "sha256": "7df918ac3921d3daf0aae1d219776cf0dc4e4935f035af81841b40adcf74fdf2",
        "url": "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/inpainting_lama/inpainting_lama_2025jan.onnx",
    },
    "words": {
        "file": "words-ppocr-v6.zip",
        "size": 27292350,
        "sha256": "2ee479ab844a802aaffb22b8dd3ae05b5a5f73094578cfdd533c16bf8431a31d",
        "url": "https://files.pythonhosted.org/packages/95/6b/9867b4316ef83931a631470c9a79145a4f1206866085363b012b7bf58c75/rapidocr-3.10.1-py3-none-any.whl",
        "parts": {"find": "rapidocr/models/PP-OCRv6_det_small.onnx", "read": "rapidocr/models/PP-OCRv6_rec_small.onnx"},
    },
}


class Models:
    def __init__(self, folder: Path):
        self.folder, self.lock, self.jobs, self.good = Path(folder), threading.Lock(), {}, set()

    def path(self, name: str) -> Path | None:
        """Where the file is, if it is there and right."""
        k = KNOWN.get(name)
        if not k:
            return None
        p = self.folder / k["file"]
        try:
            size = p.stat().st_size
        except OSError:
            return None
        if size != k["size"]:
            return None
        if name not in self.good:                    # put there by hand, or from an earlier day: look once
            h = hashlib.sha256()
            with open(p, "rb") as f:
                while b := f.read(1 << 20):
                    h.update(b)
            if h.hexdigest() != k["sha256"]:
                return None
            self.good.add(name)
        return p

    def part(self, name: str, part: str) -> bytes | None:
        """One file out of a model that comes as several in one."""
        inner, p = (KNOWN.get(name) or {}).get("parts", {}).get(part), self.path(name)
        if not inner or not p:
            return None
        with zipfile.ZipFile(p) as z:
            return z.read(inner)

    def state(self, name: str) -> dict:
        k = KNOWN.get(name)
        if not k:
            raise ValueError("There is no such model.")
        j = self.jobs.get(name) or {}
        here = not j.get("busy") and self.path(name) is not None
        return {"here": here, "busy": bool(j.get("busy")), "done": k["size"] if here else j.get("done", 0), "size": k["size"],
                "error": None if here else j.get("error"), "url": k["url"], "folder": str(self.folder), "file": k["file"]}

    def fetch(self, name: str) -> dict:
        if name not in KNOWN:
            raise ValueError("There is no such model.")
        with self.lock:
            if not (self.jobs.get(name) or {}).get("busy") and not self.path(name):
                self.jobs[name] = {"busy": True, "done": 0, "stop": False}
                threading.Thread(target=self._fetch, args=(name,), daemon=True).start()
        return self.state(name)

    def stop(self, name: str) -> dict:
        if j := self.jobs.get(name):
            j["stop"] = True
        return self.state(name)

    def remove(self, name: str) -> dict:
        if name in KNOWN:
            self.stop(name)
            self.good.discard(name)
            (self.folder / KNOWN[name]["file"]).unlink(missing_ok=True)
        return self.state(name)

    def _fetch(self, name: str) -> None:
        k, j = KNOWN[name], self.jobs[name]
        part = self.folder / (k["file"] + ".part")
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            h = hashlib.sha256()
            ask = urllib.request.Request(k["url"], headers={"User-Agent": "FlowCraft"})
            with urllib.request.urlopen(ask, timeout=30) as r, open(part, "wb") as f:
                while b := r.read(1 << 18):
                    if j["stop"]:
                        raise InterruptedError("Stopped.")
                    f.write(b)
                    h.update(b)
                    j["done"] += len(b)
                    if j["done"] > k["size"]:
                        break
            if j["done"] != k["size"] or h.hexdigest() != k["sha256"]:
                raise ValueError("What arrived is not the expected file. Please try again.")
            part.replace(self.folder / k["file"])
            self.good.add(name)
        except InterruptedError:
            pass
        except ValueError as e:
            j["error"] = str(e)
        except OSError as e:                         # no internet, a proxy, a full disk
            j["error"] = f"The download did not work: {getattr(e, 'reason', None) or e.strerror or e}"
        finally:
            part.unlink(missing_ok=True)
            j["busy"] = False
