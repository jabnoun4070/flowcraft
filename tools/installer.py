"""Make FlowCraft-Setup.exe, one file that installs FlowCraft on Windows with its own Python, and the small update beside it.

    python tools/installer.py                    (needs the internet, uv and NSIS; works on Windows, Linux and macOS)
    python tools/installer.py --update-only      (the small update alone, in a second)

It installs for the current user only, so Windows asks for no administrator. FlowCraft uses only what is in Python itself.
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT)); sys.path.insert(0, str(ROOT / "tools"))
import pages                                                                      # noqa: E402
from flowcraft import ENGINE, __version__                                         # noqa: E402
from flowcraft.app import START                                                   # noqa: E402
from flowcraft.update import pack                                                 # noqa: E402

MINOR = "12"
LEAVE = ("Lib/test", "Lib/idlelib", "Lib/tkinter", "Lib/turtledemo", "Lib/turtle.py", "Lib/ensurepip", "Lib/venv", "Lib/site-packages", "Lib/pydoc_data", "Lib/lib2to3", "tcl", "include", "libs", "Scripts", "share", "BUILD",
         "DLLs/_tkinter.pyd", "DLLs/tcl86t.dll", "DLLs/tk86t.dll", "DLLs/_testcapi.pyd", "DLLs/_testinternalcapi.pyd")


def run(*a, **k):
    return subprocess.run([str(x) for x in a], check=True, **k)


def stage(top: Path, python: Path | None) -> None:
    """Everything the installer will carry, as it will stand on the disk."""
    if not python:
        run("uv", "python", "install", "--no-bin", f"cpython-3.{MINOR}-windows-x86_64-none")
        where = Path(subprocess.run(["uv", "python", "dir"], check=True, capture_output=True, text=True).stdout.strip())
        python = sorted(where.glob(f"cpython-3.{MINOR}.*-windows-x86_64-none"))[-1]
    py, app = top / "python", top / "app"
    shutil.copytree(python, py, ignore_dangling_symlinks=True, ignore=shutil.ignore_patterns("__pycache__", "*.pdb"))
    for n in LEAVE:
        p = py / n
        shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
    # this Python looks only at its own library, whatever else is installed on the computer
    (py / f"python3{MINOR}._pth").write_text("Lib\nDLLs\n..\\app\n", encoding="ascii")
    shutil.copytree(ROOT / "flowcraft", app / "flowcraft", ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    (app / "FlowCraft.pyw").write_text(START, encoding="utf-8")
    same = shutil.which(f"python3.{MINOR}") or (sys.executable if sys.version_info[1] == int(MINOR) else None)
    if same:                                    # ready to run, so the first start is not slower than the others
        subprocess.run([same, "-m", "compileall", "-q", "-j", "0", "--invalidation-mode", "unchecked-hash", str(py / "Lib")], stdout=subprocess.DEVNULL)
    shutil.copy(ROOT / "LICENSE", top / "LICENSE.txt")
    shutil.copy(ROOT / "NOTICE.md", top / "OTHER LICENSES.txt")
    shutil.copy(ROOT / "flowcraft/web/icon.ico", top / "flowcraft.ico")
    if not (py / "LICENSE.txt").is_file():
        sys.exit("The licence of Python is not in this build.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--python", type=Path, help="a folder with a Python for Windows, 64 bits, instead of the one from uv")
    ap.add_argument("-o", "--out", type=Path, default=ROOT / "dist")
    ap.add_argument("--update-only", action="store_true")
    a = ap.parse_args()
    if not pages.main(check=True):
        sys.exit("The legal pages in the program are older than those of the project. Run tools/pages.py first.")
    a.out.mkdir(parents=True, exist_ok=True)
    p = pack(ROOT / "flowcraft", a.out / f"FlowCraft-Update-{__version__}-parts{ENGINE}.zip")
    print(f"{p}  {p.stat().st_size / 1e6:.1f} MB")
    if a.update_only:
        return
    nsis = shutil.which("makensis") or next((str(q) for r in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles")) if r and (q := Path(r) / "NSIS" / "makensis.exe").is_file()), None)
    if not nsis:
        sys.exit("NSIS was not found. Install it from nsis.sourceforge.io (Linux: apt install nsis).")
    with tempfile.TemporaryDirectory() as tmp:
        top, out = Path(tmp) / "FlowCraft", a.out / "FlowCraft-Setup.exe"
        top.mkdir()
        stage(top, a.python)
        size = sum(q.stat().st_size for q in top.rglob("*") if q.is_file()) // 1024
        wide = any((d / "zlib-amd64-unicode").is_file() for d in (Path(nsis).parent / "Stubs", Path("/usr/share/nsis/Stubs")))
        run(nsis, "-V2", *(["-DWIDE"] if wide else []), f"-DSEP={os.sep}", "-INPUTCHARSET", "UTF8", f"-DVERSION={__version__}", f"-DFROM={top}", f"-DOUT={out.resolve()}", f"-DSIZE={size}", f"-DART={ROOT / 'tools' / 'welcome.bmp'}", ROOT / "tools" / "setup.nsi")
        print(f"{out}  {out.stat().st_size / 1e6:.0f} MB, {size / 1024:.0f} MB when installed")


if __name__ == "__main__":
    main()
