# FlowCraft Pro — consolidated backlog

> **This file is a PARAPHRASE.** The source is `reference/ORIGINAL-SPEC.md`.
> Read the relevant paragraph there before building anything — the paraphrase
> has dropped items (4.5, 4.6, 4.7), lost a whole interaction mode (4.1a),
> invented scope that was never asked for (4.2a) and hidden half a requirement
> (item 9's clipboard half).

Everything still open, merged from `HANDOFF.md`'s to-do list and the new
fixes/enhancements list, deduplicated and ordered.

---

# Wave 12 — what a designer hits, found by making one

**Renamed from "Wave 10" after the fact: Waves 8–11 were already scheduled in
N+41 and Wave 10 is Pathfinder's second row. My mistake — I named a new section
without reading the existing schedule first, which is exactly what rule 152
warns about. Two items below were also already filed in Wave 9 and are marked
as such rather than restated as new.**


Source: a poster built in Pro end to end (`walkthrough/` has no fixture for
this; the piece was SOLSTICE, 900×1260, 87 objects). Everything below cost real
time while making it, and each item says what the evidence was. Ordered by how
much it changes what the tool can finish.

1. **There is no artboard, and the export bbox is content-driven.** A halo ring
   that stuck out past the intended sheet edge silently changed the exported
   dimensions and pushed the composition off-centre — no warning, and the
   mistake is only visible once you compare two exports. A poster tool needs an
   object that means *this rectangle is the page*: it crops the export, it is
   what Fit zooms to, and it is what "centre on the page" resolves against.
   Most of it already exists as `frame`; `frame` simply is not load-bearing.
   **Highest value of anything in this wave.**

2. **No clipping mask.** "Show these rings only above the horizon" has no
   non-destructive answer — the only route is a boolean intersect, which
   consumes the artwork. The renderer already uses `clip-path` internally for
   inside-aligned strokes, so the capability is present and unexposed.

3. **`intersectAll` silently discards holes** — and that is a defect, not a gap.
   It keeps only the largest ring of each set (`biggest(ringSets[0])`), so
   clipping a compound shape through it drops every hole. Nine halo annuli came
   back as filled discs with no error and no toast. Anything with a hole — a
   gear, an O, a ring — loses it. Same family as the P1 faults: wrong answer,
   confident delivery. Cheap to fix, and it needs a suite and a sweep.

4. **Gradient stop alpha is reachable from the data model and not from the UI.**
   `gradSVGDef` interpolates `stop-color` verbatim and `gradStops` keeps
   whatever string is in `color`, so a stop of `rgba(61,107,255,0)` fades to
   transparent **today** — verified by rendering. What blocks it is the editor:
   the stop colour is an `<input type="color">`, which cannot express alpha, so
   no user can produce one. Two jobs, and only the first is required: add an
   opacity slider per stop (and emit `stop-opacity`, which is the cleaner
   route), then decide whether `gradStops` should normalise both spellings. A
   fade to transparent is the most-used move in this kind of artwork; right now
   every soft edge has to be faked by matching a stop to the background colour,
   which breaks the moment anything moves behind it.

5. **Text has no tracking and no leading — ALREADY FILED as a Wave 9 item**
   ("Leading, tracking, letter-spacing"; measured there, not assumed, with the
   note that real kerning pairs cannot be reached and should not be promised).
   Adding evidence only: `SOLSTICE` had to be set letter by letter with
   hand-computed advances. The letterpress module already carries `ls`;
   ordinary text does not.

6. **No blend modes and no blur.** Multiply, screen and overlay are how light
   sits on a landscape; `shadow` is a boolean with no radius, offset or colour.
   Without blur there is no atmospheric haze, and without grain every dark
   gradient bands visibly. `mix-blend-mode` on the shape's group is close to
   free in the renderer; the honest cost is the panel and the export path.

7. **No shared swatches — ALREADY FILED as a Wave 9 item** ("Swatches panel
   with global colours"; the palette enumeration from N+29 is the hard half and
   is already built). Adding evidence only: six hex values repeated across 87
   objects, and a palette change means touching every shape. This is the
   highest-frequency annoyance in the list and Wave 9 already has it.

8. **Repeat is radial only.** `radialRepeat` is good and already rebuilds
   rather than stacking on a count change — the hard part is solved. Grid
   repeat, repeat-along-path and scatter are the same machinery with a
   different layout function.

## Wave 12 — the pattern behind the list

Capability keeps running ahead of reachability, which is the same thing the P1
audit found from the other direction: five features built, covered, swept and
unreachable; a starter gallery four apps registered and none could open; a
statistics engine in the table that no menu advertises (the hint strip lists
the functions but not the operators, and `MOD` and `POWER` are not mentioned at
all). Item 4 above is the purest case — the renderer can already do the thing,
and no user can ask for it.

So the wave to fund is not "more features". It is: make the artboard real,
expose the clip and the stop alpha that the renderer already supports, fix the
one boolean that lies, and give text the two typographic controls it lacks.

---

# P2 — what the P1 audit found and did not finish

Ordered by what unblocks the rest. Full reasoning in `PRO-AUDIT.md`.

1. ~~Reconcile the sweep counts.~~ **Done.** The brief's 56/25/5 were
   OCCURRENCE counts; the file counts are 43/17/3. **43 sweeps can reach Pro,
   not 56.** The suite figures reconcile too: 117/66 excludes
   `hub-quickactions.test.mjs` (added in H5) and `audit-fixes.test.mjs` (names
   the file in a URL string, never opens it). PRO-AUDIT.md §7.

2. **Convert the 68 suites that hardcode `flowcraft-pro.html`** (rule 73). No
   longer a leap of faith: **six of seven hand sabotages made one go red**, so
   they can score and the work is conversion, not rewriting. The method that
   settled it is in PRO-AUDIT.md §7 and takes about a minute per suite — patch
   the file in place in a scratch copy, run the one suite, restore. Do that
   for any suite before converting it, because the seventh sabotage found a
   suite that could not score at all. A session, probably two.

2b. **Measure the lift-versus-assert gap.** `pen-tool.test.mjs` lifts
   `cornerJoinCubic` and `pathCornerCut` and asserts nothing that depends on
   either — neuter both and it stays at 28/0. Six suites reference
   `cornerJoinCubic`; two score it. Every coverage figure in this estate that
   came from grepping a function name is inflated by that difference, and the
   only honest measure is a hand sabotage per name. Worth doing for the twenty
   or so functions the audit calls load-bearing.
   * Two more, narrower: `bg-remove.test.mjs` reads Pro through `FC_PRO` but
     hardcodes `flowcraft-vectorize.js`, and `pro-asset-search.test.mjs`
     hardcodes `flowcraft-icons.js` (rule 123). Those second files have never
     been sabotaged through those suites.

3. **The two remaining pure-JS laps** (rule 163). Pro emits and reads two more
   formats and neither pair has ever been run against the other:
   * document JSON — `saveJSONFile` out, the open path back in;
   * the clipboard payload — `clipPayload` out, `clipParse` back in.
   Same harness shape as `pro-mermaid-roundtrip.test.mjs`. An hour each, and
   the Mermaid one found six defects in eleven inputs.

4. **Execute the PyTorch emitter's output** (rule 133). `copyPyTorch` has never
   been run. Run the emitted `nn.Sequential` over a stub `nn` implementing real
   shape semantics and compare the resulting shape to what `mlSummary` printed
   on screen — two independent computations of the same fact, which is what
   caught Schema. Two things are already visible from the source: `«?»`
   placeholders make an under-specified graph's output unparseable Python, and
   `mlSummary` infers channels-LAST while `nn.Conv2d` takes channels-FIRST.

5. **`parseDims` reads any number in any string.** `mlSummary` falls back to
   `parseDims(s.text)`, so an input node named `ResNet50` is read as a tensor of
   shape `[50]`. Same silent-number class as the two P1 fixed.

6. **Wire `FCStarters.init()` in Poster, Proto and Schema.** Three lines each,
   copied from Pro, but each needs its own `isEmpty` (Poster `doc.items`, Proto
   `doc.screens`, Schema its table list) and its own answer to "does this app
   restore asynchronously?" — Pro needed a `fc-ready` event for exactly that
   reason. Not mine this session; the fault is written up in PRO-AUDIT.md §5.

7. **Data registers no starters at all**, and the Hub links
   `flowcraft-data.html?starter=sample`. That card is dead until Data grows a
   `FCStarters.register("data", …)`.

8. **A palette entry that reopens the starter gallery.** `FCStarters.open()`
   exists and nothing calls it. One line, and rule 144's insurance: an
   onboarding surface may link to something, but a person past their first
   minute should still be able to reach it.

## P2 — decisions, not tasks (raised, not acted on)

* **Two Mermaid emitters in Pro, both reachable, disagreeing** — Pro's own
  `copyMermaid` and `FCShareOut.toMermaid` via `window.FC_GRAPH`. Different
  header, different ids, every node a rectangle on one side, labels truncated to
  the first line. The one with a suite is the lossy one. Reaches
  `flowcraft-cloud-ui.js` and three other apps, so it needs the owner's say-so
  (rule 106). Two options costed in PRO-AUDIT.md §3: enrich `FC_GRAPH` and teach
  `toMermaid` brackets (half a session, changes every app's output), or drop the
  palette's text-format items for apps that have their own (ten minutes, Proto
  and Schema lose DOT).

* **A third `pearson` and a second `quantile`, in Pro** (rules 53, 117, 124).
  Contracts differ from Data's: n>=2 returning `NaN` vs n>=3 returning `null`;
  sorts internally vs requires a pre-sorted array; `0` vs `null` on empty. Rule
  124 says cost the real fix out loud on the third appearance — a small shared
  contract block inlined by `sync-inline.mjs` exactly as the engines are,
  holding `pearson`, `quantile`, `sampleStd` and `linreg` with one documented
  answer per edge case. About a session, three apps and their suites. The
  alternative is a fourth agreement assertion, which is the move rule 124 says
  to stop reaching for by reflex.

* **Restructuring Pro's 1.43 MB.** Not proposed. If it is ever wanted, the
  measured shape is: 656 top-level functions, of which the table/statistics
  band (~25 functions, `colIdx` through `boxStats`) and the diagram-interchange
  band (~10, the Mermaid pair plus `FC_GRAPH` and `copyPyTorch`) are the two
  that are genuinely separable — they touch `state` and `toast` and almost
  nothing else, and both now have suites that lift them as a band rather than
  by name, so a move would be checkable. The geometry and raster families are
  not separable at any price I can see: they share `view`, `sel`, `state` and
  forty helpers. Cost of the two extractable bands: a session each, plus
  `sync-inline.mjs` work, plus re-anchoring every sweep that points into them
  (rule 149).

## P2 — two documented sweep survivors, so they are not re-investigated

`_sabotage-pro-audit.mjs` sits at 59/61. Both survivors were measured as
differences no input can reach (rules 27, 93, 151):

* the whole-column range's `lastRow` has no `+1`, and adding one changes
  nothing because `expandRange` clamps to the real table — **0 of 720**
  table/range/function combinations differ;
* the "unresolved call" guard in `evalCell` produces `#ERR`, and removing it
  produces `#ERR` by another route — **0 of 8** unresolvable expressions differ.

Rule 151 says each redundant guard is a claim the next reader has to verify.
Both lines could go; neither was deleted in P1.


Two rules used for the ordering:

1. **Foundations before the things that stand on them.** A pattern brush is a
   width-profile engine with a stamp on it; a spine blend needs a path worth
   attaching to. Building the dependents first means building them twice.
2. **Cheap and certain before expensive and speculative.** Five of the reported
   bugs turned out to have a located cause; those are hours, not sessions, and
   they are in the way of daily use.

Each item carries an estimate of the form **[size · confidence]** where size is
S/M/L/XL and confidence is how sure the plan is, not how sure the bug is.
**Neither field is priority** — `[M · high]` means "medium job, clear plan", and
it has already been misread as "high priority" once.

**Not every item here is in the spec.** 5.5, 6.4, 6.5, 6.6 and 6.7 came from an
Illustrator-parity wish-list in an older `HANDOFF.md`. They are marked; check
before building one ahead of something that was actually asked for.

---

# DONE N+74: oriented frames

Shipped. `refitPathBox` fits the box twice and takes the minimum-area one when
it beats the axis-aligned one by a factor of `ORIENT_MAX_AREA = 0.80`. See
START-HERE.md for the threshold measurement and RULES.md 81-86.

# NEXT: raise pathLocalBBox's curve sampler from 16 steps

COSTED, not done, because it moves every bound in `rings-frame-fit`.

`pathLocalBBox` samples each curve segment at `k/16` and fits the box to those
samples, so the true extremum can fall between two of them. Measured on
`path-box-fit`'s `curvedLoose` fixture, holding everything else fixed and
changing only that count:

    sampler steps    16       64      256
    overhang       0.3381   0.0116   0.0000 px

It converges, so it is resolution and not error. Orientation did not cause it
— the upright twin `curvedUpright` carries 0.114px — but an oriented frame is
up to 3.5x smaller and hides it that much less well. N+73 got the frame
residual to 0.0057px, so 0.338px is the worst number in this area now.

The change is one token. What makes it a separate job:

* `rings-frame-fit`'s `TIGHT = 0.02` and the 0.3px ring bound were both
  measured against the 16-step sampler and will move.
* `path-box-fit` bounds the oriented hug at 0.50px and the upright one at
  0.25px for the same reason.
* Cost is 4x on a sample loop that runs at drag END, not per frame
  (`flowcraft-pro.html:6864`), so the runtime case is probably easy — but
  MEASURE it rather than assuming, on a document with many curved paths.

Do the bounds second: change the sampler, re-measure each bound, and say which
moved and by how much. Do not tighten a bound to the new number without
checking the sabotage it guards still fails against it (rule 71).

# NEXT: the hit-test for ELLIPSES and RECTANGLES

N+73 fixed it for paths only. An ellipse's bbox corners are the same defect —
a click in the corner of its frame selects it — but its outline is built by
`shapePath` as MARKUP rather than as a `d`, so the hit area cannot be built the
same way. The mask work in N+73b is the precedent: `alignRegion` already takes
either a `d` or a markup blob and does the right thing with each, so the hit
area can follow the same shape. **[S · high]**

# NEXT: the dead flat-outline guard in `refitPathBox`

`W = s.w * rx`, so `W > 0.5` already implies `rx > 1e-6`; nothing can pass the
degenerate check and be stopped by the flat one. Rule 42. It is untestable by
construction and survives `_sabotage-frame-fit` on purpose. Either remove it or
give it a reachable case — a product call, not a test one. **[S · high]**

# DONE IN N+73b: outside stroke alignment

`STROKE_ALIGNS` is now `["center", "inside", "outside"]`. Outside doubles the
width like inside and subtracts the opposite half: inside clips to the outline,
outside MASKS it out. The element is split so the mask does not eat the fill,
which is exactly the blocker N+60 named. Masked rather than clipped because a
clip cannot say "everything except this", and the primitive branch has markup
rather than a `d`. Not painted under the fill, because that is only exact for
opaque fills.

# DONE IN N+73: the frame is re-fitted to the geometry

`ringsToPathShape` now calls `refitPathBox` after the rounding. The rounding
is `makeShape`'s and stays; the error was 0.937px, not 0.5, because
`mergeStraddledCorners` and `fitHandles` both move geometry outside a box
computed from the raw rings. Residual 0.0057px. Blast radius measured before
editing: 0 of 144 suites — nothing pinned a `ringsToPathShape` result's x or y.

# DONE IN N+73: the hit-test follows the path

A diagonal path picked on 51.9% of its frame that it does not fill — 5,291 of
10,201 sampled points, the furthest 103px clear of the outline. Paths now take
their hit area from `pathD(s)`, filled and stroked transparent at twice the
grab pad. Non-paths keep the rect: an ellipse's bbox corners are the same
defect through `shapePath`, and that is a separate item nobody has asked for
yet.

# DONE IN N+72: Seam cracks — TWO decisions on one shared boundary

**Reported from a browser on a cropped fan** — "I think there are still some
small gaps in white?" — and they were real geometry, not antialiasing: 2,040
uncovered points at 0.25px, median 0.038px, worst 0.650px at the hub.

**There were two causes, one behind the other, and N+71 found only the first.**
`buildArrangement` hands each region out as a chain of shared NODE OBJECTS, so
two neighbouring regions genuinely share their boundary — and then
`ringsToPathShape` judged it twice:

1. `rdp` ran over a whole region's ring, so the same chain of nodes reached from
   two different rings kept a different subset each time.
2. `mergeStraddledCorners` then replaced a run of close samples with one vertex
   recovered from the run's NEIGHBOURS, which differ region by region. A run
   that swallowed a crossing moved the very node both regions relied on.

Fixing only (1) is what N+71 attempted and reverted, and it reproduces exactly:

```
spokes                    3      5      8     12
shipped                 114    138    270    368
chain-wise only           0   1008      0   2148   <- N+71 saw 0 / 890 / 0 / 1896
chain-wise + boundary     0      0      0      0
```

The count did not move with the tolerance because the simplifier was no longer
what was doing the damage (rule 66). **Nothing was "dropping the regions"** —
measured, the shipped build produces 157 faces and 157 shapes across the four
scenes with zero dropped and zero area lost.

**FIXED** by simplifying each CHAIN between crossings once in a canonical
orientation, and by stopping straddled runs at a crossing — with N+69's corner
put back by MARKING the cluster rather than moving it. Anchors 196/576/284/766
against 225/388/258/502; turning simplification off, the ruled-out shortcut,
costs 3,290 where the tolerance gives 188.

The reproduction is now `tests/seam-crack.test.mjs`, in the gate, with its own
sweep. Its two fixture traps are still worth not re-paying: filtering faces by a
minimum area before sampling makes the discarded regions read as cracks (8,689
phantom points), and sampling the whole bounding box counts the empty air beside
overhanging spokes (101,809). Sample INSIDE the background.

## Left open by it, and both are cheap

**A fixture that reaches the collapsed-run corner mark.** `_sabotage-knife-corner`
went 19/21 -> 18/25 because `emit` now covers the wedge tip the X-recovery mark
used to cover — rule 42, two mechanisms answering one question. Both branches are
reachable, so this wants a fixture, not a deletion. **[S · high]**

**Should Crop refuse a piece below some area?** A region that used to be
straightened out of existence now survives as real, selectable, sub-pixel
geometry — 4 pieces under 1 sq px at 5 spokes, 0 at 3, 8 and 12. Zero husks, so
the reported N+70 fault stays fixed. `SB_MIN_FACE_AREA = 1` already exists if the
answer is yes. **A product call, deliberately not made. [S · high]**

**A generated fixture for the canonical chain orientation.** It only bites on an
rdp tie and the fan never produces one, so the sabotage survives (rule 67 says
generate the inputs when they are cheap). **[S · medium]**

# DONE IN N+70: Crop

Built. `cropToTop` intersects each selected shape with the topmost, keeps each
shape's own style, deletes shapes that fall entirely outside, and consumes the
crop shape. The two Shape Builder items listed here went in with it: degenerate
faces are no longer offered (`SB_MIN_FACE_AREA`), and entering the tool now says
how many regions it found.

Left undone deliberately: no keyboard shortcut. The boolean row has none either,
and inventing one for a destructive command without being asked is the kind of
thing this file warns about at the top.

---

## Wave 0 — browser verification — RETURNED, 3 of 4 fixed

The pass was done and four defects came back. Three are fixed; the
fourth is a feature and moved to 2.2. Suite now at **77 suites, 0 failures**.

- **0.A ✅ `C` doesn't work after Outline Stroke.** Outlining a *filled* shape
  leaves body+ring grouped and selects both, so `sel.size === 2` and both
  `cornerToolToggle` and `Shift+C` resolved to null — one silently, one while
  toasting "drag the diamonds" for widgets that only render at `sel.size === 1`.
  New `soleEditTarget()` resolves a single-group selection with exactly one path
  member to that member. Worked on stroke-only shapes all along, which is why it
  read as intermittent.
- **0.B ✅ Lettering Shuffle does nothing.** The seed plumbing was correct; six
  of the nine presets simply contain no randomness, so the reroll re-rendered an
  identical picture. Only **graffiti, stencil and clay** respond. Each preset now
  declares `seeded`, verified by measurement, and the button is disabled with an
  honest tooltip on the other six.
- **0.C ⚠️ `Ctrl+D` moves instead of duplicating — NOT REPRODUCED.** The source
  is correct at every layer (see HANDOFF). Rather than patch blind, Pro now
  claims plain Ctrl/⌘+D in the **capture phase**, where — being a classic inline
  script against a deferred module — it always fires first and no module can
  intercept Duplicate. **Still wanted: does it fail on a freshly drawn shape, or
  only after a drag? Served or `file://`?**
- **0.D → moved to 2.2.** "Double-click a path shape overlaps with connector
  points." This is the connector-attachment-mode request, not a patch.

### Still unverified from the original protocol

These were never reported back and are still the gate on Wave 4:

- **0.2 ✅ The 16 drag kinds** after the render-coalescing rewire — VERIFIED.
- **0.3 ✅ Save / reload / export cycle** — VERIFIED. `letterFx`, `blendOf`,
  `radialOf`, `grp`, `subpaths` and `corners` all survive a save.
  > **These two were the gate on Wave 4. It is lifted.**
- **0.4 Floating panels** — whether a floated panel's controls still work.
- **0.1 The lettering effect on screen**, now including the newly disabled
  Shuffle button on the six deterministic styles.

> ~~Do 0.2 and 0.3 before Wave 2.~~ Both verified. Wave 4 is unblocked.

---

## Wave 1 — shortcut and input bugs — ✅ DONE

All six addressed; five fixed, one reclassified. 17 new assertions in
`tests/shortcut-fixes.test.mjs` plus a rewritten `modifier-paths.test.mjs`
section. Suite at **72 suites, 0 failures**.

- **1.1 ✅ `Ctrl+D` duplicates again.** Transform Again moved to **`Ctrl+Alt+D`**
  rather than gating it on `_last.duplicated` — gating would have made one key
  mean one of two things depending on what you dragged last, which is a worse
  bug than the one being fixed. `Ctrl+Shift+D` is still step-and-repeat.
  > The existing test asserted the *old* behaviour as the specification, which
  > is why an earlier fix aimed at this survived. Rewritten to the new contract
  > and watched failing against the original.
- **1.2 ✅ `Ctrl+V` prefers the newest copy.** `copySel` now also writes a tagged
  payload to the system clipboard, so both copies live in one place and newest
  wins in both directions — no priority rule needed. The paste handler checks
  for the tag before the image branch. Cross-tab and across-reload pasting come
  free. Selections over ~900KB stay in-page rather than pushing megabytes
  through the clipboard.
- **1.3 ✅ `Ctrl+S` saves; `Ctrl+Shift+S` downloads a copy.** The cloud module
  claims only the unshifted key and sets `window.fcCloudSave`; Pro's branch
  downloads on Shift, or on a plain `Ctrl+S` when there is no cloud module at
  all (file:// and offline still save).
- **1.4 ✅ Group rotation handle.** Drawn on the group box, rotating about the
  combined centre. Each member orbits the centre *and* turns by the same angle,
  or the arrangement shears. Shift for 15° steps. **Feel is unverified.**
- **1.5 ✅ Group bbox fits rotated members.** `shapeCorners` / `shapesBBox` added
  and shared by the overlay, the group-scale drag *and* `bbox()` — the exporter
  had this arithmetic right all along and the overlay had its own wrong copy.
  The scale drag now anchors on the corner that is actually drawn.
- **1.6 ✅ CLOSED — no defect.** Confirmed from use that `Alt+drag` duplicates.
  **Closed on the user's say-so, not on a reproduced failure**: the group case
  was never seen failing here and two audits found nothing wrong with the path.
  If it resurfaces, the leading suspect is still a press landing on one of the
  four corner handles of the group box, which scales (now a centred scale —
  1.6a) rather than duplicating. The original note follows.
- **1.6 (original note) — the window manager is innocent.** Confirmed from use:
  **`Alt+drag` DOES duplicate a single shape.** That kills the standing excuse
  — GNOME/KDE are not eating the modifier before the page sees it — so if the
  group case still fails it is a defect in Pro, not in the desktop.
  > **A second audit of the group path found nothing wrong.** Clicking a member
  > selects every shape sharing its `grp`; the Alt branch clones all of them,
  > remaps `grp` through `gmap` so the copy is a NEW group, and runs
  > `carryGroupNames`. The group's dashed box is `pointer-events="none"` and
  > cannot intercept the press.
  > **One hazard IS real, and would read as intermittent:** the `data-gsc`
  > (group scale) and `data-grot` (group rotate) branches run BEFORE the shape
  > branch and **ignore `altKey` completely**, as do the single-shape `data-h`
  > resize handles. `Alt`+drag starting on a corner handle scales; it does not
  > duplicate. See 1.6a.
  > **The one thing still needed: does `Alt+drag` duplicate a GROUP?** If not,
  > the exact click sequence — which shape, where on it.
- **1.6a ✅ DONE — `Alt` on a resize handle means resize-from-centre.** Both the
  single-shape `resize` handles and the group `gscale` corners. `Shift+Alt`
  stays proportional AND centred (the proportional block leaves a common `k`;
  mirroring turns it into a common `2k-1`). `tests/resize-centre.test.mjs`, 15
  assertions, all 15 sabotages caught. **Suite at 92 suites, 0 fails.**
  > **It does NOT make `Alt`+drag on a handle duplicate.** If the group report
  > turns out to be someone grabbing a corner handle, this does not fix it — it
  > makes the collision *visible and useful* instead of silent, which is the
  > part that was actually wrong.
  > **The centred group scale doubles the factor.** Centre-anchored, the far
  > corner moves out at the same time, so the box grows by twice the pointer's
  > travel; without the doubling the selection creeps away from the cursor.
  > **Found on the way:** `group-scale.test.mjs` lifted the `gscale` branch and
  > called it without an `e` argument, because the branch had never read one.
  > It now passes `{altKey:false}` and asserts the corner anchor explicitly.
- **1.6b — any resize widens a shape narrower than 12px. PRE-EXISTING, found by
  a 1.6a test, NOT introduced by it.** `if (W < 12){ … W = 12; }` in the resize
  branch is unconditional, so dragging an 8px-wide shape's SOUTH handle also
  widens it to 12. Deliberately left alone: it is old behaviour, changing it is
  a separate decision, and the 1.6a test measures Alt as a difference against
  the same drag without Alt so it neither depends on the quirk nor hides it.
  **[S · low]**
- **1.6a (original note, superseded)** Alt is currently ignored on every resize and
  group-scale handle. Illustrator uses it there for "scale about the centre",
  which is the SAME concept 4c.2 just built for `drawNew` — `drawDragBox`'s
  `fromCentre` composing with `constrain` is the pattern to copy, with the
  fixed anchor moving from the opposite corner to the box centre. It also gives
  Alt a defined meaning on handles instead of silently doing nothing, which is
  what makes the collision above read as a bug. **[S · high]**
- **1.6 (original note, superseded) — no defect found.** The code path is correct:
  clicking a member selects the whole group, and the Alt branch clones every
  selected item. **Please check whether `Alt+drag` duplicates a SINGLE shape for
  you.** If that fails too, the window manager is eating `Alt+drag` before the
  page sees it — standard on GNOME/KDE, where it moves windows. If so the fix is
  a second modifier, not a code change. If single works and group doesn't, that
  is a real bug and I need the exact click sequence.

## Wave 2 — the type-identity problem — ✅ DONE

- **2.1 ✅ DONE — double-click clash resolved, AND the corner tool now works on
  path anchors.** `C` rounds, `Shift+C` edits anchors, every shape has both.
  Reuses the primitives' storage, drag and widget code via `pathCornerSub` /
  `pathCornerOK`; `pathD` emits the fillet. Limits, both tested: holes keep
  sharp corners (one shared index space), and anchors between curves get no
  widget. Reverses the old `C`-on-a-slice behaviour deliberately.
- **2.1 (original note, superseded)**
  Double-click now edits **text on every shape type**. It used to branch on
  type: a `path` went into node editing, and the label was supposedly reachable
  by double-clicking a second time — which never worked, because entering node
  editing lays anchor handles over the shape and the second click lands on an
  anchor and toggles its smoothness. That is both reported symptoms at once, and
  it is why a blend behaved two ways along its length: the ends are primitives,
  the in-betweens are paths.
  > The principle used, worth keeping for the rest of 2.1: **give an ambiguous
  > gesture to the capability that has no alternative.** Node editing is a tool
  > with two keys (`C`, `Shift+C`) and a panel button; text editing had no other
  > way in at all.
  >
  > **Still open, and now REPORTED FROM USE with screenshots:** the corner widget
  > on path anchors. `C` on a triangle draws three diamonds; `C` on a blend
  > result opens anchor editing. `CORNERABLE_TYPES` lists nineteen primitives
  > and `type:"path"` is not among them, so blend steps, boolean results and
  > Create Outlines output can never take a corner widget. The capability rule
  > says `C` should mean corners everywhere — anchor editing has `Shift+C` and a
  > panel button, corner rounding on a path has no other way in. That makes this
  > **Live Corners on path anchors**, a follow-on to 4.1. Two things to decide
  > first: which anchors earn a widget (a blend result has dozens, and a diamond
  > on each would be unusable), and whether the visible anchor CLUSTERS in the
  > screenshots are an `rdp`/`fitHandles` defect worth measuring on its own.
  > **[M–L · medium]**
  >
  > Also still open: the reported *"double-click a
  > basic shape opens text mode but can't edit text"* — no cause found in the
  > code; needs a browser and the exact shape type.
  >
  > **Also still unchecked:** whether slices and rectangular grids behave the
  > same way. They produce the same class of result, so they probably do.
- **2.2 ✅ DONE — connector ports are a switch.** Toolbar link button or `L`,
  persisted. Off means the whole hover block stands down — no ports, no link
  band, no dashed outline — leaving the outline to anchor editing. Existing
  connectors, their handles and `Tab` quick-add are untouched.
  > **Defaults ON, against the sketch below.** Hover-to-link is how connectors
  > are discovered; defaulting off removes the feature for everyone to fix it
  > for anchor editing. The switch is persisted, so turning it off is a one-time
  > act and reaches the same end state. One line to flip if that's wrong.
- **2.2 (original sketch, superseded)** Re-reported in the Wave 0 return as *"double-click a path
  shape; overlap with connector points"*: on a path, the connector ports sit
  under the same pixels the double-click and the anchor overlay want, so the
  gestures fight. The double-click half of 2.1 resolved which ACTION wins; it
  did nothing about the ports being in the way, which is the actual complaint. A
  mode — ports hidden until armed, the way the knife and Shape Builder arm — is
  the fix, following `armShapeTool` / `pendingShape`. **[M · medium]**
- **2.3 ✅ Radial repeat: choose the anchor.** Nine points on the selection box,
  and the X/Y nudge composes on top rather than being replaced — pick the edge,
  then offset from it. The drag preview uses the same arithmetic as the commit,
  so the ghosts land where the copies will. Panel labels renamed *Pivot at* and
  *Nudge X/Y*.

## Wave 2b — commands on grouped selections — ✅ DONE (all six)

The report *"Ctrl+Alt+O, Ctrl+Alt+B and the booleans don't work on flattened
shapes"* resolved into four defects, three of them silent. Suite at **77 suites,
0 failures**; new `tests/group-commands.test.mjs`, 22 assertions, 10 watched
failing against the previous build.

- **2b.1 ✅ Booleans degenerated to Union on a one-group selection.**
  `operandsOf` folds a `grp` into one operand, which is correct only when the
  group is one operand among others. With a single operand, Intersect, Subtract
  and Exclude all reduce to `m[0]` — Union. Measured: intersect of two grouped
  circles returned 18173 where loose circles give 4410. `fillEnclosed` shared
  the call, so *Fill areas* on the grouped body+ring that Outline Stroke leaves
  behind returned a solid slab. Falls back to one operand per shape when
  grouping can't yield two. Union is provably unchanged, and that is asserted.
- **2b.2 ✅ One unpathable member removed the whole Combine + Blend section.**
  The gate wanted *every* shape pathable, so a group containing a caption lost
  nine buttons at once. Now gated on the combinable subset, with a panel line
  naming what's excluded. Geometry commands get the subset; Outline stroke,
  Create outlines and Swap F/S keep the full selection.
- **2b.3 ✅ Blend aborted over one member with no outline.** Skips and reports
  instead, refusing only when fewer than two ends survive. Still filters before
  any mutation, so a refusal leaves the document byte-identical.
- **2b.4 ✅ Outline Stroke dissolved the group.** `ringsToPathShape` copies
  appearance keys only and the stroke-only branch replaces the shape in place,
  so members came back with no `grp`. One line; the filled branch was always
  right, which is why it read as intermittent.
- **2b.5 ✅ Three copies of the non-pathable type list, two of them stale.**
  `toEditablePath`, the panel's `pathable` and the knife's `cuttable` — neither
  of the latter two knew about `svggroup`. One `nonPathType(t)` now, with a test
  that no second copy of the literal survives in the page.
- **2b.6 ✅ DONE — a group is one blend end.** Two groups of two went from 15
  steps across 3 blends (two of them self-blends) to one run of 5.
  `FCBlend.pairPolys` already handled multi-contour ends, so nothing in the
  engine changed. Ends keep their own groups so the blend can be re-run — the
  first version merged them and the second press chained through members again.
- **2b.6 (original note, superseded)** `blendShapes` ignores
  `grp`, so two groups of two give 15 steps from 3 blends (`1->2`, `2->3`,
  `3->4`) — two of them blending a group into itself. The gesture means
  group-outline → group-outline. Needs each group's members concatenated into
  one multi-polygon end, which `FCBlend`'s correspondence has never been asked
  to pair against another multi-polygon. **Design before coding, and wants a
  browser to judge.** **[M · medium]**

## Wave 3 — wiring, not building — CLOSED, 5 of 5

21 new assertions in `tests/wave3-wiring.test.mjs`. Suite at **73 suites, 0
failures**.

- **3.1 ✅ DONE — Vectorize in Pro.** `#vecOverlay`, built on Pro's own modal
  convention (Pro has no `<dialog>` elements, so Poster's markup could not be
  copied). Colours / smoothness / noise sliders, curved-vs-polygon toggle, live
  preview, and two outputs: grouped editable paths, or one baked SVG shape.
  Reachable from the image context menu and the Format panel.
  `tests/vectorize-ui.test.mjs`, 17 assertions.
  > **Three departures from Poster, all deliberate.** The result takes the
  > source image's exact box rather than Poster's +24px offset, because a
  > shape's position in a diagram means something. It is inserted directly
  > ABOVE the image rather than on top of the document — the rule 3.2 settled
  > on, because landing on top silently reorders the drawing. And the image is
  > kept, not consumed.
  >
  > **Browser report (N+16): "more than two colours and it can no longer create
  > a full image".** True, and badly. Rasterising the output against the source
  > — the only metric that can see it — coverage on a noisy photograph fell
  > from 60% at 2 colours to **12% at 24**. Each level was traced from its OWN
  > pixels, so a shared edge was simplified twice independently and a hairline
  > of nothing opened along every border. A flat logo and a smooth gradient
  > were unaffected, which is why it only ever showed on photographs.
  > **Level k's mask is now k UNION everything painted after it** — nested, so
  > a gap is not representable. 100% coverage at every colour count.
  > **Stacked darkest-first, and that is measured:** at 16 levels, mean colour
  > error 31 darkest-first, 51 lightest-first, 64 by area, all at identical
  > coverage. Do not tidy that sort into one by area.
  > **Illustrator's model added:** Black & white (threshold), Grayscale (N
  > tones), Colour; plus Corners (sharp vertices keep zero-length handles
  > instead of rounding into blobs) and Ignore white. The one count slider
  > relabels itself per mode rather than the panel growing two inert sliders.
  > **A modal guard came out of this** (`modalKeyGuard`): canvas shortcuts were
  > only ever blocked under the equation and Mermaid modals by accident, because
  > those open with focus in a textarea. Now a capture listener.
- **3.2 ✅ Flatten to image.** Right-click → *Flatten to image*. Renders at 2x,
  keeps the selection's own bounding box so nothing jumps, and inserts at the
  selection's z-position rather than on top. One-way, and the toast says so.
- **3.3 ✅ Fill enclosed areas.** *Fill areas* in the Combine shapes panel.
  Even-odd across the operands, so concentric outlines become a real ring —
  measured, not asserted: the centre samples as a hole and union is run as a
  control to prove the test discriminates. Takes the fill from the topmost
  shape, falling back to its **stroke** colour, since an unfilled outline has no
  fill to inherit and the stroke is the only colour on screen.
  > This is deliberately not the same button as Exclude. Exclude inherits the
  > appearance, so on stroke-only outlines it returns something that looks
  > identical to the input. The missing thing was always the fill.
- **3.4 ✅ SVG export for Illustrator.** Contiguous groups wrap in
  `<g id="…">`; a new **Copy as SVG** menu item writes the source as *text*,
  which is what Illustrator, Figma and Inkscape paste as editable vectors (an
  `image/svg+xml` blob is not).
  > **A hazard found while building it:** a group's members are not necessarily
  > contiguous in the stack — group two shapes, then send a third between them.
  > Wrapping such a group lifts its members together and silently changes what
  > covers what, so the exported file stops matching the canvas. Non-contiguous
  > groups are therefore left flat. A missing group is a much smaller failure
  > than an export that looks wrong.
  > Pro has no named layers, so the ids are group ids. Illustrator will show
  > them as named groups, not as layers — the original request said layers, and
  > that would need a layer model in Pro first.
- **3.5 ✅ DONE — Effects in Pro.** Glow (with a neon stack), inner bevel
  (raised / engraved), procedural pattern fills (dots, lines, grid, crosshatch,
  chevron, checker) and image-texture fills. New Effects section in the Format
  panel. `tests/shape-effects.test.mjs`, 23 assertions.
  > **Re-implemented, not ported.** Poster composites HTML and builds these out
  > of CSS `filter:` and `mix-blend-mode`. Pro draws SVG, where CSS filters do
  > not apply at all — and, worse, would have vanished from the SVG export (3.4)
  > while still showing on screen. These are SVG `<filter>` and `<pattern>`
  > chains, so they travel with the exported file.
  > **One filter per shape, not one per effect.** SVG honours a single `filter`
  > attribute, so a shape with a shadow *and* a glow needs both in one chain or
  > the second silently does nothing. The shared `#shadowF` is now built per
  > shape by `fxFilterMarkup`.
  > **Not ported, and deliberately:** duotone, mosaic, curves, chromatic split
  > and halftone. All are pixel operations on photographs; Pro's shapes are
  > vectors and most of them have no meaning there.

## Wave 4 — the drawing foundations, in dependency order

This is the order the rest of the vector work depends on. Do not reorder.

- **4.1 ✅ DONE — Pen tool (`P`).** Click places a corner anchor, click-drag
  pulls a symmetric handle, `Alt` mid-drag breaks it, `Shift` constrains to 45°,
  clicking the first anchor closes and the last finishes open, `Enter`/`Esc`
  finish, `Backspace` drops the last anchor. Rubber-band preview included. New
  `tests/pen-tool.test.mjs`, 28 assertions; suite at **81 suites, 0 failures**.
  **Nothing about it has been seen on a screen.**
  > **Two decisions that were not forced by the spec.**
  > *Finishing leaves pen mode* — it has to, because pen mode claims
  > `pointerdown`, so the anchors it hands over would not be draggable. The cost
  > is one `P` press per path when drawing several in a row, and that is the
  > first thing to reconsider if it grates.
  > *Esc keeps the path* rather than discarding it, unlike the knife's first
  > Esc. The path is one undo step so `Ctrl+Z` covers the other reading, and
  > ten placed anchors lost to a reflex keypress are recoverable by nothing.
  - **Bounding box suppressed on Line and Path** — the dashed rectangle only.
    The eight resize handles and the rotation handle stay, on the same box, so
    the extent is still readable and nothing that could be scaled before can't
    be now. Two exceptions: a multi-selection (the member rect is the only sign
    a shape is picked) and a locked shape (it draws no handles either).
    `selFrameVisible(s, n)` is the whole rule, and it is one line to revert.
  - *Live Corners* on path anchors was already done in Wave 2.1, ahead of this.
  - **4.1a — the next increment. NOT BUILT.** Four things, all pen work, all
    cheap next to Wave 5, and all of them things you would hit within a minute
    of actually drawing — which has not happened yet. **Do a browser pass
    first**, because two of the four are trade-offs rather than gaps and the
    right answer depends on how the tool feels in the hand.

    Found by auditing the pen against the original spec rather than against
    this file. The first three were in the source list and were lost when it
    was paraphrased into Wave 4 — they are not new scope. **[M · high]**

    - **`straight` vs `curve` anchor mode.** The spec wants a mode toggle where
      click-to-click placement *automatically fits smooth Béziers through the
      nodes*, rather than every click producing a corner. This is the largest
      single miss in the whole source list: a whole interaction mode, not a
      detail. The geometry is already there — `FCBool.fitHandles` does exactly
      this fitting for `ringsToPathShape`, and `mergeStraddledCorners` already
      knows which vertices should stay sharp. What is missing is the mode, its
      indicator, and a decision about whether the toggle is modal (a button) or
      momentary (a held modifier). **Modal is probably right** — a held key
      would collide with `Alt` and `Shift`, which the pen has already spent.
    - **Direct segment bending.** "Dragging directly on a curve segment
      reshapes handles dynamically." **This is not an addition, it is a
      conflict**, and that is the reason it needs thought rather than an
      afternoon. Dragging a segment *already* means something: `splitSegment`
      inserts an anchor there, via the `wp-add` circles, and that is a good
      gesture people will already be using. One of the two has to move. Options,
      worst to best guess: put insert-anchor on `Alt`-drag (but `Alt` is taken
      mid-drag by break-handle, so only outside a drag); put bending on
      `Ctrl`-drag; or make bending the default on the segment BODY and keep
      insert on the `wp-add` dot, which is a distinct hit target already.
      **The third is the only one that costs no existing gesture** and is where
      to start.
    - **Single-click point conversion.** The spec says clicking a node toggles
      it sharp/smooth; ours is `toggleAnchorSmooth` on DOUBLE-click. Trivial to
      change and deliberately not changed yet, because single-click currently
      means "select this anchor" and losing that would cost more than the
      double-click costs. **Only worth doing if the browser pass says the
      double-click is hard to discover.**
    - **Extending an open path, and joining two.** Every `P` starts a fresh
      path. **4.3 made this materially more valuable than it was** — the knife
      now produces open paths all the time, so having no way to rejoin them is
      a visible hole rather than a theoretical one.
- **4.2 ✅ DONE — Variable width profile engine.** `offsetPolyFn(P, dFn, closed)`
  offsets by a distance that varies along the path; five presets (uniform, oval,
  wedge, diamond, taper) picked from a row on both stroke panels; renders as a
  filled outline because SVG has no variable stroke.
  `tests/width-profile.test.mjs`, 25 assertions. **Suite at 84 suites, 0 fails.**
  > **`offsetPolyXY` was NOT replaced.** The old edge-intersection offsetter
  > cannot vary the distance along an edge — an edge offset by different amounts
  > at its two ends is no longer parallel to the original and the method stops
  > applying — so `offsetPolyFn` offsets each VERTEX along its mitred normal
  > instead. They are kept separate deliberately: a uniform profile is refused
  > by `widthProfileOn`, so Outline Stroke and everything downstream of it are
  > byte-identical to before. Routing uniform strokes through the outline would
  > have swapped a real SVG stroke — joins, caps, dash array — for a polygon
  > approximation, and **dashes would have silently stopped working**.
  > **Widths are multipliers of `strokeW`, not pixels**, so the width slider
  > still means something once a profile is on.
  - **4.2a ✅ DONE — custom width points.** A "Custom points…" entry on the
    profile picker plus a per-point editor (position along the path, width
    multiplier, add, remove). `tests/width-points.test.mjs`, 34 assertions, all
    15 sabotages caught. **Suite at 89 suites, 0 fails.**
    > **Re-read against the source, the item was cheaper than this file said.**
    > Spec item 3 asks to "support … custom width points [{t, scale}]" — it
    > does NOT ask for a canvas drag, which was this file's paraphrase and what
    > priced it at [M]. A numeric editor satisfies the spec, is testable
    > without a browser, and does not add a fifth unverified gesture.
    > **A live hazard was fixed first:** the preset handler replaced the whole
    > `widthProfile` object, so picking a preset would have silently destroyed
    > hand-set points. It mutates now, still clears the stops (a preset means
    > "use this shape instead", and leaving them would make the dropdown dead),
    > and reports the loss so the user is told. "None" keeps the points.
    > **Stops stay unsorted** — `widthAt` sorts a copy, measured over 101
    > samples — which is what lets the editor avoid renumbering rows mid-edit.
    > **Adding a point does not change the outline:** the new stop takes the
    > width already there. **Presets are deep-copied**, or editing one shape
    > would reshape every oval in the document.
    > **Not built:** no canvas drag on the outline (now a small follow-on), no
    > curve preview, and the spec's `scale` stays `w` rather than forcing a
    > schema migration for a synonym.
  > **Known gap:** a closed path with a tapering profile pinches to a point at
  > its seam, and the inner-ring collapse machinery `strokeOutlineRings` uses
  > (`resolveInwardOffset` / `ringCollapsed` / `offsetRebounded`) is NOT applied
  > on the variable path. Profiles are aimed at open paths; a heavy profile on a
  > small closed shape may self-intersect. Untested on screen.
  > **This unblocks 5.1 and 6.2.**
- **B4.1 ✅ FIXED — a width profile only appeared once you added a mid-anchor,
  and then it was always a diamond.** Reported from a browser: *"oval doesn't
  apply unless I press Shift+C and then click on the centre, and it is not oval
  but diamond"*. Both halves were ONE bug.
  > `offsetPolyFn` evaluates the width function **once per vertex**, and
  > `subpathRing` subdivides curves but leaves straight runs alone — so a
  > profile's resolution was the path's ANCHOR COUNT. Measured on a straight
  > line with the oval preset: two anchors gave half-widths `[0.4, 0.4]`, a
  > uniform hairline that reads as "nothing happened"; three gave
  > `[0.4, 10, 0.4]` — a linear ramp up and down, i.e. a **diamond, and
  > byte-identical to the diamond preset**. Shift+C plus a click on the centre
  > adds that third anchor, which is why it looked like the fix.
  > `wpResample` inserts points along the polyline before offsetting (2px step,
  > 400-point budget), **keeping every original vertex** — they are the corners,
  > and the offsetter mitres at whatever vertices it is given. Only
  > `variableStrokeRings` uses it; the booleans, knife and everything else still
  > see `subpathRing`'s own output.
  > **The preset TABLE was correct all along** — `WIDTH_PROFILES.oval` is a
  > proper 9-point half-ellipse. Nothing was wrong with the definitions.
  > **The existing 25 assertions never noticed oval and diamond were identical**
  > because they counted points and commands. The new ones measure the rendered
  > half-width at the QUARTER point, where a half-ellipse is at 0.866 of full
  > and a linear ramp at 0.5 — the only place the two profiles differ. 9/9
  > sabotages caught, including one that deletes the call site, which the first
  > round of tests missed because they all called `wpResample` directly.

- **4.3 ✅ DONE — Non-destructive knife on unfilled paths.** `strokeOnlyShape(s)`
  routes a shape whose drawing IS its stroke away from the area operation and
  into a real path split: crossings found against the drawn cut, segments split
  by de Casteljau, pieces left OPEN. `tests/knife-paths.test.mjs`, 37
  assertions. **Suite at 86 suites, 0 fails.**
  > **The split is in the anchor/bezier domain, not on a flattened polygon.**
  > Every original anchor keeps its position, both handles and its
  > corner/smooth flag; the only new anchors are the two at the cut. A
  > flatten→clip→refit version returns an *approximation* that degrades again
  > on every subsequent cut — the distance-to-curve test at 1e-6 is the number
  > that tells the two apart.
  > **A straight segment is split linearly, never by de Casteljau**, or the
  > halves come back collinear but with controls off their anchors and read as
  > CURVES to the corner tool, the anchor editor and `pathLocalBBox` forever
  > after.
  > **A closed ring cut once gives one piece** — the ring re-opened at the cut.
  > Zero pieces would read on screen as the knife doing nothing.
  > **A tapered stroke cut in half gives two tapers**, because a profile is
  > placed by arc position of its own path. Illustrator does the same. **Most
  > likely thing here to be judged wrong on a screen**, and small to change.
  > The `< 3` guard was already fixed; it is now pinned in both directions.
  > Also fixed in passing: the filled branch dropped `grp`, so a cut through a
  > grouped shape silently dissolved the group.
  > **Not attempted: a shape that is filled AND stroked.** It takes the area
  > route, so its stroke follows the new outline and runs down both sides of
  > the cut. Illustrator has the same problem and there is no obvious answer.
- **4.4 ✅ DONE — Eraser (Shift+E).** Drag to rub out, `[` / `]` size the brush,
  a hidden cursor with a ring standing in for it. `tests/eraser.test.mjs`, 22
  assertions, all 20 sabotages caught.
  > **It could NOT reuse applyKnife's area branch**, which is the whole reason
  > this was not free. That branch refuses a buffer landing wholly inside a
  > shape (`real.length < 2`, "that isn't a split") and for an eraser that case
  > is the main event. The filled half subtracts through `combineRingSets` and
  > groups into islands: a dab gives ONE compound shape with a hole, a stripe
  > gives TWO shapes, and containment decides — nothing chooses explicitly.
  > **The stroke-only half IS free**: `knifeSplitShape` with one extra argument.
  > **`strokeBufferPoly` grew `extend` and `round`, both defaulted** so every
  > existing caller is byte-identical. The knife overshoots 8 units so a cut to
  > an edge goes through; an eraser inheriting that rubs out 8px past where the
  > pointer stopped. Square caps would clip corners the round brush never
  > covered.
  > **`combineRingSets` operands are arrays of ring-SETS, not rings.** Getting
  > it wrong deletes the entire shape and reports no error.
  > **Not built:** no pressure, soft edge or partial erase — it removes
  > geometry, so feathering would mean a raster step and belongs in Poster. No
  > panel control and no persisted brush size.

### Wave 4 audit — found by re-reading the ORIGINAL spec, not this file

Three items below were in the source list and were lost when it was paraphrased
into Wave 4. **They are not new scope.** Worth knowing that the paraphrase lost
things at all: anything in Waves 5 and 6 that reads as a one-line summary of a
much longer source paragraph deserves the same re-read before it is built.

- **4.5 ✅ DONE — SVG group ids carry the LAYER NAME.** The exporter has wrapped
  contiguous groups in `<g id="…">` for a long time, so the layer structure
  reached Illustrator correctly — but the id was the internal group id, so
  every layer arrived called `g1731954882119`. `state.groupNames` already held
  the human name for every group a generator makes (pie, table, radial,
  lettering) and was simply never consulted. `tests/svg-layer-names.test.mjs`,
  7 assertions, all 6 sabotages caught.
  > **Names are NOT unique** — two pie charts are both "Pie (5)" — and
  > duplicate ids are invalid XML. That case could not arise while raw gids
  > were used, so it arrived WITH the fix rather than being fixed by it;
  > colliding names now take a numeric suffix.
  > **The id path deliberately does NOT use `escXml`.** escXml handles `& < >`
  > and leaves QUOTES alone, which is no protection for something going inside
  > a quoted attribute. Whitelisting `[\w.-]` is strictly stronger and is where
  > the safety actually comes from.
  > **A plain Ctrl+G group still has no name** — only the four generators set
  > one — so it falls back to the gid. See 4.6.
- **4.6 ✅ DONE — rename a group.** A Group section in the Format panel (Pro has
  no layer list) sets `state.groupNames`, and shows the id the export will
  really emit — `Pie (5)` becomes `Pie_5`, a leading digit gains a `g`, a
  collision takes `_2` — plus a warning when a group's members are not stacked
  together and it will therefore export flat with the name discarded.
  `tests/group-names.test.mjs`, 37 assertions, 34 watched failing against the
  original, 8 sabotages caught. **Suite at 88 suites, 0 fails.**
  > **4.5 credited two generators that were not running.** `state` has no
  > `groupNames` on a fresh document, so the radial and lettering writes —
  > guarded on `if (state.groupNames)` — silently named nothing. Measured: a
  > radial repeat on the app's real state produced no name, the same call on
  > the harness's seeded state produced "Radial (4)". **Every test touching
  > `groupNames` seeded `groupNames:{}`**, so a green suite proved nothing.
  > Three of those harnesses have had the seed removed. Everything writes
  > through `groupNames()` now; the exporter's read stays non-creating.
  > **The clipboard export had drifted from the file export.**
  > `exportSelectionSVGString` never called `groupedShapeMarkup`, so copying a
  > selection lost every group while saving the same document kept them — and
  > the clipboard is the path spec item 9 names for Illustrator.
  > **The id rule was split out, not duplicated.** `contiguousGroups` /
  > `svgGroupIdBase` / `exportGroupIds` are shared by the exporter and the
  > panel preview; `groupedShapeMarkup`'s output is pinned character-for-
  > character. A second copy would drift in two silent ways, one of which is
  > the uniqueness suffix — the case a hand-written preview always forgets.
  > **Names survive Alt+drag, Ctrl+D and paste** via one `carryGroupNames`.
  > **Not built:** no Ungroup button in the section, no auto-name for a plain
  > Ctrl+G group, no live collision warning, and **cross-TAB paste still loses
  > the name** — it would have to travel in the clipboard payload.

- **4.7 ✅ RESOLVED BY 4c.1, without a ruling.** The spec's "Click 2 (Drag):
  continuously expands segment distance and direction along the drag vector
  relative to Point A" is what the line drag now does. It collided with the
  pen's drag-means-pull-a-handle only while both had to share one gesture; a
  dedicated line drag never touches the pen, so the collision dissolved rather
  than needing a decision. Nothing was taken from the pen.
- **4.7 (original note, superseded) — the line tool's click-2-drag.** The spec's
  item 1 says "Click 2 (Drag): continuously expands segment distance and
  direction along the drag vector relative to Point A". In the pen, a drag
  means *pull a Bézier handle* — both readings are reasonable and they cannot
  both own the gesture. Overlaps **5.3**'s fixed-anchor drag engine, which
  wants the same P0-anchored behaviour for arcs, spirals and grids, so
  **resolve it there rather than in the pen**: a dedicated Line primitive under
  5.3 can take drag-to-extend without the pen giving anything up. Logged here
  so the collision is not rediscovered mid-5.3. **[S · low, do inside 5.3]**

---

## Wave 4b — reported from use, DONE

- **4b.1 ✅ DONE — sharp or curved anchors when dragging a midpoint dot.**
  `N` toggles inside anchor editing, plus a visible Sharp/Curved pair in the
  panel; defaults to sharp. `tests/anchor-mode.test.mjs`, 21 assertions.
  **Suite at 90 suites, 0 fails.**
  > **My first diagnosis was wrong** — I suspected a `dblclick` target being
  > destroyed by the overlay rebuild. Screenshots showed the real cause:
  > `splitSegment` gave a new anchor `hi:null, ho:null` on any straight
  > segment, so the corner was sharp by construction. **The dblclick theory is
  > still unverified and still possible — see 4b.2, it was not disproved,
  > just not this bug.**
  > **Modal, not a held key**: inside anchor editing Shift constrains and Alt
  > deletes, so a modifier would put "curve this" and "destroy this" on
  > adjacent 4px targets.
  > **Curved insert does not change the outline** — handles are tangent,
  > ±(b−a)/6, so `segCtrls` still draws the same line; only the drag bends it.
  > **Not built:** dragging an existing anchor does not convert it (moving is
  > not converting; double-click is the route), and the pen still has no curve
  > mode — that is still 4.1a.
- **4b.2 — anchor `dblclick` may not reach its target. UNVERIFIED, keep.**
  `data-pa` pointerdown calls `renderOverlay()`, and `renderOverlay` does
  `overlay.innerHTML = m` — so the rect you pressed is destroyed and recreated
  between the two clicks of a double-click. `data-ph` (a curve handle) does
  NOT do this, which makes the anchor the only overlay element rebuilt on
  press. If the dblclick misses, it falls through to `closest(".shape")` and
  opens the TEXT editor, or spawns a text box on empty canvas.
  > Needs a browser to confirm. The fix if real is small and worth doing
  > regardless: update the pressed anchor's fill directly instead of rebuilding
  > every anchor on every press. **[S · unverified]**

## Browser pass 1 — reported from use, and fixed

Confirmed WORKING by the user: line drag at any angle, blend along a path,
border brushes, `Ctrl+D` duplicate (0.C closes — **not reproduced, and now
reported working**), `Alt+drag` shape duplicate.

- **B1.1 ✅ FIXED — Arc and Spiral drew empty frames.** `FCBool.fitHandles`
  takes `[x,y]` ARRAYS and returns `{x,y,hi,ho}` objects; `applyParamSubpaths`
  handed it objects, so every coordinate read `undefined` and `pathD` emitted
  `MNaN,NaN`. Nothing threw and nothing was empty — the shape simply had no
  coordinates.
  > **The unit tests could not have caught it**, because they stubbed
  > `fitHandles` with something that accepted BOTH formats. **A stub more
  > permissive than the real dependency hides interface mismatches, which is
  > the one thing a stub is for.** The stub now throws on anything that is not
  > an array, and a new test asserts every emitted coordinate is finite. The
  > exact bug turns four tests red.
- **B1.2 ✅ FIXED — the centre snap handle was trapped inside its parent.** The
  spec puts "constrained inward inside the existing shape" on the eight OUTER
  handles; the centre handle it describes only as the anchor for
  "centered/concentric scaling" — and the concentric RING the same sentence
  asks for cannot be drawn if the box may never leave the parent. **I applied
  the clamp from the line above to all nine and made the centre handle the
  least useful of them.** It now grows freely from the centre; the other eight
  are unchanged.
- **B1.3 ✅ DONE — click a shape's centre, then drag any corner to resize about
  it.** A centre mark appears on any selection; clicking it makes every resize
  and group-scale of THAT selection centre-anchored until clicked again. Alt
  still works for a single drag and the two agree.
  > **Keyed to the selection it was set on**, not a bare boolean: a sticky mode
  > that silently follows you to the next shape is a mode you forget you are
  > in. This one stops applying when the selection changes, with no reset call
  > to forget, and the mark is filled and ringed while it is active.

## Browser pass 3 — a list of eight; three done, five open

- **B3.1 ✅ FIXED — a line had no Flip buttons.** They were inline in the
  "Fill & border" section, which `showBody` switches OFF for a selection of
  lines — while `Shift+H` and `Shift+V` worked on a line the whole time. The
  command was never the problem; only the way in was missing. One `flipRow()`
  used by both panels now, so they cannot drift apart again.
- **B3.2 ✅ FIXED — `Ctrl+D` ignored the last Alt+drag.** It stepped a fixed
  24,24, so dragging a copy into place by hand and then pressing `Ctrl+D` threw
  away the spacing you had just set.
  > **The machinery already existed and nothing read it.** `FCTransform.record`
  > has been storing every move, `altCopy` and all, with a comment saying it was
  > for exactly this.
  > **This is NOT the old Transform Again binding returning.** `Ctrl+D` still
  > ALWAYS duplicates — bug 0.C was that one key must not mean "duplicate" or
  > "move" depending on what you dragged last. Only the OFFSET now comes from
  > the last drag, so both reports are satisfied at once.
  > Sub-pixel moves are ignored (a stray nudge is not a spacing anyone chose)
  > and the step is re-recorded, so a run of `Ctrl+D` marches evenly.
- **B3.3 ✅ FIXED — the font and the lettering style were not linked.** The
  effect renders a bitmap from `s.letterFx`; the Text panel's Font dropdown
  writes `s.font`, **which the effect never reads**. Choosing a font did
  nothing at all, and switching styles only appeared to help because that
  forced a new cache key.
  > The lettering panel has its own **Font** control now, with the preset's own
  > face as the default — each preset's typeface is half of what the style IS.
  > **A live bug found on the way in:** the panel handler coerced every
  > non-style value with `+inp.value`, so a font would have been stored as
  > `NaN` and rendered nothing.
  > **The Text panel's Font row is replaced by a pointer** when an effect is
  > on. A control that silently does nothing is worse than a missing one.
- **B3.4 — "Clay balloon is broken". PROBABLY NOT A RENDER BUG, needs one
  answer.** It uses *Baloo 2*, one of the seven lettering faces, and the panel
  already shows an orange "Rendering in …" warning plus a one-click install
  when a face is substituted. **Does that warning appear when you pick it?** If
  yes this is a missing font and the real fix is making the warning harder to
  miss, not touching the preset. **[S · blocked on one answer]**
- **B3.5 ✅ DONE — "Search shapes…" now matches Poster's.** `FCIcons` is inlined
  into Pro through `sync-inline.mjs`, so both apps drive ONE engine: seven
  providers, round-robin merged, failures named per source. Chips toggle
  sources; keyed providers get a Keys panel. Prefs share Poster's localStorage
  key deliberately — they belong to the browser, not the document.
  > **Two live bugs found on the way in.** `escXml` never escaped quotes, and
  > ten of its forty call sites interpolate into an attribute. And `_headers`
  > shipped a different CSP from `netlify.toml` — only Iconify was allowed —
  > so **Poster's own multi-source search has been dead on Cloudflare Pages
  > since it was built**. The existing CSP test only read the toml.
  > Raster results are inlined as data URLs (a remote `<img>` taints the export
  > canvas) but a Commons **SVG stays vector**; >1600px is downscaled, and
  > re-encoded as JPEG only if it already was one, or alpha fills with black.
- **B3.6 ✅ DONE — background remover.** `◍ Remove background…` on the image
  panel and the context menu. `FCVectorize.removeBackground`, built on
  `labelRegions`' `touchesEdge` flag — which was already a border flood-fill —
  plus `distanceMap` for the feather. `tests/bg-remove.test.mjs`, 20
  assertions, 0/19 passing against the previous build, **17/17 sabotages
  caught**.
  > **B3.6's destructiveness was closed by Wave 7 slice 2 (N+40), not here.**
  > Apply now has a `Result` group and opens on `Selection on the image`: it
  > draws marching ants around the subject and does not touch the pixels.
  > `Replace the image pixels` is the old behaviour, kept and demoted.
  > `tests/bg-selection.test.mjs`, 11 assertions, 10/11 red against N+39,
  > **12/12 sabotages caught**. Consequence worth knowing: on the default
  > option the command no longer removes anything — that is slice 3's Remove
  > verb, and it is where the non-destructive mask on the image shape gets
  > built. **Confirmed in a browser (N+40c)**, including the recompute-after-a
  > -slider-move case, which is the one with no tell on screen.
  > **CONNECTED, not a colour key.** Only background that REACHES THE FRAME is
  > removed. A plain key erases every pixel near the colour wherever it sits —
  > so keying a white backdrop also punches out the white of an eye, a shirt, a
  > page. `everywhere` is offered for the flat-cutout case, and is off by
  > default. The fixture that proves this is a red disc on white with a WHITE
  > PATCH inside it: the patch must survive.
  > **Transparent pixels are SEEDED as background**, not merely left alone.
  > They read identically on alpha either way, which is why the obvious test
  > cannot see it — the difference is CONNECTIVITY. A backdrop boxed in by a
  > transparent margin reaches the frame only through it, and without the seed
  > the whole ring is judged interior and kept.
  > **The key is voted in QUANTISED buckets** (16 levels/channel) sampled from
  > the border band only. Exact-match voting returns a bucket of one on any
  > photograph, so a small patch of flat colour on the edge wins instead of the
  > actual backdrop; sampling the whole image lets a subject that fills the
  > middle out-vote the thing being removed.
  > **It REPLACES the image's own `href`.** A background still sitting
  > underneath is not removed. One `Ctrl+Z` restores it.
  > **Browser report (N+20): "once i hit preview i can't reverse unless i
  > cancel or apply".** Fixed with a **⇄ Original / ⇄ Preview** toggle in the
  > footer — a VIEW switch, not an undo, so the result survives being flipped
  > away from. The report also exposed a second fault nothing on screen could
  > show: `bgrState.result` was declared and never assigned, so Apply ran a
  > SECOND full removal. One signature over every input that changes the answer
  > fixes both. **The view flag is deliberately not in that signature** — it
  > would make flipping to Original and back discard a valid result, which is
  > the same dead second in a new place.
  > **Worked at up to 2600px, not the mask tracer's 1000** — this replaces the
  > artwork, so tracing small would quietly downgrade it.
  > **The preview sits on a checkerboard**, or "the background is gone" and
  > "the background is white" look exactly the same.
- **B3.7 ✅ DONE — mask / outline tracer.** A separate dialog (`◑ Mask /
  outline…`, in the image panel and the context menu), not a Vectorize option —
  the reasoning in the original note was right.
  > **But incomplete: an alpha threshold alone returns the whole rectangle on
  > any opaque image**, which is most of them. The threshold SOURCE is
  > selectable — alpha, brightness, colour key with an eyedropper — and the
  > dialog probes the image and says which it preselected and why.
  > Options: invert, expand/contract (±12px, chamfer distance), smoothness,
  > fill holes, largest region only. Output is a filled mask or a stroked
  > outline, landing directly above the source image.
  > **Contraction deliberately does not seed beyond the image border** — a
  > subject cropped by the frame would be eaten from an edge that isn't one.
  > **Order is grow → fill holes → largest region.** Expanding commutes with
  > hole filling; contracting does NOT (120px vs 4581 on a thin annulus at
  > grow −2), which is why contraction runs first.
  > **Still open:** this produces the PATH. Actually clipping the image with it
  > is 5.5 (clipping mask), which remains unbuilt — the path is its prerequisite.
  > **Browser report (N+16): "doesn't recognize the boundaries at all under
  > any mode".** The engine was correct throughout — measured 0.422 coverage
  > against an expected 0.422 on an anti-aliased cutout. The OVERLAY was pinned
  > to `#mskPreview` (width:100% of the panel) while the `<img>` inside is
  > width:auto and shrink-wraps, so `preserveAspectRatio="none"` stretched the
  > mask across the whole panel, offset from the picture. `.mskwrap` shrink-
  > wraps the image so the two boxes match. **"Under any mode" was the clue:
  > a display fault looks the same in every mode; a detection fault would not.**

- **Select Same ✅ DONE (N+21).** Right-click → `Select same ▸`, drill-in with
  nine attributes. Was in no spec and no backlog entry — the design decisions
  are in the comment above `SAME_KINDS` and the assertions in
  `tests/select-same.test.mjs`. `none` is a matchable VALUE; an attribute a
  shape does not draw is not one it has (`NO_PAINT`, and a stroke weight with
  no stroke); a null key greys the entry rather than matching other nulls; the
  reference is the topmost of the selection. Locked shapes are skipped but the
  reference is always kept.

- **Wave 7 slice 1 ✅ DONE (N+22) — the selection edge on the artwork.**
  Marching ants on the canvas at real zoom, from the mask the existing tools
  already compute. `FCVectorize.maskEdges` is one edge-tracer for all three
  image dialogs; `maskTrace` routes through it and now returns the mask it
  traced. Produced today by the mask tracer's third output, `Selection on the
  image (no new shape)`. `tests/pixel-selection.test.mjs`, 33 assertions, 0/33
  passing against the previous build, **45/45 sabotages caught**.
  > **The MASK is what is kept; the path is only how it is shown.** Every verb
  > the rest of Wave 7 adds — remove, copy out, grow, feather, adjust — reads
  > the mask and none of them reads the outline.
  > **It lives beside `sel`, not in `state`:** not autosaved (a 6MB mask never
  > lands in a save file), not an undo step, gone on reload — the same bargain
  > Illustrator's own selections make.
  > **Its own SVG layer, not `#overlay`.** A hairy mask at 2600px traces to a
  > 277KB path and `#overlay` is rebuilt from a string every animation frame of
  > every drag. Written once per selection; a drag costs one attribute write.
  > **The simplification tolerance is in the units the image is DRAWN at**, not
  > stored at — see `edgeSimplifyEps`. Sub-pixel on an enlarged icon, ~2.6 mask
  > px on a 2600px photo placed 400 units wide, which is invisible and turns
  > 277KB into 11KB.
  > **Shape ids are PER PAGE**, so the page is part of the selection's key —
  > without it the ants re-attach to whatever else holds that id on page 2.
  > Off-page it is HIDDEN, not cleared: only deletion ends a selection.
  > **Escape clears it at the tail with no branch of its own**, because four
  > suites lift the main keydown handler into a scope where a new state read
  > swallows every shortcut below it. `Right-click → Deselect` is the version
  > that keeps the shape selected.
  > **Not seen in a browser.** Everything on-canvas here is pointer and CSS
  > work, which is the one class of fault this project's tests have never
  > caught.

- **Wave 7 slice 3 ◐ PART DONE (N+41) — Remove and Invert.** The first two of
  the six verbs. `s.imgMask`, an SVG `<mask>` in image rendering, `Flatten
  mask` as the named one-way step and `Restore all pixels` as the way back.
  `tests/image-mask.test.mjs`, 29 assertions, 26/29 red against N+40d — **but
  only 6 of those are behaviour reds**, the rest being "the function is not in
  this build". **37/37 sabotages caught.** **Unclicked.**
  > **The rest of slice 3 SHIPPED later in N+41** — Grow, Contract, Feather,
  > Copy to a new image shape and Cut. See `pixel-verbs.test.mjs` (27
  > assertions, 44/44 sabotages) and the notes below on the feather decision.
  > **Remove deletes the SELECTED pixels**, which is what makes Invert its
  > partner rather than a nicety: the background remover selects the SUBJECT,
  > so removing the backdrop is Apply → Invert → Remove. Measured end to end at
  > 1200x900 and 2600x1950 — the stored mask reproduces the subject with **0
  > pixels different** either way, in 183ms and 281ms.
  > **The stored form is a PATH, normalised 0..1, not a bitmap.** JSON cannot
  > carry a Uint8Array, and normalised because the image can be resized after
  > the fact and because two selections on one image arrive on DIFFERENT grids
  > — the mask tracer caps at 1000px and the background remover at 2600.
  > **Stored at eps 0.35, which is pixel-exact.** Measured, not chosen: the
  > ants' own `edgeSimplifyEps` costs 0.20% of the frame because it is tuned to
  > the size the image is drawn at TODAY, and a document mask outlives that
  > placement. Costs 11–97KB against an image href of 1.75–7.9MB in the same
  > object, so fidelity decided it and size did not.
  > **A second Remove goes through a RASTER, and this was nearly a bug.**
  > Subtracting by appending the new loops with reversed winding is exact for
  > disjoint selections and WRONG where two removals overlap: nonzero reads
  > 1-1-1 as -1 and fills it, so the overlap comes back as a rectangle of
  > restored picture inside an erased one.
  > **The `<mask>` sits inside the shape's own `<g>`, not in `<defs>`.** There
  > are two export paths and each builds its own defs block; a mask that
  > travels with the shape cannot be remembered by one and forgotten by the
  > other. Save, reload, undo, duplicate and paste needed no work at all —
  > `saveWork` stringifies the whole doc with no field whitelist and every
  > clone path is a JSON round trip.
  > **An EMPTY stored path is a real answer, not an absent one.** Reading it
  > for truthiness makes Remove-everything show everything, and it is reachable
  > on the ordinary route: an alpha threshold on an opaque image selects the
  > whole rectangle, which B3.7's own note says is most images.
  > **FEATHER — DECIDED AND BUILT (N+41), on a measurement.** The app already
  > had a feather, in `removeBackground`, and it is a ONE-SIDED linear ramp:
  > measured, its 50% point sits feather/2 INSIDE the true edge, so it moves
  > what it softens. That is right for a matte — eating the blended rim off a
  > cut-out is the job — and wrong for a SELECTION, which must not move when
  > you soften it. A Gaussian holds 50% exactly on the edge at every sigma, so
  > the selection feather is a Gaussian, `sigma = feather / 2.5631` — derived
  > from the 10-90 width of a blurred step, not fitted. Two feathers in one
  > app, doing two jobs, each documented as such.
  > **The mask keeps ONE softness**, because an SVG filter blurs the whole
  > thing: the largest feather used so far wins, and removing a soft region
  > then a hard one leaves both soft. Per-region softness is not expressible in
  > the vector form at all. Stated in the code, not hidden.
  > Original note, kept because it costs out the alternative — **the
  > constraint this slice created:** The stored mask is a hard-edged PATH, so a soft edge is not
  > expressible in it: `<mask>` reads LUMINANCE, and a feathered edge means
  > either a raster mask (a greyscale PNG in the document, measured at
  > 2.1-14.8KB and exact, but no longer a vector the exporter hands Illustrator
  > as geometry) or a blur filter on the mask content (vector, exports, but
  > approximate and it blurs corners the user may want kept). Both were
  > measured for SIZE this session and neither for LOOK. Do not pick one from
  > reading. Grow/Contract have no such problem — `growMask` and `distanceMap`
  > are already in the module and the result is still a hard mask.
  > **Named `Flatten mask`, not `Flatten`** — `Flatten to image` (3.2) is
  > already on the same context menu one line above.
  > **Flatten's PIXELS are unverified.** Path2D, drawImage and toDataURL do not
  > exist in the test environment, so the suite pins the order and the document
  > change — destination-in, scaled to the canvas, at the decoded image's own
  > resolution and not the shape's box — and nothing pins the output.


- **The image context menu is 35 entries long.** Wave 7 added seven. `.menu`
  now caps at the window height and scrolls (N+41), which fixes reachability —
  a browser pass reported "there is no feather" and it was four entries below
  the bottom of the screen — but a scrolling wall of thirty-five is still a bad
  menu. **Move the pixel verbs behind a drill-in**, the way `Select same ▸`
  works: `ctxSameMenu` builds a replacement `innerHTML` and a `back` action
  restores `ctxMainHtml`, so the pattern is already built and proven. Deliberately
  a drill-in and not a hover-out submenu, for the reason written on that
  function: hover timing and submenu placement are pure CSS behaviour, the one
  class of fault this project's tests have never caught.

- **Wave 7 slice 4 ◐ PART DONE (N+41) — Trace to vector done, Adjust NOT built
  and the reason is a measurement, not a shortage of time.**

  **Trace to vector ✅** turns the held selection into an editable path shape,
  reusing `vecPlacement` and `vecInsertAt` — the same two functions the mask
  tracer's dialog uses, so a traced selection lands and stacks where a traced
  mask does. `smooth:true`, unlike the ants: measured, an unsmoothed trace
  gives 0 of 25 points a bezier handle and a smoothed one gives all 26. The
  ants stay literal because they are judged against the pixels under them; a
  path you are about to node-edit wants curves. The selection SURVIVES a trace,
  unlike Remove and Cut — wanting the outline and then the cut is ordinary.

  **Adjust — the backlog said "an `FCAdjust` import plus a panel". It is not.**
  `flowcraft-adjust.js` is present, pure, complete (23 parameters, 14 presets)
  and Pro does not load it. The thing that was never asked is where the
  ORIGINAL pixels live once an adjustment exists, and the answer decides the
  architecture. Measured before choosing, against a 216-colour spread:

  | control | FCAdjust vs the exact SVG-filter equivalent |
  | --- | --- |
  | invert | **0 / 255** — identical |
  | brightness | **0 / 255** — identical |
  | grayscale | worst **32 / 255**, mean 11.4 |
  | saturation +50 | worst **71 / 255**, mean 26.0 |
  | saturation −50 | worst 55 / 255, mean 19.5 |

  and ten more — vibrance, posterize, threshold, curves, gradient map, grain,
  sepia, temperature, tint — have **no SVG filter equivalent at all**.

  So the filter route is out. It expresses two controls exactly and diverges by
  up to a quarter of the range on saturation, because `feColorMatrix` is a
  luminance-weighted linear matrix and `FCAdjust` works in HSL. Shipping it
  would put **two different definitions of "saturation +50" in one suite** —
  the Poster tool's and Pro's — which is the same fault the feather decision
  was made to avoid this session, and it would be invisible until someone
  compared the two apps side by side.

  Which leaves the engine, which computes pixels, which forces the question:

  > **A. Keep the original href beside the adjusted one.** Simple, synchronous,
  > exports everywhere with no filter support needed. Costs a second copy of
  > the image in the document and in **every one of the 120 undo snapshots** —
  > measured at 1.75MB for a 1200x900 image and 7.9MB at 2600x1950.
  >
  > **B. Keep only the original and the params; compute the adjusted pixels
  > into the DOM, outside the document.** No size cost and genuinely
  > non-destructive, which is the wave's stated principle. Costs an async
  > render cache, and **the SVG and PNG export paths are synchronous today** —
  > they would have to bake the adjustment before writing, which is a change to
  > `exportSVGString`, `exportSelectionSVGString` and the PNG path.

  **Do not start this by writing the panel.** Pick A or B first, and note that
  the same fork governs adjusting only WITHIN a selection — the `<mask>`
  machinery slice 3 built would carry it under either.
- **Align panel ✅ REBUILT (N+23).** Align objects (6), Distribute objects (6),
  Distribute spacing with a gap field, Align to selection / key object.
  `tests/align-panel.test.mjs`, 28 assertions, 0/28 against the previous build,
  **37/37 sabotages caught**.
  > **The geometry is a pure function now** (`alignPlan`) — it was inline in a
  > click listener and had NO test coverage of any kind.
  > **Rotated shapes were aligned by a box they do not occupy.** Fixed: the
  > plan is fed `shapesBBox([s])`, the rotated corners.
  > **Distribute objects ≠ distribute spacing.** The old command was the
  > spacing one. They agree on equal-sized shapes and disagree otherwise.
  > **A gap of 0 is a real value**, not an empty field.
  > **The key object is the last shape ADDED to the selection** — Set insertion
  > order is click order, so Illustrator's "click it again" needs no new mode.

- **Fill/border swatch ✅ DONE (N+23).** The stacked pair from Photoshop and
  Illustrator, with ⇄ swap and a reset. `Shift+X` ALREADY EXISTED and was
  already tested — it was reported missing because nothing on screen said so.
  `D` resets to the app's own default (white fill, no border), deliberately not
  Illustrator's white-plus-black; flagged for the user to overrule.

- **Eraser does nothing on an image — NOT an eraser bug.** The eraser subtracts
  vector geometry and an image has none. Erasing part of a photo is masking
  pixels, which is Wave 7's "Remove" verb. Do not build a second eraser.
  **[Wave 7 slice 3 — the Remove verb SHIPPED in N+41.]** What is still
  missing for this report is the GESTURE: Remove takes a selection made by one
  of the image dialogs, and dragging a brush across a photo to build that
  selection does not exist. That is a slice-3 remainder, not a second eraser.

- **"Ignore white" punches holes in a light subject. ✅ FIXED (N+40d).**
  Reproduced N+40c, fixed with a checkbox the way B3.6 answered the same fork.
  `tests/ignore-white.test.mjs`, 10 assertions, **11/11 sabotages caught**.
  Escape hatch verified byte-identical to the old build across 12 cases; the
  default recovers 7.46%-16.15% of the subject depending on k, matching the
  N+40c prediction to within 22px. **CONFIRMED IN A BROWSER (N+41)** — the
  belly and eye ring are no longer holes, `Drop white everywhere` brings the old
  behaviour back, and the everywhere box dims when Ignore white is off.
  Original diagnosis, kept because the numbers are the evidence: Not the orange fringing that was chased for four sessions; that
  still does not reproduce. Given the original 2048x2048 file, the slider
  settings and the result, the trace was reproduced exactly — belly blob and a
  ring round the right eye, in the same places as the report.
  **Cause, measured not argued:** `trace`'s `ignoreWhite` drops near-white
  levels **by colour, everywhere** — `order.filter(i => LUMA255(palette[i]) <
  246)` — so on a white-bellied subject the `#ffffff` level is one level
  covering 72.66% of the frame, and **3.0% of what it removes is subject**.
  | k | subject lost today | if the drop were limited to white REACHING THE FRAME |
  | --- | --- | --- |
  | 6 | 16.15% | 0.00% |
  | 8 | 13.48% | 0.00% |
  | 12 | 10.70% | 0.00% |
  | 16 | 10.16% | 0.00% |
  | 24 | 7.45% | 0.00% |
  Separates cleanly at every k with **nothing to tune**, leaving 2-22 background
  pixels out of ~730,000. It is the rule `removeBackground` already states.
  > **Do not just change it — there is a real design tension.** Illustrator's
  > Ignore White is colour-based on purpose: a logo's interior white counters
  > SHOULD drop out so it sits on any background. Connectivity would keep them.
  > B3.6 hit the same fork and answered it with a checkbox — *"Remove this
  > colour everywhere, not just around the edge"*. That is the app's own
  > established pattern and probably the answer here, but it is a product
  > decision, not a bug fix. **Measured on one image only.**
  > Not a fault, so nobody chases it: the belly banding is k=24 quantisation of
  > a smooth gradient.

- **Eraser scatters the pieces of a Shape Builder result. ✅ CLOSED (N+40c) —
  not reproduced, and nothing was changed for it.** Reported with screenshots
  (N+23): two concentric rings built by the Shape Builder, erased, pieces come
  back displaced. Ranked high for four sessions. A harness across single rings,
  multi-subpath shapes, rotated shapes and two shapes at once put every piece
  within **0.00px**; the suspected cause (the box recomputed on split without
  renormalising the subpath coordinates) was checked and is not what the code
  does. Closed at the user's request as no longer occurring.
  > **This is a no-repro close, not a fix.** If it returns, what settles it is
  > the saved `.json` from just before the erase — not a screenshot. The
  > existing `eraser`, `knife-paths` and `boolean` suites still hold the
  > geometry, so a regression would surface there.

- **Gradients ✅ DONE for fills and borders (N+24); TEXT still owed.**
  Linear and radial, on fills and borders, with a stops editor in the panel.
  `tests/gradient.test.mjs`, 22 assertions, 0/22 against the previous build,
  **26/26 sabotages caught**.
  > **The model is Poster's exactly** — `fillType`/`strokeType` + `grad`/
  > `strokeGrad` + `{type,angle,cx,cy,stops[{color,pos}]}` — because the two
  > apps hand documents to each other. Verified by running Poster's own
  > `gradSVGDef` against Pro's and requiring identical output.
  > **Shift+X swaps gradients** now instead of flattening them; **D clears
  > them**. A pattern still beats a gradient, and still flattens on swap.
  > **TEXT is the remaining slice.** `tColor` is a different attribute, and
  > letterpress text renders through a RASTER engine an SVG def cannot reach —
  > that needs its own decision, not a quiet half-implementation.
  > **Stops are picked by click and edited by number, not dragged.** Dragging
  > is the nicer gesture and is unverifiable here; it is a refinement on top of
  > a control that already works.

- **Nested groups ✅ DONE (N+25).** `state.groupParent` maps child gid → parent
  gid; `s.grp` keeps its old meaning so all 49 readers were untouched.
  `tests/nested-groups.test.mjs`, 16 assertions, 0/16 against the previous
  build, **19/19 sabotages caught**.
  > **Additive on purpose.** A flat document carries no new state and needs no
  > migration.
  > **Grouping NESTS a wholly-selected group; a partly-selected one is not a
  > unit** (Illustrator's rule). **Ungroup peels ONE level.**
  > **Cycles are refused and every walk is depth-capped** — the panel's drag
  > and drop will try to make a group its own grandparent eventually.
  > **Copy/duplicate/paste carry the parent map**, or the copy flattens
  > silently and only on the copy.
  > **Still to do:** nested `<g>` in SVG export (currently one level), and the
  > panel itself.

- **Select same scope ✅ DONE (N+27).** Page / Group / Selection, with Group
  following nesting and Selection NARROWING rather than widening. Inapplicable
  scopes fall back to the page and say so. The submenu now explains a dash
  instead of showing a dead-looking column of them. 28 assertions, 30/30
  sabotages caught.

- **Auto-settings ✅ DONE (N+26).** `imageStats` + `suggestSettings` in
  `flowcraft-vectorize.js`, wired into all three image dialogs and into the
  vectoriser's B&W / greyscale / colour modes. `tests/auto-settings.test.mjs`,
  27 assertions, 0/27 against the previous build, **35/35 sabotages caught**.
  > **Measuring and judging are separate functions** so the mapping can be
  > retuned without touching the measurements, and the tests pin ORDERING
  > (a photo is smoothed more than flat art) not exact slider values.
  > **Curved-vs-polygon is deliberately not suggested** — nothing measured can
  > tell a circular logo from a rectangular one.
  > **Auto sets the opening position only.** It is not a mode and nothing
  > re-runs while you drag.
  > Supersedes the old `suggestSource` and `edgeColor` probes (still exported,
  > no longer called by the dialogs).

- **Vectorize banding ✅ FIXED (N+30); fringing still open. [M]**
  > **The N+25 diagnosis was WRONG and is corrected here.** "Seeding is
  > chaotic" was inferred from the report, never measured, and ranked first for
  > four sessions. Measured: the quantiser is deterministic and its palette
  > barely moves as k grows.
  > **The real fault:** on shaded art every extra centroid slices a gradient
  > into another near-identical band — 4 of 8 entries were near-duplicates.
  > Mean error FALLS as this happens, which is why it survived: the metric
  > rewards the thing that makes the picture worse.
  > **Fixed** by `mergePalette` — population-weighted, closest-pair-first,
  > threshold 12 chosen from a measured gap (duplicates 1.4–5.0, distinct
  > 38.9). Asking for 6/8/12/16 on the shaded fixture now all give 4.
  > **The orange fringing — ✅ CLOSED (N+41), as the Ignore-white fault
  > described loosely.** Closed on the user's report that the N+40d browser
  > pass came back clean, the same way the eraser-scatter report was closed:
  > **nothing further was changed in the code for it, and it never reproduced
  > in five sessions of measurement.** The fault that DID reproduce, on the
  > first evidence that included an original file, was `ignoreWhite` punching
  > holes in a light subject — fixed in N+40d and now confirmed on screen.
  > **What would REOPEN it:** a trace showing coloured edges that persists on a
  > build with Ignore white UNTICKED, plus the original file and the slider
  > settings. Do not reopen it on a screenshot of the tool's own preview —
  > that is precisely what cost four sessions.
  > Historical, kept because the measurements are the evidence — **the
  > label-map pass is dead (N+35).** A pass that dropped whole palette levels by boundary fraction was
  > built in N+34 (default off) and REMOVED in N+35 after measuring it on four
  > real sources at the size the dialog traces at. It cannot work: an
  > anti-aliasing blend, a bevel highlight and any thin real object are all one
  > pixel wide and all score boundary fraction ≈1.0 with a median run of 1. On
  > the letterpress logo it dropped the emboss highlight off the display type
  > (4 of its 5 dropped levels sit consistently ABOVE the ink — mean offsets
  > -0.68 to -1.27 — where a symmetric anti-alias halo would give 0); on a beach
  > photo at k=24 it ate the wooden chair frames, at 2.04% of pixels, under the
  > 6% brake. Do not rebuild it from a threshold.
  > **And the fault itself does not reproduce.** On the reported penguin at
  > maxDim 1000 the highest boundary fraction of any level is 0.297 at k=8 and
  > 0.721 at k=24 — nothing near a cutoff — and both the quantised raster and
  > the rasterised trace show no fringing at all. The numbers that said
  > otherwise were taken from a screenshot of the tool's own preview and are
  > retracted (N+34). **Wants the user's source file and slider settings before
  > any more work**; a fifth palette pass is not the next move.
  > If it is ever picked up, the missing signal is that a blend's colour is a
  > MIXTURE of the two levels it lies between and a bevel's is not — a different
  > measurement, not a different threshold.
  > **Lab distance: unused and no longer urgent.** The luma-weighted distance
  > was enough for merging; changing the clustering space is separate and
  > larger.

- **Corner radius cap on shared edges ✅ IMPROVED (N+39). [S]**
  > Reported on Shape Builder output: the radius stops responding well before
  > the corner looks round. Measured on a 60° annulus sector, the inner corners
  > froze at 20.9px (half the 41.9px inner arc) while the outer ones grew to 60.
  > The clamp reserved half of each edge for the neighbour **even when the
  > neighbour was sharp**. Now a shared budget: granted in full if both fit,
  > split in proportion if not. 20.9 → 41.9 when the neighbour is sharp;
  > unchanged when both corners want the same radius.
  > **Not a bug, and not fixable — the equal-radius cap.** Two corners on a
  > 41.9px edge that each trim 20.9 have already consumed the entire edge and
  > meet. More roundness there needs a longer edge, not a different clamp.

- **Un-baking on OPEN contours [S] — the last known corner-tool gap.**
  > `pathCornerRuns` opens with `if (!sp.closed …) return []`. Measured: the
  > identical contour un-bakes when closed (one run, 90° turn) and refuses when
  > open, so `C` on a knifed or erased path whose corners are baked arcs shows
  > "Nothing to round here — this outline curves all the way round" over a
  > visible right angle. That guard is currently load-bearing — it is why N+36
  > feeding open contours in did not introduce a wraparound bug. Fixing it means
  > dropping the modulo wrap: turns at interior joins only, runs that cannot
  > cross the ends, endpoints never apexes. Fixture already written in N+39's
  > notes: the same contour closed and open must agree about its interior.

- **Corner tool on OPEN paths ✅ FIXED (N+36); one-contour limit still open. [S]**
  > Reported from a browser: `C` on an erased outline said "Nothing to round
  > here — this outline curves all the way round" over two visible right angles.
  > **`pathCornerSub` skipped open contours entirely**, so the tool refused
  > every eraser, knife and pen result — all of them open — for as long as it
  > has existed. `pathD` could already round them; only the contour picker could
  > not see them. Measured on the reported file: the interior anchors turn 110°
  > and 70° and both pass `pathCornerOK`.
  > **A test protected it.** `an open path's endpoints are never treated`
  > asserted `pathCornerSub === -1` and `shapeHasCorners === false` — far more
  > than its name claimed — and stayed green throughout.
  > **Fixed** by falling through to open contours, ranked by bounding box, ONLY
  > when no closed contour exists (ranking them together would move corners in
  > existing documents), plus an endpoint guard in `pathCornerOK`.
  > **STILL OPEN — one contour per shape. [M]** A basic shape offers every
  > corner; a path offers only its largest contour. Lifting it means `corners[]`
  > becomes a global index across contours instead of an index within the chosen
  > one, so it changes saved documents and needs a migration. Asked for
  > explicitly ("the same freedom as for a basic shape") and deliberately not
  > done as a drive-by.

- **Layers panel ✅ SLICE 1 DONE (N+28).** Tree with nesting, front-most first,
  expand/collapse, per-shape and per-group hide, lock, rename, colour swatch,
  click-to-select. `tests/layers-panel.test.mjs`, 19 assertions, 0/19 against
  the previous build, **25/25 sabotages caught**.
  > **Still owed: drag-to-reorder and thumbnails**, both deliberately deferred
  > — one is unverifiable pointer work, the other is a re-render per row per
  > repaint. Reordering is on the existing z-order commands.
  > `s.hidden` is now real: not painted, not pickable, not marquee-selectable,
  > and dropped from the selection when hidden.

- **Select by colour ✅ DONE (N+29).** Right-click → Select same → 🎨 Select by
  colour. Every colour in scope with a live count, Fill/Border toggle, and a
  tolerance slider (0 = exact, the old behaviour). Honours the N+27 scope.
  38 assertions, 44/44 sabotages caught.
  > **Tolerance is an RGB distance as a percentage**, not a looser string
  > match. Not Lab — revisit if it disappoints on photographic fills.
  > **The palette is built exactly; tolerance applies on CHOOSING a swatch**,
  > or the near-identical shades fold together and become unpickable.

- **Pixel selection you can EDIT — grow, contract, move. [Wave 7 slices 2–3]**
  Requested N+29 alongside the colour picker, and it is a different tool: the
  dashed selection you can expand outward or inward and move around is a
  PIXEL selection on an image, which is what Wave 7 has been building. Slice 1
  (the ants) is in. What is asked for is slice 2 (the background remover
  producing a selection) and slice 3 (the verbs: copy, cut, delete, recolour,
  invert, grow / contract / feather). The vector equivalent of "expand
  outward" is Offset Path, which is a separate thing again.

- **Select same: pick a colour from a palette. [SUPERSEDED by N+29.]** Original N+28 note: Today
  Select same reads the fill of the TOPMOST selected shape and there is no way
  to say "no, that other colour" without finding and clicking a shape that has
  it. Wanted: a swatch list of the colours in scope, with counts, click one to
  select those shapes. Everything needed is already there — `sameKey` gives the
  comparable value and `sameScopeShapes` gives the candidates; it is an
  enumerate-and-render job plus a submenu.

- **Layers panel — superseded by the slice above. [L]** Requested N+24 as "copy
  the layers tree from Poster". It cannot be copied: Poster keys off
  `doc.layers` with NESTED groups (`groupParentOf`), Pro keys off
  `state.shapes` with a flat `s.grp` plus `state.groupNames`, and Pro has no
  layer list at all today (see the note at `renderFormat`). Three of Poster's
  row actions are raster-only — download-layer-as-PNG, rasterize-group,
  thumbnails — and need SVG equivalents in Pro. What DOES carry over: the row
  markup, the expand/collapse model, the aggregate group select/hide state, and
  the drag-to-reorder. Decide nesting first: allowing it changes Pro's group
  model, refusing it makes the tree one level deep.

- **Text on a path.** Requested N+23 with an Illustrator reference. Text laid
  out along arc length, plus flip-to-other-side, offset along the path, and
  spacing at curves. `FCBlend` already resamples by arc length. **[L]**

- **B3.8 — multi-edit: change one shape, apply to the whole selection.**
  Touches nearly every panel control, so it needs a design pass on which
  properties are safe to broadcast (fill yes, position no). **[L · low]**

## Browser pass 2 — reported from use, with screenshots

- **B2.1 ✅ FIXED — Outline Stroke squared off round ends.** `shapeMarkup`'s
  path branch draws with `stroke-linecap="round"`, but `strokeOutlineRings`
  joined the two offset sides straight across — a BUTT cap. New `capArc` adds
  the half-circle at each end.
  > **Both sweeps from one side to the other are exactly 180°**, so the
  > direction is genuinely ambiguous and has to be resolved against the path:
  > the cap must bulge away from the run. The wrong choice folds it back and
  > eats a half-disc out of the stroke's own end. Both faults are sabotaged.
- **B2.2 ✅ FIXED — the knife turned a ring into two filled half-discs.** The
  cut kept only the LARGEST ring and discarded the rest, so the inner circle
  that made the shape a ring was thrown away before the subtraction happened.
  Now `combineRingSets` subtracts over the whole compound region, and the new
  `ringsToPieces` regroups the output by nesting depth so holes land back on
  whichever piece they fall in — a cut can leave a hole on one side, on both,
  or on neither.
  > **`combineRingSets` takes operands as LISTS OF RING SETS** — three levels.
  > Passing them a level flatter makes its `flat(2)` shred every ring into
  > loose points and the cut silently returns nothing at all. No error.
  > **A hole goes to the SMALLEST containing outer ring**, or a hole inside a
  > hole is handed to the wrong piece. Needs a twice-nested fixture to measure:
  > with one level of nesting the smallest and largest are the same ring, and a
  > sabotage taking the largest walked through the single-level tests.
- **B2.3 ✅ PARTLY — "knife/eraser/blend output isn't a basic shape".** Split
  into three findings, only two of which were bugs:
  > **The Shape Builder refusal was unhelpful, not wrong.** It needs shapes
  > with AREA; an erased line has none. The message now names the remedy —
  > *Outline stroke (Ctrl+Alt+O)* — instead of leaving it to be guessed at,
  > which is how the user found it.
  > **The corner tool's refusal was misleading.** A cut circle HAS two visible
  > right-angle corners, and being told it has "no corners to round" reads as
  > the tool being broken. New `cornerBlockedByCurve` tells the two situations
  > apart and the message now says which one it is.
  > **A cut RECTANGLE was already fully cornerable** — verified, not assumed.
  > The complaint is specific to curved outlines.
- **B2.4 ✅ DONE — round a corner where a straight edge meets a CURVE.**
  Reported again from a browser against a cut annulus showing four unmistakable
  right angles and "no corners to round".
  > The old rule needed a straight run on BOTH sides because the trim was a
  > fixed distance along each. It is measured along **arc length** now, which
  > is defined on a curve, so the only test left is whether the path turns —
  > `cornerTangents` + `pathCornerOK`. The join is a cubic leaving and arriving
  > along the two tangents, control length derived from the turn angle so it is
  > a real circular arc (sag/chord matches tan(phi/4)/2 to 0.3%).
  > **Straight-straight corners still route through `pathFillet`** and round to
  > exactly the arc they always did.
  > `cornerBlockedByCurve` and its "needs a straight run on both sides" message
  > are gone — they described a limitation that no longer exists.
  > **Three suites pinned the old restriction and were rewritten**, including
  > one asserting a cut circle reports no roundable corners.

## Wave 4c — creation gestures — ✅ DONE, both

Both reported while drawing. Neither is a detour around Wave 5: **4c.1 is the
engine 5.3 stands on and 4c.2 is the question 5.4 asks**, so building them first
means building them once. They also touch the same `drawNew` handler, which is
why they belong in one session rather than two.

- **4c.1 ✅ DONE — draw a line at any angle, and show the angle.** Dragging from
  the Line tile now draws along the drag vector, with a length/angle readout on
  the overlay. `lineDragBox` / `drawDragBox` / `isLinearDraw` /
  `drawNewPreviewMarkup` are the fixed-anchor drag engine spec item 13 asks
  for, and 5.3's arc, spiral and grids are meant to land in them rather than
  beside them. `tests/draw-anchor.test.mjs`, 30 assertions, all 34 sabotages
  caught. **Suite at 91 suites, 0 fails.**
  > **The box + `rot` data model was kept**, as planned: real endpoints on a
  > line would mean revisiting resize, Outline Stroke, the width profile and
  > the knife, all of which read a box today.
  > **Shift snaps the ANGLE and keeps the drag's length.** Projecting the
  > length onto the constrained axis was the alternative and it collapses the
  > line to nothing as the pointer passes 90° off, which reads as the tool
  > breaking rather than as a constraint.
  > **The readout shows `rot` (clockwise-positive), not Illustrator's
  > negation** — a drag up and to the right reads 315°. It disagrees with
  > Illustrator and agrees with the Rotation field beside it, which is the
  > number the user sees the instant the pointer lifts. One line to flip if
  > the browser pass says otherwise.
  > **Not built:** no line-tool keyboard shortcut (`L` is the connector-ports
  > toggle), no angle readout on any other drag, and the arc/spiral/grid
  > primitives are still 5.3 — this is only their engine.
- **4c.1 (original note, superseded)** `shapeMarkup`'s line case is
  `<line x1="0" y1="${h/2}" x2="${w}" y2="${h/2}">` — **a line is always
  horizontal across its box**, and the only way to angle one is the rotation
  handle afterwards. `drawNew` builds an axis-aligned box from two corners, so
  the drag vector's direction is thrown away at creation.
  > **This IS spec item 13's "Fixed-Anchor Drag Engine"** — *"Base all path
  > generation on an initial anchor point P0 established at pointerdown,
  > adjusting path endpoint P1 dynamically during pointermove"* — which the
  > quadratic arc, the Archimedean spiral and the grids in 5.3 all sit on. Do
  > it here and 5.3 inherits it; do 5.3 first and this gets built twice.
  > **It also settles 4.7 on its own terms.** 4.7 was deferred INTO 5.3 because
  > the spec's "Click 2 (Drag)" collides with the pen's drag-means-pull-a-
  > handle. A dedicated line drag never touches the pen, so the collision
  > dissolves rather than needing a ruling.
  > **Data model: keep box + `rot`.** Set the box width to |AB|, centre it on
  > the midpoint and set `rot` from `atan2`. Real endpoints on a line would
  > mean revisiting resize, Outline Stroke, the width profile and the knife,
  > all of which read a box today. Shift should snap to 15°, matching the
  > rotate drag rather than inventing a second convention.
  > **The angle readout is new.** Nothing in Pro shows an angle during a drag —
  > the rotate handler just writes `rot` and lets the panel catch up. The
  > overlay already draws drag-time chrome (`radialPreviewMarkup`), so that is
  > the precedent to follow, not a new surface. **[M · high]**
- **4c.2 ✅ DONE — draw any shape from its centre with a modifier held.**
  `Alt`, **or `Ctrl`/`⌘`**, during a `drawNew` drag anchors P0 at the centre;
  the readout says *from centre* and marks P0 with a cross instead of a dot.
  > **It did not wait on 1.6, it routed around it.** Keying the feature only to
  > Alt would leave it dead on arrival wherever the window manager eats
  > `Alt+drag` — and reading as a bug in the feature rather than in the window
  > manager. Nothing else is live during a `drawNew` drag, so a second modifier
  > costs nothing. **1.6 is still open and still wants an answer**; the browser
  > script now asks for it directly.
  > **Centring composes with the square rather than replacing it**, so
  > `Shift+Alt` means "square, from the centre" — the half most likely to be
  > got wrong quietly, and it is measured.
  > **The HALF-extent is snapped, and the centre stays exactly on P0.** Snapping
  > the two edges instead — which is what the corner branch does — drifts the
  > centre by half a grid square, and "the centre stays put" is the whole point
  > of the mode and what 5.4's concentric case will need. P0 is snapped at
  > pointerdown, so both edges still land on the grid anyway.
  > **The corner branch is the old arithmetic unchanged**, pinned against a
  > reference copy of the pre-change code over 168 drags.
- **4c.2 (original note, superseded)** `drawNew` anchors the corner at pointerdown
  and grows the opposite corner. Anchoring the CENTRE instead is a change to
  the four lines that compute `x1/y1/x2/y2`.
  > **This is 5.4's centre handle, one step earlier.** 5.4 wants nine anchor
  > points on a HOVERED shape, of which the centre gives concentric scaling.
  > Making "what is this shape anchored to while it is being drawn" an explicit
  > choice here is the concept 5.4 then generalises from "the point I pressed"
  > to "one of nine points on something else".
  > **BLOCKED ON 1.6, and this is the real risk.** Illustrator uses **Alt** for
  > draw-from-centre, and Alt is the obvious pick — during a `drawNew` drag
  > there is no selection being moved, so it cannot collide with Alt+drag
  > duplicate. But **1.6 has been open for four waves**: the suspicion that
  > GNOME/KDE eat `Alt+drag` before the page ever sees it. If that is true
  > here, this feature is dead on arrival and reads as a bug in it. **Answer
  > 1.6 first, or pick Ctrl/⌘ instead.** Shift is spent on square/constrain.
  > **Composition matters:** Shift+Alt should mean "square, from the centre",
  > so the centre anchor must apply AFTER the square constraint rather than
  > instead of it. That is the half most likely to be got wrong quietly.
  > **[S · high, once the modifier is settled]**

## Wave 5 — needs Wave 4 underneath it

- **5.1 ✅ DONE — custom border pattern brushes (spec item 6).** A "Border
  brush" section in Fill &amp; border (and on the Line panel): element, spacing,
  size, turn, follow-the-outline, keep-the-plain-border. Six built-in marker
  paths plus icon, text and image. `tests/border-brush.test.mjs`, 21
  assertions, all 30 sabotages caught. **Suite at 96 suites, 0 fails.**
  > **Read as a STROKE STYLE, not a command.** `s.brush` is settings and the
  > repeats are generated in `shapeMarkup`, so it stays editable and — because
  > `shapeMarkup` IS the exporter — an SVG export gets it with no extra code. A
  > "scatter copies into the document" command would have been easier and left
  > the user fifty loose shapes to undo.
  > **The brush REPLACES the plain border** unless *Keep the plain border
  > underneath* is ticked; the spec says "extend path stroke rendering", so the
  > repeats ARE the border. The markup is built before the stroke is cleared,
  > since the brush borrows that colour by default.
  > **Closed outlines even out their spacing; open ones do not.** On a closed
  > border the leftover gap lands at the seam, which is the one join a border
  > brush must not show. An open border has no seam, and stretching its gap
  > would ignore the number the user typed.
  > **The tangent window wraps round the seam**, so the marker on the join
  > splits the corner instead of following whichever side comes after it.
  > **Marker count is capped at 400.** One bad slider drag on a long path would
  > otherwise freeze the canvas.
  > **Not built:** no phase offset (it was plumbed through with no control and
  > removed — the spec asks for spacing, scale and tangent rotation only), no
  > per-marker jitter or scale ramp, and the brush is not itself a saveable
  > preset.
- **5.2 ✅ DONE (open spines) — blend along a spine path.** A "Bend the run
  along a selected open path" checkbox on the Blend panel, plus "Turn each step
  to follow the curve" (`orientToPath`). `FCBlend.spineProfile` is the new
  engine piece. `tests/blend-spine.test.mjs`, 25 assertions, all 25 sabotages
  caught. **Suite at 93 suites, 0 fails.**
  > **The path is read as a SHAPE, not as a position.** Three readings were
  > available: place the steps absolutely on the path (right only if it was
  > drawn exactly between the two shapes); move the ENDS onto it too, which is
  > what Illustrator's Replace Spine does (faithful, but this blend has never
  > moved the user's own shapes and starting now is a bigger decision than this
  > one); or take the path's deviation from its OWN CHORD and map it onto the
  > run. The third is built. **Both readings now ship** — see 5.2a: a checkbox
  > settles it, so nobody has to answer an abstract question about internals.
  > **It buys two properties.** The path can be drawn anywhere, at any size or
  > angle, and mean the same curve. And a STRAIGHT path deviates from its chord
  > by exactly zero, so switching the option on cannot disturb a blend anyone
  > already relies on — measured to 1e-12, not approximately.
  > **The tangent is a central difference over a window of arc length**, not
  > one flattened segment's direction. A per-segment tangent is piecewise
  > constant, so `orientToPath` would snap the steps between angles decided by
  > how finely the path happened to be flattened, and the same curve at two
  > densities would orient differently.
  > **Opt-in, off by default**, and the spine must be named unambiguously: two
  > open paths in the selection is refused rather than resolved to the first.
  > **NOT DONE — closed spines.** The spec asks for open OR closed. A closed
  > path's chord has zero length and every reading here divides by it; the only
  > way through is to move the ends, which is reading (b) above. Reported with
  > a toast rather than guessed at. **Logged as 5.2a.**
  > **The colour-gradient bullet was already satisfied** by `blendStyle`, which
  > has always interpolated fill, stroke, width and opacity across the steps —
  > the panel already calls a blend "a colour ramp". Nothing was built twice.
- **5.2a ✅ DONE — replace-spine mode AND closed spines.** The deferred question
  was resolved by not asking it: **"Move the two shapes onto the path" is a
  checkbox**, off by default. Off, the ends stay put and only the steps bend
  (5.2's model). On, the two outer ends are moved onto the path's endpoints —
  Illustrator's Replace Spine — and **a closed loop becomes usable**, because
  once the ends have moved nothing needs to divide by a chord any more.
  `tests/blend-spine.test.mjs` is now 32 assertions; all 22 sabotages caught.
  > **Three real faults came out of building it**, all found by tests:
  > **1. The chordless guard never fired on real input.** A closed outline does
  > NOT repeat its first point, so its chord is one segment long — small but
  > not zero. The old `chord > 0` check would have sailed past a real closed
  > path and produced a bow twenty times too large. **The closed FLAG is the
  > gate now; the measured length is not.**
  > **2. A closed spine was not walked back to its start.** `t=1` meant "the
  > last sample", not "all the way round". `spineSamplePoints` appends it.
  > **3. "Refuse when ambiguous" stopped being defensible.** It was right while
  > only OPEN paths were candidates — a selection rarely holds two. With closed
  > paths eligible, two circles and a loop makes EVERY shape a candidate, so
  > refusing would have made the mode unusable. **The topmost candidate wins,
  > which is Illustrator's rule and what the layer list already shows, and the
  > toast names it.** A stated rule that is announced is not a guess.
  > **Only the two OUTER ends move.** A three-shape chain keeps its middle
  > where it is: the path describes the run as a whole, and dragging an
  > interior shape to a path's midpoint is a decision nobody asked for.
  > **The move happens after `pushHistory`** and translates the cached outlines
  > alongside the shapes, since everything downstream reads points measured
  > before it.
- **5.2 (original note, superseded).** Attach any open/closed path as `spinePath`;
  position steps along its arc length instead of a straight line; add
  `orientToPath` and a colour-gradient option. `FCBlend` already resamples by
  arc length, which is the hard half. **[M · high — best value-to-effort ratio
  in Wave 5]**
- **5.3 ✅ DONE — parametric line tools + echo mode (spec item 13).** Arc,
  Spiral, Grid and Polar grid are four new library tiles; the line was 4c.1.
  Echo mode is held on the backquote key. `tests/param-tools.test.mjs`, 28
  assertions, 40 of 41 sabotages caught (the survivor is a defensive guard
  whose removal is a no-op on every reachable path). **Suite at 95 suites, 0
  fails.**
  > **They are born as ordinary PATHS, not new shape types.** A parametric type
  > would have to be taught to `shapeMarkup`, `toEditablePath`, the exporter,
  > the booleans, the knife, the width profile and the blend before it was
  > safe. Illustrator's arc, spiral and grid are plain paths after creation too.
  > The cost is that the turn count is not re-editable afterwards; the gain is
  > that everything already built works on them the moment they exist.
  > **The arc's "normal vector curvature offset" is the drag's other axis** —
  > a quadratic through the corner of the box the drag makes, so neither half
  > of the gesture is thrown away. Alt swings the bulge to the opposite corner.
  > **NOT `ringsToPathShape`.** That one runs `rdp` before fitting handles,
  > which is right for a traced boolean result and wrong here: simplifying a
  > spiral at 0.35px eats the tight inner turns, which are the part of a spiral
  > anyone is looking at. `applyParamSubpaths` keeps every generated point.
  > **Counts use `??`, densities use `||`, deliberately.** A count of zero is a
  > real value that should clamp to the minimum; `||` answered "0 rows" with
  > "4 rows", a silent substitution. Found by a test.
  > **Echo spacing is measured from the last CLONE**, not from P0 and not per
  > frame. Per frame makes the fan's density a property of the machine's speed;
  > from P0, a slow return over old ground stamps nothing.
  > **Echo is on the physical backquote key, not `~`.** The spec calls it the
  > "Tilde ~ Effect", but `~` is Shift+backquote on most layouts and Shift
  > already squares the box in this drag — binding it to the shifted character
  > would force a constraint nobody asked for on every echoed fan.
  > **Not built:** counts are adjustable during the drag (arrows) but not
  > afterwards, there is no panel for them, and the polar grid's rings are
  > ellipses rather than true circles when the drag is not square.
- **5.3 (original note, superseded).** Line, quadratic arc, Archimedean
  spiral, rect/polar grid, all on a fixed anchor at pointerdown. **The fixed
  anchor and the LINE are built — 4c.1.** What is left is the arc, the spiral,
  the grids and echo mode, each of which should be a new `*DragBox` beside
  `lineDragBox` plus a routing line in `drawNew`. Echo/tilde
  mode emits clones past a distance threshold. Shares the arm-then-draw
  scaffolding with 4.1, and echo overlaps `FCTransform`'s step-and-repeat —
  build it on that rather than beside it. **[L · medium]**
- **5.4 ✅ DONE — smart 9-point inward snapping (spec item 5).** Arm a shape
  tool, hover a shape, and nine handles appear on it; pressing one anchors the
  new shape to that point and constrains it inward. `tests/snap9.test.mjs`, 18
  assertions, all 26 sabotages caught. **Suite at 94 suites, 0 fails.**
  > **The nine handles are not nine cases.** Each names, independently per
  > axis, whether the anchor is that axis's MIN edge, its CENTRE or its MAX
  > edge — so this is `drawDragBox`'s `fromCentre` generalised from a boolean
  > to a per-axis mode, and the spec's centre handle is literally the case
  > 4c.2 built. That is why 4c was worth doing first.
  > **The concentric ring needed no special case**, and neither did "works for
  > ALL shape types even custom": both fall out of anchoring to the target's
  > box, which every shape has, including a traced path.
  > **Rotated targets are a first-class case, not an assumption.** Everything
  > happens in the target's own frame — the pointer is turned into it, the box
  > is built axis-aligned there, and the result comes back out carrying the
  > target's rotation. A shape drawn inside a tilted shape comes out tilted
  > with it, which is the only reading that looks deliberate. Quantising
  > follows the resize rule: the grid for an upright target, whole pixels for a
  > turned one, because a turned frame has no world grid to land on.
  > **Alt is ignored during a snapped drag.** The handle has already said where
  > the fixed point is; letting a modifier move it too would be two controls
  > for one decision. Shift still squares it — and takes the SMALLER side, since
  > the larger would square its way out through the far edge.
  > **Not built:** the handles appear only while a tool is ARMED (not on plain
  > hover), there is no snapping to another shape's handles once drawing has
  > started, and nothing snaps to a shape's actual OUTLINE — all nine points
  > are on its bounding box, which is what the spec describes.
- **5.4 (original note, superseded).** Hovering a shape shows 9 handles; an
  outer handle anchors the new shape and constrains it inward; the centre
  handle gives concentric scaling for any shape type. **4c.2 built the centre
  case one step earlier** — `drawDragBox`'s `fromCentre` keeps the centre
  exactly on P0, which is what the concentric ring needs; 5.4 generalises P0
  from "the point I pressed" to "one of nine points on something else". Independent of Wave 4,
  placed here because it is pure interaction design and wants a browser.
  **[M · medium — spec is unusually clear]**
- **5.5 Clipping mask (Ctrl+7) / Draw Inside (Shift+D). ⚠️ NOT IN THE SPEC.**
  `<clipPath>` plumbing is already in Pro; Draw Inside depends on masks.
  **[M · high]** — and note that second field is CONFIDENCE IN THE PLAN, not
  priority. This item has no paragraph in `reference/ORIGINAL-SPEC.md`; it came
  from an Illustrator-parity wish-list in an older `HANDOFF.md`, not from
  anything that was asked for. **Do not build it ahead of a specced item
  without checking that it is still wanted.** The same caveat applies to 6.4,
  6.5, 6.6 and 6.7, which have the same origin.

---

## Wave 6 — heavy, speculative, or wanting a system that doesn't exist

- **5.2b ✅ DONE — distance spacing, and the step cap raised to the engine's
  own.** Prompted by a video of the Illustrator "3D ribbon" blend technique.
  > **The technique needed almost nothing new.** It is blend three times over:
  > blend a line into a line for a stripe field, blend that against a rotated
  > copy for a dot lattice, then blend two lattices along a calligraphic spine
  > with Replace Spine and orientation on. Every pillar already existed — spine,
  > `spineMove` (= Replace Spine), `orient` (= Align to Path), and a GROUP
  > counting as one end, which is what lets a blend be an end of the next.
  > **Two real gaps.** The panel capped steps at 48 while `FCBlend.steps` clamps
  > at 200 itself — so a UI allowing more would silently not pay out, and the
  > panel now matches the engine. Measured cost: 200 steps × 24 outlines per
  > end = 4800 subpaths built in 270ms, a one-off command cost, not per frame.
  > **Distance spacing** places a step every N px measured ALONG THE RUN —
  > `spineCur.length` on a replaced spine, and the chord scaled by
  > `length/chord` on a bent one. Never the straight line between the ends,
  > which would spread the rungs of a deeply curved ribbon far too widely.
  > Computed PER PAIR, so a chain of uneven runs comes out evenly spaced.
  > **The panel's "Spacing" dropdown was misnamed** — it selected easing, which
  > is Illustrator's separate concern. It is "Bunching" now and "Spacing" means
  > what it does there.
  > **Still open: discoverability.** Nobody will find "blend a blend of a blend
  > along a spine" unaided. A starter-gallery entry that builds the lattice
  > would be worth more than either of these controls. **[S · high]**

- **6.0 Width Tool (Shift+W) — NOT BUILT, and `W` is not bound to anything.**
  Reported from a browser as "Shift+W doesn't do anything", which is accurate:
  4.2a shipped a NUMERIC width-point editor, deliberately, and the backlog
  recorded at the time that the spec asks for "custom width points
  `[{t, scale}]`" and not for a canvas drag. So this is unbuilt scope, not a
  regression.
  > **Cheaper than it looks.** The stops model (`{t, w}`), `wpAddStop`,
  > `wpSetStop`, `wpRemoveStop`, `widthAt` and the panel editor all exist. What
  > is missing is the gesture: hit-test the flattened polyline to get `t`, add
  > or grab a stop there, drag perpendicular to set `w`, commit on release.
  > **[M · medium]** — and it is a fifth canvas gesture, which is the thing to
  > weigh: none of the existing four can be verified without a browser.


- **6.1 Shape recognition on draw-and-hold.** Closure test, RDP (exists), corner
  count, then fit to line / ellipse / triangle / rectangle. The handoff filed
  this as "probably not worth it"; the new list asks for it. **Flagging the
  disagreement rather than resolving it** — it is genuinely useful and genuinely
  a tuning problem, where the failure mode is a tool that "corrects" what you
  drew into something you didn't want. If it happens: hold-to-refine (>300ms)
  rather than always-on, and always undoable in one step. **[L · low]**
- **6.2 Volumetric fur / scatter brush.** Dense radial hair scatter with
  multi-stop colour interpolation over a soft core. **Needs 4.2** and is the
  most expensive rendering in the list. Also the item most likely to be better
  as a Poster feature than a Pro one — Pro is a vector tool and this is
  fundamentally raster, like the lettering effect. **[XL · low]**
- **6.3 Procedural fur/edge displacement** (item 11's last bullet). Same family
  as 6.2; split out because it is much cheaper and could ride along with 3.5.
  **[M · low]**
- **6.4 Warp (Shift+R) and Make with Mesh (Ctrl+Alt+M) on paths.** FCWarp /
  FCPuppet applied to path points instead of pixels. **[L · medium]**
- **6.5 Make with Top Object (Ctrl+Alt+C).** Envelope distort; wants 6.4 first.
  **[L · medium]**
- **6.6 Symbol Sprayer.** Needs a symbol/instance system that does not exist.
  Note 5.1 builds much of the "stamp a thing repeatedly" machinery — revisit
  after it. **[XL · low]**
- **6.7 Touch Type.** Per-glyph layout; the deepest change on the list. **[XL ·
  low]**

---

## Carried over, unscheduled

From the Poster audit, still open and not duplicated by the new list:

- **Non-modal image editing** — staged plan in `AUDIT-2026-07-28.md` §2; stage 1
  is a floating panel with live canvas preview. **[L · high]**
- **Multi-source asset search into Pro and Proto** — only Poster has it. Same
  shape of job as 3.1 and could be done in the same session. **[M · high]**
- **Audit O1 / O3** — lasso point spread, and `ensureFade`/`ensureMosaic` baking
  through `toDataURL` on every render. O3 is a performance bug and cheap.
  **[S · high]**

---

## Suggested next three sessions

1. ~~Wave 1~~ — done. Wave 0.2–0.3 verification still outstanding, and is now
   the gate on everything else.
2. ~~Wave 3 — CLOSED, all five.~~ (was: 3.2, 3.3, 3.4 done; 3.1 and 3.5
   port) remain**, both wanting a browser open.
3. ~~The grouped-selection defects~~ — done as Wave 2b. **The rest of Wave 2.1**,
   plus 2.2. The double-click half is done; the capability model behind it is
   not. 2b.6 (blend across two groups) sits with it — same question, which is
   what a selection MEANS to a command.

Then ~~4.1~~ → ~~4.2~~ → ~~4.3~~ → ~~4.4~~ — **Wave 4 is CLOSED, all four**, with
**4.1a** (the pen's next increment) logged under 4.1 and gated on a browser
pass rather than on any other work. **Wave 4c is CLOSED, both**, and it took
4.7 with it and part of 5.3 and 5.4.
5.1 (pattern brushes) and 6.2 (fur brush) were unblocked by 4.2, and **5.2
(blend along a spine) remains the best value-to-effort ratio in Wave 5** —
`FCBlend` already resamples by arc length, which is the hard half.

The gate on everything is now the same one it has been for three sessions:
**nothing built since 4.1 has been seen in a browser.** Wave 5 is a lot of
interaction design to stack on top of four unverified tools.


## Curve fitting for the tracer — ATTEMPTED (N+42). Half shipped, half not.

The item below (item 1 of the N+41 browser report) was worked. Read this
before re-reading it: **two of its premises are wrong and its headline number
belongs mostly to a different fix.**

### Corrected: what was actually wrong

`fitHandles` is NOT in `maskEdges` — it is in `flowcraft-boolean.js`, on the
boolean and corner path, and was not touched. `maskEdges` smooths through
`catmullRomToBezier`. And `maskEdges` is NOT the single choke point: `trace()`
keeps its own copy of the chain, so **Vectorize's colour layers were never on
this path**. The mask tracer and Trace to vector were.

The mechanism, measured on a bare 4px bar rather than argued: Catmull-Rom sizes
each handle from the distance between the NEIGHBOURING anchors, which RDP has
just made the length of the adjacent straight run. At eps 0.40 the bar traces
to 0 wrong pixels; at eps 0.50 RDP drops the last intermediate point off the
short edge and a control point lands at **y = 3.92 on a bar whose top is
y = 40.5** — 108 wrong pixels, and it never recovers at coarser settings.

The guard for this is `cornerCos`, and **no caller ever passed it**. Corner
detection had been off on every mask trace since the function was written.

### SHIPPED: the corner default

One default inside `maskEdges` (rule 42 — not one per call site), which makes
the flagged fallback a fair comparison rather than a broken one:

| fixture | eps | before | after | nodes |
| --- | --- | --- | --- | --- |
| logo | 0.65 | 8210 wrong | **288** | unchanged |
| rectangles + star | 0.65 | 6418 | **95** | unchanged |
| smooth blob | 0.65 | 205 | 187 | unchanged |

**This is 96-99% of the defect the fitter was commissioned for, at zero node
cost.** It changes the shape of every mask trace and every Vectorize *Filled
shape* in the app: corners that have been soft since the app was written are
now sharp. Not yet seen in a browser — it is the thing to click.

### NOT SHIPPED: the fitter, which is opt-in and broken

Reached by `maskEdges(..., { fitter: "schneider" })`. `rdp` untouched.

`wrong-pixels-per-node` was **not** used to judge it and should not be: nodes
are on the bottom of the ratio, so adding nodes without fixing anything lowers
it. Both routes were sampled across their own tolerance and compared at
**equal node count**.

Corner detection needed two measures, not one. RDP places the candidate
exactly on a polygon corner; an **arc-length turn** decides whether it is one.
The obvious rule — the turn between adjacent RDP vertices — was tried and
**dropped rather than tuned**: a blob with no corners scored 39 false corners
at eps 0.65 and *more* as the tolerance coarsened (7, 11, 12, 15), and no
threshold separated it from a star. The arc-length rule gives blob 0 and star
exactly 10 at every window from 3 to 12 px.

Where it then works, at equal node count against the corrected old route:
blob **1.25-12.7x** better at every count tried; angular 1.08-2.12x; logo
1.06-2.62x above 200 nodes.

> **Why it is not the default: it does not hold its own error bound.** On the
> logo contour where the 9px arc MERGES with the blob-and-hole it emits 85
> nodes at a maximum deviation of **59.00 px against a bound of 0.65**, and
> that contour rasterises 13132 pixels wrong. It also traces the bare 4px bar
> to 504 wrong pixels where the corrected old route traces it to 0.
> RULED OUT by measurement, so do not spend the session re-checking them:
> the thin bars (a bar alone fits exactly, 5 nodes); corner detection (10
> corners, runs dumped and verified to cover all 1449 points, none skipped);
> and the recursion depth cap (raised from 24 to the run length — changed the
> answer in 5 of 21 cases by at most **8** wrong pixels, so that hypothesis
> was wrong).
> Three tests in `curve-fit.test.mjs` PIN the broken state and each is written
> to go RED when it is fixed, naming what to change.

### Owed: six sabotage survivors — ✅ DONE (N+52), five closed, one left on purpose

**The guess was wrong, and so was the measurement that replaced it.** The
table below said the corner placement floor was worth up to 17463 wrong
pixels. It is worth **9**. Every one of the six was measured THROUGH a bug in
`fitContours`: when a contour's first run was straight, the `M` was taken from
`lp[0]` instead of the run's own start, drawing a diagonal across the shape.

Re-measured over 68 fixture/tolerance pairs against a corrected build:

| survivor | changes | worst wrong-px change | guard better / worse |
| --- | --- | --- | --- |
| corner placement floor | 25/68 | 9 | 6 / 6 |
| degenerate-handle fallback | 49/68 | 28 | 15 / 17 |
| recursion cap back at 24 | 19/68 | 10 | 0 / 17 |
| no-corner fallback | 34/68 | 23 | 14 / 13 |
| `rdpKeepIdx` keeps everything | 51/68 | 172 | 3 / 25 |

The three that had no measurement — `the no-corner fallback goes`,
`rdpKeepIdx keeps everything`, `Trace to vector stops smoothing` — are all
live. **Nothing was deleted.** Sweep is 24/25 with eight new assertions
(21 → 29).

**Left on purpose: `the recursion cap comes back at 24`.** Cap 24 is better on
17 pairs and worse on 0, worst 10 px, and the 59px bound it was raised to fix
is unchanged either way. A test would pin a constant that earns nothing.

### The fitter: bound HELD, default still on the old route (N+53)

The 59px error-bound overshoot that kept the Schneider fitter opt-in since
N+42 **was the measure, not the fitter.** It took distance to the nearest
flattened VERTEX, so half of every straight run read as error; the logo's
bottom edge is a 119-unit line and 119/2 is 59.5. Measured point-to-SEGMENT:

| merged-arc contour | old measure | real bound |
| --- | --- | --- |
| tol 0.65 / 0.50 / 0.35 | 59.00 px each time | 0.65 / 0.63 / 0.63 px |

A number that does not move across a 2x change in the bound was the tell.
Ground rule 66.

Standing at eps 0.65, corner detection on, bound held on every fixture:

| fixture | old route | fitter |
| --- | --- | --- |
| logo | 399 px / 237 nodes | **242 px / 165 nodes** |
| blob | 205 px / 89 nodes | **132 px / 80 nodes** |
| thin bar | 0 px | **0 px** |
| angular | **122 px / 77 nodes** | 125 px / 90 nodes |

**Two things stand between this and shipping**, and only one is measurable:

1. **The angular fixture** — 90 nodes against 77 for no accuracy gain. Worth
   a look at `fitIsStraight`'s tolerance: the fitter recovers 10 of 18
   straight edges across two rectangles and a star, and the other 8 become
   cubics that happen to lie flat. Recovering them would close the node gap.
2. **Whether a fitted outline is pleasant to EDIT.** Rule 6. No assertion here
   can answer it.

> **CLICK THIS when you want it shipped:** trace a logo-like selection with
> `fitter: "schneider"` and drag a few handles. If it edits well, the flag,
> `the fitter is NOT the default` and the default all move together.

### Tier 1 of the Illustrator gap — COMPLETE ✅ (N+54, N+55, N+56)

Paste in place (`Ctrl+Shift+V`), Paste behind, Select inverse, Select none
(`Ctrl+Shift+A`), Lock all, Unlock all, Show all — all on the canvas context
menu, 15 assertions, sweep 20/20.

**A bug fell out of it:** `Select all` took `state.shapes` whole, so hidden
shapes joined the selection and could be moved or deleted by a keystroke aimed
at what you can see — while the marquee and the Layers panel both excluded
them. One definition now, `selectableIds`. Locked stays selectable on purpose.

**Item 7 SHIPPED (N+55): Join (`Ctrl+J`) and Average anchors (`Ctrl+Alt+J`).**
38 assertions, sweep 60/61, one documented survivor. A circle cut by the knife
and rejoined deviates under 0.05 px from the original — the merge rebuilds the
anchor `knAnchors` took apart rather than refitting anything. `knPathShape`
gained a per-run `closedFlags` argument so Join reuses the knife's box fitting
instead of copying it, and `jnPlan` is the one bridging loop both commands read,
so Average cannot prepare a different pair from the one Join bridges.

Pinned decisions are listed in HANDOFF's N+55 section and are worth reading
before changing any of them: shape-selection input (forced — `pathSel` is a
single anchor), one path closes / two or more bridge and stay open, a merged
seam is a CORNER, the backmost target's id and appearance win (matching
`compoundPath`, NOT a checked claim about Illustrator), and `JOIN_MERGE_EPS`
is 0.05 world px on judgement rather than on a measurement.

**Item 6 SHIPPED (N+56): exact-numeric Rotate / Reflect / Scale.** 22
assertions, sweep 43/43, no survivors. One browser report already folded in
(N+56b): Apply closed the submenu, so repeating a transform cost four actions
instead of one. Reflect about an arbitrary axis is built
on `flipSelection`'s own identity generalised — `M(T) . R(a) = R(2T-a) . M(0)`
— and the suite asserts the two engines agree to 1e-9 at T=0 rather than
trusting it. Nothing rounds: 24 rotations of 15 degrees return every corner to
1e-6, which is the assertion that catches per-step rounding.

Three decisions were pinned and one was FORCED: `gscale` already scales
strokeW, fontSize, cr, corners and radius on a handle drag, so the numeric
scale does the same.

**N+58 REVERSED the no-checkbox decision, and N+56's reason for it was wrong.**
"Scale Strokes & Effects" is a GLOBAL preference in Illustrator, not a field of
the Scale dialog — it governs handle-dragging too. Made global, the objection
(typing must equal dragging) is fully preserved: one flag read by both
`tfScaleOne` and `gscale`. It governs `strokeW` only; radii, `cr` and fontSize
keep scaling either way, because a radius frozen while the box doubles changes
the silhouette. Default ON, persisted, unset key reads ON. One honest limit, stated in the code: a NON-UNIFORM
scale of a ROTATED shape is a shear and this model has nowhere to store one, so
it applies in each shape's own frame — exact at rot 0 only. Uniform is exact at
every angle, which is why the dialog links the fields by default.

**TIER 1 IS COMPLETE.** Items 3, 4, 5 (N+54), 7 (N+55), 6 (N+56). Next is Wave
9, where every item is worth a session on its own.

## Waves 8–11 — the Illustrator gap, scheduled (N+41)

The full comparison is in `ILLUSTRATOR-GAP.md`, built by reading the source
rather than from memory. **Finish Wave 7 first** — Copy to a new image shape,
Cut and Grow/Contract/Feather are still owed, and Feather needs the decision
recorded in the slice-3 entry above. What follows is what comes after.

Two items were struck off during the comparison because they already exist and
building them again would have been the waste this ordering is meant to
prevent: **Offset Path** is in the effects panel, and **the format painter is
Illustrator's eyedropper** for object-to-object appearance. Do not rebuild
either.

### Wave 8 — the small ones. One session, maybe two.

Everything here is self-contained, mostly panel and command work, and none of
it changes the shape model.

- **Stroke cap and join ✅ DONE (N+41).**
- **Custom dash patterns ✅ DONE (N+41).**
- **Paste in Place / Paste in Front / Paste in Back.** `pasteClip` always
  offsets by 30,30 or centres on a point; Illustrator's `Ctrl+Shift+V`,
  `Ctrl+F` and `Ctrl+B` are one argument each on the function that exists.
- **Select Inverse / Select None.** `sel` is a Set over `state.shapes` and the
  hidden/locked rules were already worked out for Select Same.
- **Lock All / Unlock All / Show All.** The per-shape flags exist and the
  Layers panel renders them; only the document-level commands are missing.
- **Exact-numeric Rotate / Reflect / Scale ✅ DONE (N+56).**
- **Average anchors, and Join ✅ DONE (N+55).** `Ctrl+J` / `Ctrl+Alt+J`.

### Wave 9 — the ones worth a session each

- **Knife constraint ✅ DONE (N+57).** Snap a straight cut to the selection's
  nine handles, and to 15-degree steps under Shift, so "cut this exactly in
  half" stops being an eyeball job. Asked for directly. Straight cuts already
  existed — Shift and click-click both gave them — so only WHERE and AT WHAT
  ANGLE were missing. The non-obvious half: a handle sits ON the outline and a
  cut that terminates there is one crossing where a clean pass is two, so the
  segment is extended by 4% of the box diagonal. NOT a pixel count; swept
  across box sizes and asserted to grow with them.
- **Stroke alignment ✅ DONE — inside N+60, outside N+73b.** Not built the way
  this file assumed. Offset Path was measured first and rejected: `offsetPolyXY`
  on a flattened circle has a chord error FLAT in the stroke width (0.8555px at
  hw 1, 4, 10 and 25 alike on a 24-point ring), it disagrees with the renderer's
  own miter rule past the limit, and an inward offset past the inradius inverts
  while staying simple. Inside is done exactly instead, with no geometry: stroke
  at double width, clipped to the shape's own outline. OUTSIDE needs the fill
  and the stroke split onto two elements — clipping one element clips the fill
  too — which lands on gradients, effects, border brushes, width profiles,
  hit-testing and both exporters. That session was N+73b: the element is split,
  the fill drawn unmasked on its own, and only the border carries a MASK that
  removes the outline. Masked rather than clipped because a clip cannot express
  "everything except this", and the primitive branch has markup rather than a
  `d`. Not painted under the fill, because that is exact only for opaque fills.
- ~~**Scissors tool.**~~ SHIPPED in N+75. The geometry was even more nearly
  there than this said: `knSplitChain` already takes cuts as `{seg, t}` and
  already returns a closed path cut once as ONE open run, so nothing was
  written but the click-point -> `{seg, t}` hit-test (`scisNearestOnSegs`,
  `scisHit`) and the tool mode. `knSplitSubpath` was WIDENED to take a
  ready-made cut rather than given a helper, because five harnesses lift it by
  name into an empty scope.
  **The "four places" note was WRONG and is corrected: there are FIVE sibling
  setters** — hand, pen, knife, eraser, shape builder — plus the named
  parameter list in `conn-ports.test.mjs`, which throws rather than failing
  quietly. `scissors.test.mjs` now derives that list from the source, so the
  next tool fails there by name instead of by surprise.
- ~~**Stroke alignment: inside / centre / outside.**~~ SHIPPED — inside in
  N+60, outside in N+73b. The plan written here was WRONG and is left as a
  record of it: this did not need Offset Path or Outline Stroke at all.
  Measured before building, `offsetPolyXY`'s chord error is flat in the stroke
  width — 0.8555px at every one of hw = 1, 4, 10 and 25 on a 24-point circle —
  so an offset-built border on a small shape sits nearly a pixel off the curve
  it belongs to. SVG does all three exactly with no geometry: draw at double
  the width, then clip to the outline for inside or mask it out for outside.
- **Swatches panel with global colours.** A named, document-level swatch that
  updates every user of it when edited. The palette enumeration from N+29 is
  the hard half and is already built.
- **Text on a path.** Already requested in N+23. Arc-length layout, flip to the
  other side, offset along. `FCBlend` already resamples by arc length.
- **Leading, tracking, letter-spacing.** None of the three exists — measured,
  not assumed. SVG reaches letter-spacing and per-line `dy`. **Real kerning
  pairs cannot be reached and should not be promised.**
- **Isolation mode.** Double-click a group to edit inside it with everything
  else dimmed and un-hittable. Nested groups and `Ctrl+click`-to-reach-inside
  already cover part of it, so scope this against what is actually missing
  before starting.
- **Rulers and pull-out guides.** Pro has smart alignment guides during a drag
  but no persistent user-placed guides.
- **A pixel eyedropper on the canvas** — sample a colour out of a placed photo.
  The mask tracer already has the gesture; this points it at the canvas.

### Wave 10 — Pathfinder's second row

Divide, Trim, Merge, Crop, Outline, Minus Back. More feasible than it looks:
`FCBool.buildArrangement` already computes planar faces for the Shape Builder,
which is the hard part. Six commands with genuinely distinct semantics, so it
is a wave and not an afternoon, and each needs its own fixture — a suite that
tests Divide and assumes Trim followed would be the N+10 fault again.

### Wave 11 — the ones that change the model, in dependency order

- **The Appearance panel: multiple fills and strokes per object.** The single
  biggest architectural difference between the two apps. Illustrator objects
  carry a *stack* of appearance attributes; Pro carries one fill and one stroke
  as flat properties. Expressible in SVG by repeating the geometry per
  attribute, but it changes the shape model, the format panel, the exporter,
  the four appearance-carrying lists and every test that reads `s.fill`.
  **Graphic styles and per-stroke effects both sit on top of this** and should
  not be attempted before it.
- **Opacity masks.** A greyscale mask driving transparency. Slice 3 built the
  `<mask>` rendering path for images; this is the vector equivalent and shares
  it.
- **Clipping mask / Draw Inside (5.5).** `<clipPath>` plumbing is already in
  Pro. Listed here because Wave 7 absorbed it and it never came back out.
- **Envelope distort.** `flowcraft-warp.js` and `flowcraft-puppet.js` are in
  the suite already; Pro does not load either.
- **Recolour Artwork.** Depends on swatches landing first.
- **Symbols and instances.** One master, many linked copies. A document-model
  change comparable to the Appearance panel.

### Ruled out, with reasons, so nobody re-opens them

- **Gradient Mesh** — no SVG primitive exists. Illustrator itself exports them
  as rasters. Anything built here would be a raster effect wearing a vector
  name.
- **Live Paint** — needs a planar face model kept live under every edit.
  `buildArrangement` computes faces on demand; maintaining them is a different
  and much larger thing.
- **CMYK, spot colours, overprint, separations** — print colour management. The
  app is sRGB end to end and exports screen SVG and PNG.
- **Perspective grid** — a drawing mode rather than a feature; it touches every
  tool in the app.
- **Linked rather than embedded images** — Pro embeds hrefs deliberately, so a
  document is one self-contained file.
