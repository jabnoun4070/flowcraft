# PRO-AUDIT.md — measured inventory of FlowCraft Pro, session P1

Alongside `DATA-AUDIT.md` (D1) and `SCHEMA-AUDIT.md` (S1). Pro is 45% of this
codebase by size — 1.43 MB, 26,284 lines, 656 top-level functions — and had
never had one.

The brief was: find what Pro actually does from the source, find which of its
outputs can be executed or re-imported and whether they survive one lap, find
the silent-wrong-answer faults, and find which suites can be swept. Everything
below is measured. Where a number came from the brief rather than from this
session it says so.

---

## 0. Baseline and what changed

```
before   170 suites / 0 failures, in sync
after    173 suites / 0 failures, in sync
new      _sabotage-pro-audit.mjs   59/61 caught, 2 documented survivors
```

Files edited: `flowcraft-pro.html` only. `flowcraft-vectorize.js`,
`flowcraft-export.js` and `flowcraft-cloud-ui.js` are untouched, so none of the
shared-module controls were needed and the four functions duplicated into
`flowcraft-quickactions.js` (`vecTraceOpts`, `bgrValues`, `vecSvgMarkup`,
`bgrAdvice`) are byte-identical to what H5 shipped —
`hub-quickactions.test.mjs` is unaffected.

---

## 1. What Pro is, from the source

Six subsystems, by function-name family, with the count of top-level functions
in each:

| family | n | what it is |
|---|---|---|
| geometry & path editing | ~180 | boolean ops, offset, knife/scissors/eraser, corners, width profiles, Shape Builder, blend, warp |
| raster | ~60 | `bgr*` background remover, `msk*` mask trace, `pix*` pixel selection, `vec*` vectorize |
| document & UI | ~200 | shapes, groups, layers, pages, connectors, panels, menus, minimap |
| **table & statistics** | ~25 | a spreadsheet: `evalCell`, `evalArith`, `AGG_FNS`, `quantile`, `pearson`, `linreg`, charts |
| **diagram interchange** | ~10 | Mermaid in and out, `FC_GRAPH`, `copyPyTorch` |
| **ML diagrams** | ~10 | `mlGraph`, `mlSummary` shape/parameter inference, PyTorch emitter |

The last three are the interesting ones and are the reason rule 108 points at
Pro after all. **Pro is not only a drawing tool.** It contains a formula engine
whose numbers a user reads the way they read Data's, a graph-interchange pair
that has to survive a lap, and a code generator.

---

## 2. Outputs that can be executed or re-imported

Rule 133: reading generated output is not running it. Pro's outputs, sorted by
whether a lap is possible at all:

| output | lap possible? | state |
|---|---|---|
| **Mermaid** (`copyMermaid` → `parseMermaid`) | **yes, pure JS** | **broken; fixed in P1 — §3** |
| document JSON (`saveJSONFile` → open) | yes | not yet probed |
| clipboard payload (`clipPayload` → `clipParse`) | yes | not yet probed |
| **PyTorch** (`copyPyTorch`) | needs Python | **never executed — §6** |
| SVG export → SVG import | needs a DOM (`DOMParser`) | browser-only |
| PNG / PDF export | needs a canvas | browser-only |

### The Mermaid lap, and what it found

`copyMermaid` and `parseMermaid` were referenced by **zero of 170 suites**. One
lap over eleven ordinary labels: **six did not come back.**

| label out | came back as |
|---|---|
| `step [2]` | `"step [2` + rest of statement dropped |
| `cost > {x}?` | `"cost > {x` |
| `retry (twice)` | `"retry (twice` |
| `Wait; then go` | **two** nodes, the first labelled `n1` |
| `100%% done` | `n1` |
| edge label `a\|b` | `a` |
| edge label `semi;colon` | **the link disappeared** |

The exporter was the correct side throughout: it quotes labels, which is what
Mermaid wants. The importer ran its comment strip, its statement split and its
node match as plain string operations that know nothing about quoting, so it
stopped at the first bracket regardless. The import toast reported
"Imported N nodes and M links" and never mentioned the damage.

**This is the Schema defect in a different costume** — `VARCHAR(255) NOT NOT
NULL` was found by executing the DDL; this was found by re-importing the
Mermaid. Text-matching the emitted output could never have found either: every
one of the six exports above is well-formed.

**Fixed in P1.** Four helpers — `mmdQuoteMask`, `mmdStripComment`,
`mmdSplitStmts`, `mmdQuotedNode` — are now the only place that knows where the
quotes are, and the exporter quotes edge labels and entity-encodes a pipe (which
is the delimiter and cannot be represented raw). Covered by
`pro-mermaid-roundtrip.test.mjs`, 23 assertions, swept.

