# BACKLOG — FlowCraft Poster

Separate from `BACKLOG.md`, which is Pro's and stays Pro's.

Read `SUITE-AUDIT.md` for how Poster came to be first in the running order.
The short version: everything upstream of export is strong, and the export
stage throws the quality away.

---

## What Poster already has — measured, so it is not rebuilt by accident

Check this list before writing anything. Rule 75: half of what gets asked for
in a session already exists somewhere in the file.

**Canvas and layout.** Poster canvas with size presets, grid (115 refs),
guides (36), align (116), distribute and spacing, match-size-to-key-object,
transform panel, fit-all, zoom at pointer.

**Layers.** Eight layer types — `text`, `image`, `shape`, `draw`, `glyph`,
`picon`, `group`, `linear`. A layer list, groups with their own panel, group
scale and transform, z-ordering, clipping masks, locking and hiding.

**Appearance.** Gradients (104 refs), shadows (50), opacity (51), borders,
per-corner radii, filters, effects, background, 3D shape, face images.

**Type.** Custom font loading with a preload step before print, letter
spacing, line height, columns.

**Imported from Pro.** Vectorize, warp, puppet, adjust, icons, pie and grid
slice, mirror and radial groups, pattern handling.

**Files.** JSON save/open, PNG export, cloud projects, share, comments,
history, templates, send-to-Pro handoff.

**Tested by** 38 suites — but see below.

## What is missing

**The whole print pipeline.** Zero references to bleed, crop marks, CMYK, spot
colour, overprint, ICC profiles or DPI. The PDF button is `window.print()`.

**Multi-page / artboards.** Zero references. One poster per document.

**Typography beyond the basics.** No kerning control, no OpenType features, no
hyphenation, no text on a path (one reference, unwired).

**Colour management.** No global/document swatches, so changing a brand colour
means finding every layer that used it.

**Sabotage sweeps.** Zero, across 10,338 lines and 38 suites.

---

## The waves

Ordered so each one is shippable on its own and none depends on a later one.
Wave 1 is the reason Poster is first; the rest is ordinary product work.

### Wave 1 — Print output that a printer will accept

The core job. Nothing here is speculative; all of it is what a print shop
rejects a file for.

1. ~~**Bleed.**~~ **DONE, W1.** `doc.canvas.bleed`, in px, default 3mm.
   Artwork clips at the bleed edge; trim and bleed both drawn on canvas. The
   unit model landed with it: `PX_PER_IN` / `MM_PER_IN` / `MM` derived, plus
   `mmToPx` / `pxToMm`. Suite `bleed.test.mjs` (35), sweep 33/33.
   **Decisions items 2-6 inherit, so they are not relitigated:**
   * Lengths are stored in **px**; the UI converts at the edge. Do not add a
     mm-valued field to the document.
   * The document background stops at the trim, as Illustrator and InDesign
     do. Full-bleed means a LAYER pulled past the trim.
   * **PNG export is trim-sized and must stay so** — `bleed.test.mjs` asserts
     `exportPNG` never mentions bleed, and the sweep catches it if it starts.
   * The legacy `window.print()` path clips back to the trim in the print
     stylesheet, because a trim-sized `@page` with artwork outside it can
     paginate. Item 3 is where that clip is lifted deliberately.
2. ~~**Crop and registration marks.**~~ **DONE, W2a.** Vector operators in the
   content stream — never pixels, since the raster covers the BleedBox only and
   could not reach the reserve band. 8 crop marks collinear with the trim
   lines, running from the bleed edge outward; 4 registration bullseyes, one
   per band. **Drawn in `/Separation /All`, not black** — a registration mark
   has to appear on every plate or it cannot be what the plates are aligned
   against. `crop-marks.test.mjs` (15), sweep 30/30, 0 skipped.
   Not verified: that `/Separation /All` survives a real RIP.
