# Hands-on verification walkthrough — Pro, session P1

Everything changed in P1 is proved headlessly: 23 assertions on the Mermaid
lap, 33 on the table's formula engine, 14 on the starter wiring, and 59 of 61
sabotages caught. **None of that says the app opens in a browser with its
controls wired.** Pro has 383 `document.` / `addEventListener` / `onclick` call
sites and no automated cover for any of them.

This document is the shortest set of steps that settles the P1 work
specifically. It is not a tour of Pro.

**Every expected value below was COMPUTED by running the shipped functions,
not written from memory.** The Mermaid text in B2 is the literal output of
`copyMermaid` over the document `build()` produces for the `flowchart` starter;
the cell values in C are the literal output of `evalCell`. If the app disagrees
with a value here, one of the two is wrong and it is worth finding out which
before continuing.

Record each step ✅ matches / ❌ differs (write what you saw) / ⬜ couldn't get
there. **A step you skipped is not a step that passed.**

---

## Part A — the starter gallery, which has never once appeared

`FCStarters.init()` was called by no app in this repo, so `_tool` stayed null
and `maybeShow()` returned false every time. Pro now calls it. Everything in
this part is being seen for the first time.

### A1. It appears on a genuinely empty document

1. Open `flowcraft-pro.html` in a browser with **no saved session** — either a
   private window, or clear this origin's IndexedDB first.

**Expected.** After the canvas paints, a modal titled **"Start with…"** with
four cards: Flowchart, System architecture, Mind map, Swimlanes, plus a
**Blank canvas** button.

The timing matters and is the part most likely to be wrong. The gallery is
opened from a `fc-ready` event fired at the end of `init()`, *after* the
IndexedDB restore. If it flashes up and is then covered by a restored document,
or appears before the canvas paints, the ordering is wrong — say so.

### A2. It does NOT appear over existing work

2. Click **Blank canvas**. Draw one rectangle. Reload the page.

**Expected.** The document is restored and **no gallery appears**. (You should
also get the usual "Restored your last session" toast.)

### A3. It appears once per load, not once per action

3. With the gallery open (private window again), press **Escape**, then reload.

**Expected.** Escape closes it; the reload shows it again. It must not reappear
without a reload.

### A4. The Hub's deep links, which have never worked either

4. Open `flowcraft-hub.html`, scroll to the examples, click **Decision
   flowchart**.

**Expected.** Pro opens at `flowcraft-pro.html?starter=flowchart`, **no gallery
appears**, and the canvas holds **5 shapes and 5 connectors**, fitted to view:

| shape | type | text |
|---|---|---|
| 1 | rounded | Start |
| 2 | rect | Do the thing |
| 3 | diamond | Looks right? |
| 4 | rounded | Done |
| 5 | rect | Fix it |

with links `1→2`, `2→3`, `3→4` labelled **yes**, `3→5` labelled **no**, and
`5→2` looping back.

5. Click **System architecture** on the Hub.

**Expected.** Same behaviour, the architecture starter.

6. Edit the address bar to `flowcraft-pro.html?starter=nosuchthing`.

**Expected.** The **gallery appears** — an unknown id must fall through to the
gallery, not leave a blank canvas.

> Not fixed here: the Hub also links `flowcraft-data.html?starter=sample`, and
> Data registers no starters at all, so that one card stays dead. Poster, Proto
> and Schema need the same three lines Pro just got. See PRO-AUDIT.md §5.

---

## Part B — Mermaid, out and back

### B1. Find both doors

7. On the flowchart document from A4, find **Copy as Mermaid** in Pro's own
   export menu, and **Copy as Mermaid** in the cloud/share command palette
   (Ctrl/⌘+K, group "Share" — needs the module to have loaded).

**Expected.** Both exist. **They produce different text**, which is a finding,
not a step failure — see PRO-AUDIT.md §3. Note which menu you used for B2.

### B2. Pro's own export, exactly

8. Use **Pro's** Copy as Mermaid and paste the clipboard somewhere you can read
   it.

**Expected — literally this**, computed by running `copyMermaid` over the
`flowchart` starter's document:

```
graph TD
  n1("Start")
  n2["Do the thing"]
  n3{"Looks right?"}
  n4("Done")
  n5["Fix it"]
  n1 --> n2
  n2 --> n3
  n3 -->|"yes"| n4
  n3 -->|"no"| n5
  n5 --> n2
```

