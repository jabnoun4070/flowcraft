# The work of others

The code of FlowCraft is under the [MIT licence](LICENSE), copyright 2026 Jihed Jabnoun. The parts below belong to their authors and keep their own licences.

## Inside the program

| Part | What it does | Licence | Text |
|---|---|---|---|
| [ONNX Runtime Web](https://onnxruntime.ai) 1.31.1, by Microsoft | runs the model on the processor | MIT | `flowcraft/web/vendor/onnx/LICENSE` |
| [VTracer](https://github.com/visioncortex/vtracer) 1.1.0, by visioncortex | traces photographs | MIT or Apache 2.0 | `flowcraft/web/vendor/vtracer/LICENSE` |

## In the installer for Windows

| Part | Licence |
|---|---|
| [Python](https://www.python.org), in the build of [python-build-standalone](https://github.com/astral-sh/python-build-standalone), with the libraries it holds (OpenSSL, SQLite, zlib, libffi, xz, bzip2) | Python Software Foundation licence, `python\LICENSE.txt`; the libraries keep theirs |

## Downloaded only when you ask

| Part | Licence |
|---|---|
| [IS-Net](https://github.com/xuebinqin/DIS) "general use", from the files of [rembg](https://github.com/danielgatis/rembg) | Apache 2.0 |

## Methods from publications

The code is our own. The ideas come from these works:

- the edge that follows the picture: K. He, J. Sun, X. Tang, "Guided Image Filtering", IEEE TPAMI, 2013
- taking the old background out of an edge: M. Forte, "Approximate Fast Foreground Colour Estimation", ICIP 2021
- fitting curves: P. J. Schneider, "An Algorithm for Automatically Fitting Digitized Curves", in Graphics Gems, 1990

If you find a part that is missing here, or a wrong licence, please open an issue. It will be corrected.
