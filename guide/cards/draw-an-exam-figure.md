---
app: FlowCraft
name: Draw a figure for an exam
since: 2.5
where: Tools, Exam figure. Or Ctrl+Shift+M, then the tab Exam figure
needs: nothing. For unusual requests, a model (the program offers it)
see: take-a-figure-of-a-book
chapter: Draw
go: 
ask: exam figure flowcraft
fr: Dans FlowCraft : Outils, puis Exam figure.
ar: في FlowCraft: الأدوات ثم Exam figure.
---

**What.** A circuit, logic gates, an automaton, a graph or a binary tree, from a few words in French, English or Arabic, or from a short text. One figure is for the students, one has the answers.

**When.** You write an exam or a course and need a clean figure whose answers are right.

**Steps.**
1. Open the tab **Exam figure**, say which figure you need and press **Draw it**.
2. Compare the text of the figure with your request. Change it if needed, or start from an example.
3. Choose what the students do not see, for example **Hide the letters**.
4. Choose **For the students** or **With the answers**, then press **Put it on the page**. Every part can be moved.
5. To change the text later, choose a part of the figure on the page and open the tab again.

**Example.** *A circuit with a 12 V battery, R1 = 4 Ω in series with R2 = 6 Ω and R3 = 3 Ω in parallel* gives `E 12 V - R1 4 Ω - (R2 6 Ω | R3 3 Ω)`. With the answers: 6 Ω, 2 A, and the voltage and current of each resistor.

**Good to know.** What stands in `{ }` is for the answers only: `R3 {3 Ω}`, `q0 -{a}-> q1`, `bst: 50 30 70 {45}`. A whole arrow in `{ }` is not drawn for the students at all. An automaton can be given by its words: `accept: ends with ab and even number of a`, or by an expression: `regex: (a|b)*ab`. The answers are calculated, not written by a model.

**Limits.** Circuits have to be made of series and parallel parts, with the source in the main loop. At most 24 parts or circles. If a model wrote the text, compare it with your request.