### Mechanical footnote: why nothing had ever lifted it

The repo's usual `grab(name)` walks the source counting `{` and `}`.
`parseMermaid`'s `NODE_RE` contains `\{\{([^}]*)\}\}`, so the counter stops
inside the regex and `new Function` throws a SyntaxError — which reads like
"this function cannot be lifted" rather than "the counter is wrong". That is a
plausible mechanical reason for the zero coverage. `tests/_lift.mjs` now has a
lifter that skips strings, template substitutions, comments and regex literals.
Rule 164.

---

## 3. Two Mermaid emitters, both reachable, disagreeing

Pro answers "Copy as Mermaid" two different ways depending on which menu you
use:

| | `copyMermaid` (Pro's own menu) | `FCShareOut.toMermaid` (share palette, via `window.FC_GRAPH`) |
|---|---|---|
| header | `graph TD` | `flowchart TD` |
| node ids | `n1…nN` | derived from the label |
| shapes | eight bracket forms | **every node a rectangle** |
| labels | full, `<br/>` for newlines | **first line only** |
| edges | dash/arrow styles preserved | every edge `-->` |
| `text` shapes | included | excluded |
| covered by a suite | not until P1 | yes, `mermaid-dot.test.mjs` |

The tested one is the lossy one. This is the `pearson` shape a fourth time
(rules 53, 117, 124): the classic script in the HTML cannot ES-import from
`flowcraft-share.js`, so the capability was written twice.

**Raised, not acted on** — it reaches `flowcraft-cloud-ui.js` and
`flowcraft-cloud-ui-pro.js`, which Poster, Proto and Schema also load. The two
options, costed:

* **Point the palette at Pro's emitter.** `FC_GRAPH` becomes a richer contract
  (`{id,label,type}` plus edge style) and `toMermaid` learns brackets. Touches
  one shared module and three other apps' graph views. Half a session, and
  every app's Mermaid output changes.
* **Delete the palette's Mermaid and DOT items for apps that have their own.**
  Ten minutes, but Proto and Schema then lose DOT export entirely.

Your call. Filed in `BACKLOG.md`.

---

## 4. Silent-wrong-answer faults (rule 108)

Pro's `pearson`, `quantile`, `linreg` and `sampleStd` agree with independent
implementations to 1e-12; the arithmetic parser gets precedence, associativity,
`#DIV/0!`, `#CYCLE`, `#REF` and `#VALUE` right. Two faults, both fixed, both of
the kind that gets believed:

**`=10%3` returned 0.13.** `numExpr` rewrote *any* `<digits>%` to a division by
a hundred before `evalArith` ever saw the expression, so `10%` became `0.1` and
the `3` was glued on. `evalArith` implements `%` as modulo — with a `#DIV/0!`
guard on it — and `=(10)%3` and `=MOD(10,3)` both returned `1` **in the same
table at the same time**. The rewrite now requires that the `%` is not followed
by something that starts an operand.

**An average of nothing was zero.** `AVERAGE`, `AVG`, `MEAN`, `MEDIAN`,
`STDEV`, `STDEVP`, `VAR` and `VARP` all returned `0` over a range containing no
numbers — blank cells, or a column of words. `MIN` and `MAX` already returned
`NaN` so it surfaces as `#ERR`, and the comment on that line says why: *"0 would
look like a real minimum"*. The same argument applies unchanged to the other
eight and had not been applied. `SUM` and `COUNT` are left at `0`, which is the
right answer for both.

Covered by `pro-sheet-formulas.test.mjs`, 33 assertions, swept.

### A third `pearson`, and a second `quantile`

Rules 53/117/124 track two `pearson`s, in `flowcraft-data.html` and
`flowcraft-dataml.js`. **There is a third, in Pro**, plus a second `quantile`,
and the contracts differ:

| | Data | Pro |
|---|---|---|
| `pearson` minimum n | 3, else `null` | 2, else `NaN` — `=CORREL` over two points returns `1` |
| `quantile` input | must be pre-sorted (the parameter is named `sorted`) | sorts internally |
| `quantile` of empty | `null` | `0` |

Rule 124 says that when the same structural workaround appears a third time,
cost the real fix out loud. **Raised, not acted on.** The fix is the one rule
124 already named: a small shared contract block inlined by `sync-inline.mjs`
exactly as the engines are, holding `pearson`, `quantile`, `sampleStd` and
`linreg`, with one documented answer per edge case. Roughly a session, touching
three apps and their suites. The alternative — a fourth agreement assertion — is
the move rule 124 says to stop reaching for by reflex.

---

## 5. Reachability (rules 50, 143, 144)

**`FCStarters.init()` was called by no app.** Confirmed against all six HTML
files: Pro, Poster, Proto and Schema call `register()` and stop; nothing calls
`init`, `maybeShow` or `fromURL`, and Pro contained no `URLSearchParams` at all.
`_tool` stayed null, `_sets[null]` was undefined, `maybeShow()` returned false
every time. Four apps' first-run experience and every Hub `?starter=` link had
never worked.

**Fixed in Pro.** The wiring is three lines in the starters module plus a
`fc-ready` announcement at the end of `init()`. The announcement is not
decoration: the gallery has to decide whether the document is empty *after* the
IndexedDB restore, and module-evaluation time is far too early — a naive
`maybeShow()` at the bottom of the module would have popped the gallery over a
restored document about half the time.

**The other three apps need the same three lines.** They are one-line-per-app
edits and I did not make them, because Poster, Schema and Proto were out of
scope this session. Each needs its own `isEmpty` — Poster's document is
`doc.items`, Proto's is `doc.screens`, Schema's is its table list — and each
needs the same "wait for the restore" question answered for its own startup.

**And one that the fix does not reach:** the Hub links
`flowcraft-data.html?starter=sample`, and **Data registers no starters at all**.
That card stays dead until Data grows a `FCStarters.register("data", …)`. The
other six Hub links name ids that exist (pro: `architecture`, `flowchart`;
schema: `shop`, `saas`; proto: `onboarding`; poster: `academic`).

Rule 144 note: the gallery does not *own* anything here — every starter it
builds is a document, not a feature — so nothing durable was locked behind
onboarding. A palette entry that reopens it (`FCStarters.open()` exists) is
filed in the backlog, not built.

### The wider reachability grep

Every one of Pro's 656 top-level functions has at least one call site in the
file. Twelve looked orphaned to a crude scan and all twelve were false
positives — their call sites sit inside the following function's line range.
This is a weaker result than it sounds: it establishes that nothing is
*textually* orphaned, not that a user can get there. The `FCStarters` case
proves the difference — every one of those calls existed and the door was still
shut. **Nothing in this estate measures reachability**, and P1 did not change
that; it fixed the one instance that had already been measured by hand.

---

## 6. What has never been executed: the PyTorch emitter

`copyPyTorch` walks `mlGraph()` in topological order and emits an
`nn.Sequential` stack. Nothing has ever run its output, and two things about it
are visible from the source alone:

* Unknown dimensions are emitted as `«?»` — e.g. `nn.Linear(«?», 128)` — which
  is **not valid Python**. Deliberate as a placeholder, but it means "the
  output parses" can never be a blanket assertion; it has to be conditional on
  the graph being fully specified.
* `mlSummary` infers shapes channels-**last** (`[H,W,C]`) while `nn.Conv2d`
  takes channels-**first**. The emitter reads `inS[2]` for `in_channels`, which
  is consistent with the diagram's convention and inconsistent with the tensor
  the generated model would actually receive.

The probe that would settle it, and that I did not have room for: run the
emitted stack over a stub `nn` implementing real shape semantics and compare the
resulting shape to what `mlSummary` printed on screen. Two independent
computations of the same fact, which is exactly what caught Schema. Filed.

Also unexamined and worth a look on the same axis: `parseDims` extracts *any*
positive numbers from a string and `mlSummary` falls back to
`parseDims(s.text)`, so an input node named `ResNet50` is read as a tensor of
shape `[50]`.

---

## 7. The test estate around Pro

### The counts, reconciled

The brief and my own first measurement disagreed on every figure. All five
differences are now explained, and one of them matters:

| | brief | measured | why they differ |
|---|---|---|---|
| suites referencing `flowcraft-pro.html` | 117 | 118 | `hub-quickactions.test.mjs`, added in H5 after the brief was written |
| of those, hardcoding the path | 66 | 68 | the same suite, plus `audit-fixes.test.mjs`, which names the file inside a URL string (`safeNext("flowcraft-pro.html?id=abc")`) and never opens it |
| sweeps reading `FC_PRO` | 56 | **43** | 56 is the OCCURRENCE count, 43 is the FILE count |
| sweeps reading `FC_VEC` | 25 | **17** | same |
| sweeps reading `FC_BOOL` | 5 | **3** | same |

`grep -o FC_PRO _sabotage-*.mjs | wc -l` gives exactly 56 on the pre-P1 tree;
`grep -l … | wc -l` gives 43. Same for 25/17 and 5/3, exactly. A sweep names the
variable once where it builds the env and once more where it validates or
documents it, so the occurrence count runs about 1.3x the file count.

**This is not a bookkeeping detail.** "56 sweeps can reach Pro" and "43 sweeps
can reach Pro" are different statements about how much of a 1.43 MB file is
defended, and the smaller one is true. Rule 162 says a grep has to show you the
line rather than a count; the sibling is that **a count without its unit is not
a measurement** — files, lines and occurrences are three different numbers and
only one of them answers "how many sweeps".

Also measured:
* Two suites read Pro through `FC_PRO` but hardcode a **second** source:
  `bg-remove.test.mjs` (`flowcraft-vectorize.js`) and `pro-asset-search.test.mjs`
  (`flowcraft-icons.js`). Rule 123: those second files have never been
  sabotaged through those suites.
* The 68 unsweepable suites remain unsweepable — but they are no longer
  unconfirmed. See below.

### Do the unsweepable suites score at all?

The brief said nobody had ever confirmed one of the 66 would go red if the code
were wrong, and told me to sabotage one by hand before trusting it. I did seven,
by hand, in a scratch copy — patch `flowcraft-pro.html` in place, run the one
suite, restore:

| suite | sabotage | result |
|---|---|---|
| `pro-tools.test.mjs` | `polyArea` returns 1 | RED 29/1 |
| `path-corners.test.mjs` | `mergeStraddledCorners` returns `[]` | RED 1/7 |
| `release-compound.test.mjs` | `compoundIslands` returns `[]` | RED 1/5 |
| `snap9.test.mjs` | `snap9Point` returns null | RED 16/3 |
| `resize-centre.test.mjs` | `centreAnchorOn` returns null | RED 19/1 |
| `pen-tool.test.mjs` | `constrainToAxis` is the identity | RED 4/24 |
| `pen-tool.test.mjs` | `cornerJoinCubic` returns null | **GREEN 28/0** |

**Six of seven scored.** So the hardcoded suites are not decorative — they can
see a fault, they simply cannot be pointed at a patched copy, which is what
makes converting them worth a session rather than a rewrite.

The green one is the finding. `pen-tool.test.mjs` lifts `cornerJoinCubic` and
`pathCornerCut` into its scope (one line, alongside four other names) and
asserts nothing that depends on either. Neutering both leaves it at 28/0. Six
suites "reference" `cornerJoinCubic`; running the same sabotage against all six
shows **two** of them go red. The function is covered — but *by two suites, not
six*.

**A suite that lifts a function is not a suite that tests it**, and every
coverage figure in this estate derived from grepping for a name is inflated by
that difference. It is the same shape as rule 73, one level in: rule 73 is about
a suite that cannot be pointed at the sabotaged source, this is about a suite
that reads the sabotaged source and asserts nothing on it either way.

### The two documented survivors

Both measured as differences no input can reach, not gaps (rules 27, 93, 151):

* **"a whole-column range runs one row past the table."** `A:A` expands to
  `A1:A<lastRow>`; adding 1 changes nothing because `expandRange` clamps to the
  real table and the `#REF` test uses the range's *minimum*. Measured over
  **720** table/range/function combinations: **0 differ**.
* **"a nested call that never resolves falls through to the scalar parser."**
  Removing the guard leaves an expression still containing `(`, which
  `evalArith` rejects, so the answer is `#ERR` either way. Measured over 8
  unresolvable expressions: **0 differ**.

Rule 151 says a redundant guard is a claim the next reader has to verify. Both
lines could go. I have not deleted them — the `lastRow` line carries a
correctness comment that is worth keeping and the guard is one line — but they
are named here so a future sweep survivor is not re-investigated from scratch.

---

## 8. What P1 leaves for P2

In the order I would take them:

1. **The document-JSON and clipboard laps** — the two remaining pure-JS
   round trips, same probe shape as the Mermaid one, probably an hour each.
2. **Execute the PyTorch output** (§6) against a shape-semantics stub.
3. **Convert the 68 unsweepable suites** (§7). Six of seven now confirmed able
   to score, so the work is conversion, not rewriting.
4. **Audit the lift-versus-assert gap** (§7). Grepping a function name
   overstates its cover; the honest measure is a hand sabotage per name.
5. **Decide §3 and §4's duplications** — both are yours, both are filed.
