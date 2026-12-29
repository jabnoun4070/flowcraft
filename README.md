# FlowCraft

Diagrams, photographs, posters, app prototypes, database schemas and data, as one program on your own computer. No account, no internet, no server to pay.

[![Download FlowCraft for Windows](docs/download.svg)](https://jabnoun4070.github.io/papershelf/download.html#flowcraft)

**[Older versions](https://jabnoun4070.github.io/papershelf/download.html#versions)** | **[Papershelf, for your files](https://jabnoun4070.github.io/papershelf/download.html)**

## Start

**Windows:** open `FlowCraft-Setup.exe` (35 MB). Python is inside, no administrator is needed, and the icon comes to the desktop. The file is not signed, so Windows may show "Windows protected your PC": press **More info**, then **Run anyway**. It is removed like any program, in the settings of Windows. Your projects stay.

**Windows, from the source:** install [Python](https://www.python.org/downloads/) 3.10 or later, unzip the whole folder and double-click **Start FlowCraft**. Afterwards the folder can be deleted. **Remove FlowCraft** takes the program away.

**Linux or macOS:** `python3 -m flowcraft`

New versions: **Help**, then **Updates**, inside the program. The installer of a new version also works over the old one.

## The tools

| Tool | For |
|---|---|
| Pro | diagrams and vector drawing: 16 drawing tools, exact joining and cutting, text on a line, image tracing, tables, charts, diagrams from words, code or a sketch, PDF and PowerPoint |
| Photo | photographs and pictures: layers, masks, retouching, adjustments, 43 filters, text, shapes, AI tools, Photoshop files |
| Poster | posters and print: templates, bleed, crop marks, CMYK, the same drawing tools as Pro |
| Prototype | app screens with links you can click through |
| Schema | database tables and relations, SQL in and out, migrations |
| Data | clean and check a CSV, then take the steps as pandas or SQL |

**Send to** turns the work of one tool into a project of another one. The original is not touched.

## Drawing, the same in Pro and in Poster

Points, pen, curve pen, pencil, brush, smooth, eraser, knife, scissors, Shape Builder, bend brush, net, round corners, line width, gradient, measure. The menu **Shape** holds the rest: join, cut out, divide, trim, crop, offset, round, roughen, zigzag, bend, blend, repeat in a grid, in a ring, along a line, mirror, scatter, text on a line, letters into shapes, change all colours. **Rulers** (`Ctrl+Alt+R`) give lines that everything snaps to. An SVG file opens as shapes that can be edited.

## A diagram from words, code or a sketch

In Pro: *Tools*, or `Ctrl+Shift+M`.

**Words.** A small language model turns a request in English, French or Arabic into a diagram. It runs on this computer after one download, or with a key of your own. It writes plain text, which you can also write yourself:

```
Register -> Papers complete?
Papers complete? -yes-> Give the card #end
Papers complete? -no-> Send an e-mail -> Papers complete?
```

`#db #doc #cloud #person #io` give a form, `#red #green` a colour, `Server: API, Base` an area. Lines moved in make a mind map, dates a timeline. Mermaid and Graphviz are read too. Small models make mistakes, above all with questions and branches: check what comes out.

**Code.** PyTorch, Keras, classes, functions, SQL, notebooks. It is read, never run.

**Sketch.** A photo of boxes and arrows on paper. Photographed from above in good light, simple drawings come out nearly whole; squared paper with dark lines, crowded pages and swimming lanes need corrections, which are made beside the photo. On real photos of others (hdBPMN, the 137 photos of its two simplest tasks) 83 % of the boxes and 61 % of the arrows were right at once.

## Stencils for sandblasting

*Tools*, then **Stencil for sandblasting**: a drawing, a word or a logo as cutting lines in real millimetres, saved as DXF or SVG. Pieces that would fall out get bridges, places that are too thin are shown in red, and everything can be turned for the back of a mirror.

## Figures for exams

*Tools*, then **Exam figure**: circuits, logic gates, automata, graphs and binary trees, for the students or with the answers. Say it in a few words, or write it:

```
kind: circuit                                   kind: automaton
E 12 V - R1 4 Ω - (R2 6 Ω | R3 {3 Ω})           accept: ends with ab
```

What stands in `{ }` is for the answers only. Currents, truth tables, transitions, shortest ways and the orders of a tree are calculated from the figure, not guessed by a model.

## In steps: Animate

*Tools*, then **Animate** (`Ctrl+Shift+A`). Things come one after the other, along the arrows or in your own order, with words under each step. A copy of a page (⧉) is the next step: what you change there glides. Out comes a web page that needs no internet, a GIF, or PowerPoint with a slide for each step. The gallery has three examples: a pointer in C++, sharding, a queue.

## PDF and PowerPoint

**A PDF page as shapes:** in Pro *File*, in Poster *Shape*, then **Open a PDF or SVG as shapes**, or drop the file on the drawing. Words come as paragraphs you can type in, or, if you choose, every letter as a shape. If a font is not on this computer, a similar one takes its place. A scanned page has no words inside: it opens as a picture.

**To PowerPoint:** *Export*, then **PowerPoint**. Shapes, words, lists, tables and arrows can be changed there. Charts come as shapes and words, without their numbers behind them. Mixing of colours with what lies below does not exist in PowerPoint and is left out; 3D looks and picture effects come as pictures.

## Together with Papershelf

[Papershelf](https://github.com/jabnoun4070/papershelf) is a separate, free library for all your documents. When it is on the same computer, *Send to*, then **Put on my shelves**, shows your projects there as books, found by their words. They open here again with one press. The files stay where they are. [What the two may ask of each other](docs/TOGETHER.md). A figure of a book opens here as shapes, and a drawing can stand in a text or an exercise sheet there: it is renewed after each change.

## Your projects are files

They are in `Documents\FlowCraft`, one `.flowcraft` file for each project, pictures included. Copy, rename or send them like any file, and double-click one to open it. Work is saved while you draw. Versions, notes and the trash are in the hidden folder `.flowcraft-more` beside them.

Another folder: `python -m flowcraft --folder "D:\My drawings"`. This changes where FlowCraft looks, it does not move files.

Older projects saved as `.json`: open the tool, press **Open**.

## Pictures

**Remove background** and **Picture to shapes** are in Pro (select a picture), in Poster (Photo) and on the first page for many files at once. To find a subject on any background, FlowCraft asks once to download a model of 170 MB from the rembg project on GitHub. It is checked, stays on this computer, and pictures are never sent anywhere. If the download is blocked, put `isnet-general-use.onnx` into `%LOCALAPPDATA%\FlowCraftApp\models` by hand.

**FlowCraft Photo** opens by itself, and from Pro and Poster with two clicks on a picture; its layers stay in that project. Clicking an object and enlarging need no download. *Erase* asks once for a model of 88 MB (`inpainting_lama_2025jan.onnx` from OpenCV Zoo); *Fill from around* does the same work without it.

## How it is made

```
flowcraft/app.py                the server (127.0.0.1 only), the window, the icon, the file type
flowcraft/store.py              projects, versions, notes and trash as files
flowcraft/models.py             the optional downloads for pictures and handwriting
flowcraft/mind.py               the language model: engine, keys, what it is asked
flowcraft/code.py               reads code as figures
flowcraft/update.py             new versions
flowcraft/together.py           Papershelf, the library beside this program (see docs/TOGETHER.md)
flowcraft/papershelf_plugin.py  what Papershelf uses to read a project
flowcraft/web/                  the tools, one HTML file each, and their shared modules
flowcraft/web/flowcraft-local.js   answers for the old online database, from the files
flowcraft/web/flowcraft-picture.js, -picture-worker.js, -trace.js, -cut.js   the picture tools
flowcraft/web/flowcraft-photo.html, photo/   the picture studio: core.js (layers), adjust.js, filters.js, select.js, retouch.js, paint.js, tools.js, panels.js, io.js, app.js
flowcraft/web/flowcraft-vector.js   the engine for shapes: joining, cutting, outlines, curves
flowcraft/web/flowcraft-draw.js, -draw-pro.js, -draw-poster.js   the drawing tools, and what is different in Pro and in Poster
flowcraft/web/flowcraft-gradient.js, -rulers.js, -letters.js     gradients, rulers and lines, letters into shapes
flowcraft/web/flowcraft-rich.js, -write.js     several styles in one text, and writing on the drawing
flowcraft/web/flowcraft-pdf.js, -pdf-open.js     reads PDF pages as shapes and paragraphs
flowcraft/web/flowcraft-take.js                  a figure from Papershelf or the command line
flowcraft/web/flowcraft-poster-pdf.js            the PDF of Poster
flowcraft/web/flowcraft-pptx.js, -pptx-text.js, -pptx-make.js    PowerPoint files: the file, the words, and from Pro and Poster to slides
flowcraft/web/flowcraft-make.js                  the window that makes diagrams
flowcraft/web/flowcraft-figure.js, -figure-draw.js, -layout.js   diagrams as text, as shapes, and in order
flowcraft/web/flowcraft-animate.js, -play.js, -gif.js   a drawing in steps: the window, the player (also inside saved web pages), the GIF
flowcraft/web/flowcraft-sketch.js, -sketch-read.js, -sketch-worker.js, -ocr.js   photographed drawings
flowcraft/web/flowcraft-diagram-read.js, -diagram-draw.js   the picture of a diagram that a program drew, back to boxes and arrows
flowcraft/fonts.py              finds the fonts of this computer
flowcraft/web/flowcraft-studio.js   opens the studio inside Pro and Poster
flowcraft/web/vendor/           parts made by others, with their licences
later/                          working together, not in use
tools/installer.py              makes FlowCraft-Setup.exe and the small update
checks/                         the tests
docs/                           what is still to do, from the earlier versions
```

`python checks/test_together.py ../papershelf` (with the source of Papershelf beside it, both programs are tried together) · `python checks/test_take.py` · `python checks/test_store.py` · `python checks/test_update.py` · `python checks/test_desktop.py` and `python checks/test_pictures.py` (need playwright and Chrome) · `python checks/test_screen.py`, `python checks/test_draw.py`, `python checks/test_windows.py`, `python checks/test_text.py pro`, `python checks/test_pdf.py`, `python checks/test_pptx.py`, `python checks/test_make.py` (the same) · `python checks/test_animate.py` (needs playwright, Chrome, pillow, lxml) · `python checks/test_mind.py` · `python checks/test_code.py` · `node checks/test_figure.mjs` · `node checks/test_layout.mjs` · `node checks/test_rich.mjs` · `node checks/test_vector.mjs` · `node checks/test_pictures.mjs` · `python checks/test_templates.py` (the same) · `node checks/test_route.mjs` · `node checks/test_chart.mjs` · `node checks/test_doctor.mjs` · `node checks/test_photo.mjs` · `python checks/test_photo.py` (needs playwright, Chrome, psd-tools; give it a folder with the two models to check those too) · `bash checks/run_original.sh` (needs Node, 173 suites)

`flowcraft-boolean.js` and the other engines are also written inside `flowcraft-pro.html`. After a change run `node tools/sync-inline.mjs`.

To publish a version: change the number in `flowcraft/__init__.py`, write `CHANGELOG.md`, run `python tools/pages.py`, then push a tag such as `v2.0.0`. GitHub makes the installer and the update, and puts them in a release.

## Licence, terms and privacy

The code is [MIT](LICENSE): use it, change it, share it, and keep the notice. It comes without any warranty. See the [terms of use](TERMS.md), [privacy](PRIVACY.md), the [work of others](NOTICE.md) and how to report a [security problem](SECURITY.md).

Made by [Jihed Jabnoun](https://github.com/jabnoun4070).