3. ~~**A real PDF writer.**~~ **DONE, W1b — browser-verified W1d/W1e.**
   Measured off real exports: media/bleed/trim boxes exact to the predicted
   values, one page, `/FlateDecode` accepted, 300 DPI unreduced, and a shape
   overhanging the trim by 168px clips at canvas x **-11.339** against a bleed
   edge of -11.338582677 while the same document as PNG clips it at 0.000.
   Nothing here is outstanding. Hand-rolled, inlined, 58 lines —
   no library, because an external `<script src>` fails on `file://`.
   `⤓ PDF` (`#pdfBtn`) writes the bytes; `🖨 Print` is KEPT beside it.
   Suite `pdf-writer.test.mjs` (38), sweep 59/59, 0 skipped.
   **The vector requirement was NOT met, and was disagreed with in writing** —
   see HANDOFF-POSTER.md. Output is a high-DPI raster in a correctly sized
   wrapper; a true vector PDF needs a TrueType subsetter, a CSS-box-model
   translator for eight layer types and a replacement for every CSS filter,
   and is Waves-1-to-3-sized. Do not describe the output as vector.
   **Decisions items 2 and 4-6 inherit:**
   * `MediaBox` = trim + 2x(bleed + `PDF_MARK_RESERVE_MM`), origin `[0 0 W H]`.
     `BleedBox` and `TrimBox` both written. `pdfBoxes(c)` is the one source.
   * The 5mm reserve is independent of the bleed and is **item 2's band**.
     Marks are content-stream vector operators, never baked into the raster.
   * Artwork clips at the BLEED box; the reserve band is bare paper.
   * `PT_PER_IN = 72` named; `PX_PER_IN` is still the only px-per-inch
     reference. `PDF_DEFAULT_DPI = 300` is a target and already a parameter.
   * `exportHTML` / `exportPNG` are byte-untouched; `exportBoxHTML` is a
     sibling, not a widening.
4. ~~**Export DPI for raster content.**~~ **DONE, W2b.** `#pdfDpi` in the
   export menu, `PDF_DPI_CHOICES = [150, 300, 600]`, remembered in
   `fc-poster-pdf-dpi`. No new constant — item 3's `exportPDF(dpi)` and
   `pdfFitDpi(w,h,dpi)` already took the argument. **The stated bound** is
   `PDF_MAX_SIDE_PX`: A0 at 600 DPI would be 20010px on the long side, comes
   back at 348 and says so. **The measurement** is `pdfRasterSize`, extracted
   so it can be RUN in Node, with a flat bound of 2552×3580 — the size
   decompressed out of a real browser export in W1e.
   `export-dpi.test.mjs` (15), sweep 22/22, 0 skipped.
   **Still open, and it belongs to item 6:** the effective resolution of PLACED
   IMAGES. 600 DPI puts no detail into a 200px logo. Natural size is not stored
   on layers, so it needs PNG/JPEG header decoding out of the data URLs.
5. ~~**CMYK export.**~~ **DONE, W2c.** A naive full-GCR conversion from sRGB —
   uncalibrated, no ICC transform, no destination profile. The **named profile
   is the SOURCE** (`sRGB IEC61966-2.1`), because it is the only one this app
   can honestly name; there is deliberately no `/OutputIntent`, since one
   reading FOGRA39 on a file that never saw a FOGRA profile is worse than no
   CMYK at all. The conversion is written into the PDF's own Info dictionary.
   RGB stays the default. **Total ink bounded at 300%**, proved exhaustively
   over all 16,777,216 colours — worst case 299.61%.
   `cmyk-export.test.mjs` (21), sweep 30/30, 0 skipped.
   Not verified: that the separations survive a real RIP.
   Follow-on, if PDF/X is ever wanted: embedding an sRGB ICC profile as an
   `/OutputIntent` would make the RGB path PDF/X-capable. It needs a generated
   v2 profile (~80 lines) and does not help the CMYK path, which has no
   destination profile to embed.
6. ~~**A preflight check.**~~ **DONE, W2e — WAVE 1 COMPLETE.** All four checks
   in `preflightFindings(canvas, layers, dpi, fontOk)`, everything as
   arguments so they run in Node. `⚑ Preflight` in the export menu; `exportPDF`
   runs it before writing and toasts a count — **reporting, not blocking**.
   Resolution reads PNG/GIF/JPEG headers out of the data URL (the JPEG scan
   walks the segments and is bounded at 64KB). `SAFE_MARGIN_MM = 5`. The
   straddle check — over the trim, short of the bleed — is the one that earns
   the feature: invisible on screen, in the PNG and in the PDF, and a white
   sliver on the cut sheet. Missing fonts are stacks no longer in `FONTS`.
   `preflight.test.mjs` (30), sweep 28/28, 0 skipped.
   The report claims only what it measured (rule 103).

7. ~~**Poster's `FC_EXPORT_SOURCE` exports the GUIDES OVERLAY.**~~ **DONE,
   W1c.** Confirmed by executing the function, not reading it: it returned the
   serialised `#guides` node and none of the document's text. `svgString` now
   delegates to `posterExportSVG`, which builds the real foreignObject SVG at
   trim size through `exportBoxHTML`. Fixed Poster-locally — no shared module
   touched. Suite `export-source.test.mjs` (16), sweep 31/31, 0 skipped.
   `hasSelection` now returns false; the checkbox it used to show did nothing.
8. **`_sabotage-gradient.mjs` has 2 standing SKIPs.** "the path branch paints
   its border raw" and its sibling, both `landmark moved`. Verified
   pre-existing against the shipped build. A skip is not a pass (rule 38).
