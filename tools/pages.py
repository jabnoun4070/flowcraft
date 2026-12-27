"""Copy the legal pages and the changes into the program, where its help page reads them: python tools/pages.py [--check]"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = {"LICENSE": "LICENSE", "TERMS.md": "TERMS", "PRIVACY.md": "PRIVACY", "NOTICE.md": "NOTICE", "SECURITY.md": "SECURITY", "CHANGELOG.md": "CHANGES"}


def main(check=False) -> bool:
    to, same = ROOT / "flowcraft/web/legal", True
    to.mkdir(exist_ok=True)
    for a, b in PAGES.items():
        t, f = (ROOT / a).read_text(encoding="utf-8"), to / f"{b}.txt"
        if not f.is_file() or f.read_text(encoding="utf-8") != t:
            same = False
            if not check:
                f.write_text(t, encoding="utf-8", newline="\n")
    return same


if __name__ == "__main__":
    ok = main("--check" in sys.argv)
    print("the same" if ok else "different" if "--check" in sys.argv else "copied")
    sys.exit("--check" in sys.argv and not ok)
