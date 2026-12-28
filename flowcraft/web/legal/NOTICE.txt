# The work of others

The code of FlowCraft is under the [MIT licence](LICENSE), copyright 2026 Jihed Jabnoun. The parts below belong to their authors and keep their own licences.

## Inside the program

| Part | What it does | Licence | Text |
|---|---|---|---|
| [ONNX Runtime Web](https://onnxruntime.ai) 1.31.1, by Microsoft | runs the model on the processor | MIT | `flowcraft/web/vendor/onnx/LICENSE` |
| [VTracer](https://github.com/visioncortex/vtracer) 1.1.0, by visioncortex | traces photographs | MIT or Apache 2.0 | `flowcraft/web/vendor/vtracer/LICENSE` |
| [ag-psd](https://github.com/Agamnentzar/ag-psd) 34.4.1, by Agamnentzar | reads and writes Photoshop files | MIT | `flowcraft/web/vendor/psd/LICENSE` |
| [UTIF](https://github.com/photopea/UTIF.js) (utif2 4.1.0), by Photopea | reads TIFF files | MIT | `flowcraft/web/vendor/tiff/LICENSE` |
| [HarfBuzz](https://harfbuzz.github.io), in the build of [harfbuzzjs](https://github.com/harfbuzz/harfbuzzjs) 1.6.4 | sets letters exactly, Arabic included, for *Letters into shapes* | MIT | `flowcraft/web/vendor/harfbuzz/LICENSE` |
| [PDFium](https://pdfium.googlesource.com/pdfium/), in the build of [@embedpdf/pdfium](https://github.com/embedpdf/embed-pdf-viewer) 2.15.1 | reads PDF pages, to open them as shapes | BSD 3-Clause and Apache 2.0; the build MIT | `flowcraft/web/vendor/pdfium/LICENSE` |
| [MobileSAM](https://github.com/ChaoningZhang/MobileSAM), after Segment Anything by Meta | finds the object you click. Converted here to ONNX, with 16-bit weights | Apache 2.0 | `flowcraft/web/photo/models/LICENSE click.txt` |
| [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN), the small general model, by Xintao Wang | enlarges with new detail. Converted here to ONNX, with 16-bit weights | BSD 3-Clause | `flowcraft/web/photo/models/LICENSE enlarge.txt` |

The list of letters `flowcraft/web/vendor/onnx/letters-v6.txt` was taken from the model PP-OCRv6 (Apache 2.0).

## In the installer for Windows

| Part | Licence |
|---|---|
| [Python](https://www.python.org), in the build of [python-build-standalone](https://github.com/astral-sh/python-build-standalone), with the libraries it holds (OpenSSL, SQLite, zlib, libffi, xz, bzip2) | Python Software Foundation licence, `python\LICENSE.txt`; the libraries keep theirs |

## Downloaded only when you ask

| Part | Licence |
|---|---|
| [llama.cpp](https://github.com/ggml-org/llama.cpp), build b9860: runs a language model on the processor | MIT |
| [Qwen3.5](https://huggingface.co/Qwen) 0.8B, 2B or 4B, by Alibaba Cloud, in the files of [Unsloth](https://huggingface.co/unsloth): writes diagrams from words | Apache 2.0 |
| [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR) small, by PaddlePaddle, from the files of [RapidOCR](https://github.com/RapidAI/RapidOCR) 3.10.1: reads the words of a sketch | Apache 2.0 |
| [IS-Net](https://github.com/xuebinqin/DIS) "general use", from the files of [rembg](https://github.com/danielgatis/rembg) | Apache 2.0 |
| [LaMa](https://github.com/advimman/lama), from the files of [OpenCV Zoo](https://github.com/opencv/opencv_zoo): erases things | Apache 2.0 |

## Methods from publications

The code is our own. The ideas come from these works:

- the edge that follows the picture: K. He, J. Sun, X. Tang, "Guided Image Filtering", IEEE TPAMI, 2013
- taking the old background out of an edge: M. Forte, "Approximate Fast Foreground Colour Estimation", ICIP 2021
- filling a hole from its surroundings: C. Barnes, E. Shechtman, A. Finkelstein, D. B Goldman, "PatchMatch: A Randomized Correspondence Algorithm for Structural Image Editing", ACM Transactions on Graphics, 2009
- the healing brush: P. Pérez, M. Gangnet, A. Blake, "Poisson Image Editing", ACM Transactions on Graphics, 2003
- the magnetic lasso: E. N. Mortensen, W. A. Barrett, "Intelligent Scissors for Image Composition", SIGGRAPH 1995
- larger and smaller selections: P. F. Felzenszwalb, D. P. Huttenlocher, "Distance Transforms of Sampled Functions", Theory of Computing, 2012
- the true shape of a photographed page: Z. Zhang, L. He, "Whiteboard scanning and image enhancement", Digital Signal Processing, 2007
- diagrams in layers: K. Sugiyama, S. Tagawa, M. Toda, "Methods for Visual Understanding of Hierarchical System Structures", IEEE Transactions on Systems, Man, and Cybernetics, 1981
- the middle line of a drawn stroke: T. Y. Zhang, C. Y. Suen, "A Fast Parallel Algorithm for Thinning Digital Patterns", Communications of the ACM, 1984
- the curves adjustment: F. N. Fritsch, R. E. Carlson, "Monotone Piecewise Cubic Interpolation", SIAM Journal on Numerical Analysis, 1980
- fitting curves: P. J. Schneider, "An Algorithm for Automatically Fitting Digitized Curves", in Graphics Gems, 1990

The reader of sketches was measured on photos of [hdBPMN](https://github.com/dwslab/hdBPMN) by B. Schäfer and others (CC BY 4.0). None of them is inside FlowCraft.

If you find a part that is missing here, or a wrong licence, please open an issue. It will be corrected.