9. **Selection-only export.** `FC_EXPORT_SOURCE.hasSelection` returns false
   because honouring `selectionOnly` needs the selection's bounds AND an
   answer for clipping masks and groups whose partners sit outside the
   selection. Poster's own single-layer download and rasterise cover the
   common case. Small, self-contained, and needs the mask question settled
   first.
10. **Two defects in the shared `flowcraft-export.js`, both needing a decision
   before they can be fixed properly.** Editing that module reaches Pro's
   `cloud-ui-pro.js` and `flowcraft-data.html`.
   a. **`toPNG` taints the canvas** — it rasterises through a `blob:` URL, and
      an SVG image from a blob URL is cross-origin in Firefox and WebKit.
      Reported from a browser: "Tainted canvases may not be exported."
      Worked around in Poster (W2d) by replacing the method at runtime;
      **Pro and Data still have it.** The upstream fix is one line: `data:`
      for `blob:`.
   b. **The SVG preset's description is wrong for Poster.** `flowcraft-export.js`
   describes the SVG preset as "Infinitely scalable, editable in
   Illustrator/Inkscape". Poster's export is a foreignObject SVG: it renders
   in browsers and does not open usefully in either program. W1c took this
   from exporting the wrong thing to exporting the right thing under a wrong
   description. The note lives in the shared module's `PRESETS`, and `run()`
   reads that const directly so Poster cannot override it — so this needs
   either a shared-module edit (reaching Pro and Data) or a Poster-local
   preset list. Same class of honesty problem as the vector claim in item 3.

### Wave 2 — More than one page

7. **Artboards / pages** in one document, with a page list.
8. **Per-page canvas sizes.**
9. **Export selection**: all pages, a range, or the current one.
10. **Master / template pages** for repeated furniture.

### Wave 3 — Colour that scales

11. **Document swatches**, with layers referencing a swatch rather than a
    literal colour.
12. **Global colour edit** — change the swatch, every user updates.
13. **Spot colours**, carried through to the PDF as named separations.
14. **Palette import/export** so a brand palette moves between documents.

### Wave 4 — Typography

15. **Text on a path** — the hook already exists and is unwired.
16. **Kerning and tracking control**, including optical kerning.
17. **OpenType features** — ligatures, alternates, small caps, figure styles.
18. **Paragraph and character styles**, and the same argument as swatches:
    named styles beat per-layer overrides once a document grows.

### Wave 5 — Verification debt

19. **Sabotage sweeps for the 38 existing suites**, in batches, starting with
    the ones covering export and layer geometry.
20. **A `parity` sweep** specifically: Poster shares code with Pro and
    `parity.test.mjs` is the only thing asserting they agree.

Wave 5 is listed last but is not meant to be done last. Rule 26 says a suite
that has never been swept is a suite that has not been shown to work, so each
wave above should leave its own sweeps behind as it goes, and Wave 5 is what
remains for the code that already shipped.

---

## Standing notes for whoever takes Wave 1

* ~~**`MM = 3.7795275591` is the only unit constant**~~ — **settled in W1.**
  The literal is gone. `PX_PER_IN = 96` and `MM_PER_IN = 25.4` are the base
  constants and `MM = PX_PER_IN / MM_PER_IN`; `mmToPx` and `pxToMm` are the
  only bridge between the panel's mm and the document's px. Measured: the
  derivation moves `MM` by 4.5e-11 px/mm, no canvas preset shifts by a rounded
  pixel, and the nearest one to a rounding boundary (297mm) has 0.0197 of
  margin. `bleed.test.mjs` asserts px-per-mm appears in the source exactly
  once. **Item 4 (export DPI) is the next thing that needs this** — a DPI is
  px-per-inch at some other value, so it reads `PX_PER_IN` as its reference
  and does NOT introduce a third constant.
* Poster preloads fonts before printing (`FCFonts.preload`) precisely because
  a print snapshot taken mid-swap captures the fallback face. Any new export
  path has to do the same or it silently regresses.
* `toDataURL` appears 15 times and `image/png` 12. Those are the existing
  raster paths and they are where a DPI setting has to land.
* Poster now has **three sweeps** — `_sabotage-bleed.mjs` (33/33),
  `_sabotage-pdf-writer.mjs` (59/59) and `_sabotage-export-source.mjs`
  (31/31). The other 37 suites still hardcode the source path and cannot be
  swept; before relying on one as a baseline, sabotage it once by hand and
  confirm it goes red. Converting them is Wave 5.
* The methodology in `RULES.md` is Pro's, but it is not Pro-specific. It
  applies here unchanged, and Wave 1 in particular is full of the kind of
  numeric constant rules 24, 66 and 69 were written for.
