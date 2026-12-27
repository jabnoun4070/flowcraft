# reference/

Not part of the build. Nothing here is loaded by any FlowCraft page, and the
test suite ignores it.

## letterpress-studio.html

The "3D lettering studio" supplied as the model for Pro's lettering effect.
Kept here so the next session doesn't have to be sent it again.

**Read it before proposing anything.** It is a canvas raster pipeline: 101
`getImageData` / `drawImage` / gradient / composite calls and **zero** vector
output — no path data anywhere in the file. Its eight looks are built out of
`blur`, `dilate`, `edge`, `accum`, `maskTo`, `erode` with noise holes, and
`grain`. Porting it as-is produces exactly the static PNG that was ruled out.

The useful parts to mine are its LAYER RECIPES — the order and offsets of the
stacked passes in each preset — not its pixel code. See "Lettering effect" in
HANDOFF.md.

## Decided, and now BUILT

**Route A** — a live raster effect on a text shape. The text stays editable; the
result is not node-editable and won't take booleans or blends.

Shipped as `flowcraft-letterpress.js` (`FCLetter`), inlined into Pro. The font
question was settled as **B now, C later**: the seven display families install
through `FCFonts` on request, `FONT_META.src` is the slot embedded woff2 drops
into later, and the fallback is announced in the panel rather than silent.

One bug was found in this file while porting: the drip placement draws its random
numbers inside an accept/reject loop, so the RNG stream desynchronises when the
canvas size changes and the drips move between a 1x preview and a 3x export. Fixed
in the port, not here. See "Added: the lettering effect" in HANDOFF.md.