The quotes around `yes` and `no` are new in P1: an unquoted edge label lost its
link on the way back in if it contained a semicolon.

### B3. One lap — the check that found the defect

9. Select all, delete. Open the Mermaid **import** box and paste the text from
   B2. Import.

**Expected.** 5 nodes and 5 links, the toast saying so with **no "unsupported
line(s) skipped"**, and the same five labels and shapes as the table in A4 —
`Start` and `Done` rounded, `Looks right?` a diamond, the other two rectangles.

### B4. The labels that did not survive before P1

10. Rename one box to exactly `step [2]`, another to `Wait; then go`, and a
    third to `100%% done`. Give one connector the label `a|b`. Copy as Mermaid,
    delete everything, paste it back, import.

**Expected.** All three labels come back **character for character**, the
connector label comes back as `a|b`, and nothing is skipped.

Before P1 these came back as `"step [2`, as two nodes with the first labelled
`n1`, as `n1`, and as `a`. If any of that is what you see, the build in the
browser is not the build in this zip.

### B5. Third-party Mermaid still imports

11. Paste this into the import box (it is what the share palette emits — a
    different header and no shape brackets):

```
flowchart TD
    Start["Start"]
    End["End"]
    Start -->|go| End
```

**Expected.** 2 nodes, 1 link labelled `go`. Unquoted edge labels must keep
working — the exporter changed, the importer must read both.

---

## Part C — the table, where a wrong number gets believed

Pro's table editor carries a full formula engine — SUM, AVERAGE, MEDIAN, STDEV,
PERCENTILE, CORREL, SLOPE, RSQ. Nothing in the estate had ever touched it.

### C1. Open one

12. Insert a table. Put `1`, `2`, `3` in A1:A3.

### C2. The percent that was eating the modulo operator

13. In B1 type `=10%3`. In B2 type `=MOD(10,3)`. In B3 type `=50%`.

**Expected.** `1`, `1`, `0.5`.

Before P1, B1 showed **0.13** — the percent rewrite ran before the parser and
turned `10%` into `0.1`, then glued the `3` on. `=(10)%3` showed `1` at the same
time, in the same table.

### C3. An average of nothing is not zero

14. In a fresh column with **no numbers in it** (leave C1:C3 empty), type
    `=AVERAGE(C1:C3)` in D1, `=MEDIAN(C1:C3)` in D2, `=STDEV(C1:C3)` in D3,
    `=SUM(C1:C3)` in D4, `=COUNT(C1:C3)` in D5.

**Expected.** `#ERR`, `#ERR`, `#ERR`, then `0`, `0`.

The last two are correct: an empty sum is zero and an empty count is zero. The
first three used to be zero as well, which reads on screen exactly like a real
measurement. `MIN` and `MAX` already refused.

15. Put the words `alpha`, `beta`, `gamma` in C1:C3 and look again.

**Expected.** Still `#ERR` for the first three.

### C4. The statistics reach the cells

16. Put `1,2,3,4` down A and `3,5,7,9` down B (four rows). Then
    `=CORREL(A1:A4,B1:B4)`, `=SLOPE(B1:B4,A1:A4)`, `=INTERCEPT(B1:B4,A1:A4)`.

**Expected.** `1`, `2`, `1` — B is exactly `2A+1`.

---

## What this walkthrough still does not settle

Honest list, so nobody reads a green walkthrough as more than it is:

* **Everything else in Pro's 383 DOM call sites.** The boolean engine, the pen,
  knife, scissors, eraser, Shape Builder, corner tool, width profiles, gradients,
  layers, the vectorizer and the background remover are all covered headlessly
  and none of them is exercised here.
* **The share palette's Mermaid item** beyond confirming it exists (B1). It is a
  second emitter with different output; deciding what to do about that is
  PRO-AUDIT.md §3, not a browser check.
* **Whether `?starter=` survives the cloud document-swap.** If a cloud project
  loads after `fc-ready`, a deep-linked starter could in principle be replaced.
  Not reproducible headlessly; A4 with a signed-in account would settle it.
* **PNG/PDF export and clipboard image copy**, which need a real canvas.
