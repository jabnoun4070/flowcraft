# FlowCraft

Diagrams, posters, app prototypes, database schemas and data, as one program on your own computer. No account, no internet, no server to pay.

## Start (Windows)

1. Unzip the whole folder.
2. Double-click **Start FlowCraft**. It needs Python 3.10 or later, and nothing else.
3. From then on use the **FlowCraft** icon on the desktop. The unzipped folder can be deleted.

To take the program away: **Remove FlowCraft**. Your projects stay.

On Linux or macOS: `python3 -m flowcraft`

## The tools

| Tool | For |
|---|---|
| Pro | diagrams and vector drawing: paths, booleans, knife, pen, image tracing, tables, charts, Mermaid |
| Poster | posters and print: templates, bleed, crop marks, CMYK, image editing |
| Prototype | app screens with links you can click through |
| Schema | database tables and relations, SQL in and out, migrations |
| Data | clean and check a CSV, then take the steps as pandas or SQL |

**Send to** turns the work of one tool into a project of another one. The original is not touched.

## Your projects are files

They are in `Documents\FlowCraft`, one `.flowcraft` file for each project, pictures included. Copy, rename or send them like any file, and double-click one to open it. Work is saved while you draw. Versions, notes and the trash are in the hidden folder `.flowcraft-more` beside them.

Another folder: `python -m flowcraft --folder "D:\My drawings"`. This changes where FlowCraft looks, it does not move files.

Older projects saved as `.json`: open the tool, press **Open**.

## Pictures

**Remove background** and **Picture to shapes** are in Pro (select a picture), in Poster (Photo) and on the first page for many files at once. To find a subject on any background, FlowCraft asks once to download a model of 170 MB from the rembg project on GitHub. It is checked, stays on this computer, and pictures are never sent anywhere. If the download is blocked, put `isnet-general-use.onnx` into `%LOCALAPPDATA%\FlowCraftApp\models` by hand.

## How it is made

```
flowcraft/app.py                the server (127.0.0.1 only), the window, the icon, the file type
flowcraft/store.py              projects, versions, notes and trash as files
flowcraft/models.py             the one optional download
flowcraft/papershelf_plugin.py  (for later) what Papershelf uses to read a project
flowcraft/web/                  the tools, one HTML file each, and their shared modules
flowcraft/web/flowcraft-local.js   answers for the old online database, from the files
flowcraft/web/flowcraft-picture.js, -picture-worker.js, -trace.js, -cut.js   the picture tools
flowcraft/web/vendor/           parts made by others, with their licences
later/                          working together, not in use
checks/                         the tests
docs/                           what is still to do, from the earlier versions
```

`python checks/test_store.py` · `python checks/test_desktop.py` and `python checks/test_pictures.py` (need playwright and Chrome) · `node checks/test_pictures.mjs` · `bash checks/run_original.sh` (needs Node, 173 suites)

`flowcraft-boolean.js` and the other engines are also written inside `flowcraft-pro.html`. After a change run `node tools/sync-inline.mjs`.
