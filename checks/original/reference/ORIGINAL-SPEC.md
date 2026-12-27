# The original spec — source of truth for Waves 4, 5 and 6

**Read the relevant paragraph here before building any item, rather than the
one-line summary in `BACKLOG.md`.** The backlog is a paraphrase, and the
paraphrase has now lost or distorted things four times:

| item | what the paraphrase did |
| --- | --- |
| 4.5, 4.6, 4.7 | dropped entirely from the Wave 4 list; found by re-reading |
| 4.1a | lost the whole `straight`/`curve` anchor MODE — an interaction mode, not a detail |
| 4.2a | invented a canvas drag gesture the spec does not ask for, pricing an [S–M] item at [M] |
| 9 | paired group naming with clipboard copy; only the first half was checked, and the clipboard path had silently diverged |

This file was absent from the repo until session N+9, when the instruction
"re-read the original spec paragraph before building" could not be followed
because nothing in the zip contained it. It is stored verbatim below.

---

## Reported bugs and requests

- We should add an activation mode for the connector points on the outline to avoid overlapping problems.

- For radial repeat can we customize the anchor (could be the center or one of the edges for lines and flat side shapes)

- after using ctrl+shift+8 on two shapes then press twice it opens the edit shape mode (i can distore the shape freely, but can't add text, on the other hand if i press twice on a basic shape it open the add/edit text mode but can't edit text!

- when i use the blend mode the first and last ones (basic shapes) has the corner tool (c) option and when press twice it opens text edit mode, the in between shapes don't have corner tool or text options but have shapes editing mode.

  Check if it is the same with the slices and Rectangular grids.

- For the shortcuts i got some problems:

  ctrl+v: the system copy override the app's if i copied something outside or took a screenshot the copied anything inside pro or poster... it still paste the one from outside.

  Ctrl+d: doesn't duplicate it just move an object, (maby it cut an object and paste it instead of copy)

  Ctrl+g: when i group selected object i can't edit them together, i no longer have the rotation handle and can't use Alt+drag directly. And the bbox shoul fit all.

---

## 1. CLICK-TO-CLICK LINE & PATH ENGINE

- Disable bounding box rendering EXCLUSIVELY for Line and Path tools. Standard shape primitives (Rectangle, Ellipse) must retain bounding boxes.
- Click 1: Sets Origin Point A.
- Mousemove: Renders live preview segment to cursor position without displaying a bounding box.
- Click 2 (Release): Finalizes segment between Point A and B.
- Click 2 (Drag): Continuously expands segment distance and direction along the drag vector relative to Point A.

## 2. ANCHOR MODES & NODE MANIPULATION TOOL

- Active Anchor Modes: Support 'straight' vs 'curve' modes during drawing:
  * 'straight' mode: Placing points produces sharp nodes and straight line segments.
  * 'curve' mode: Dragging directly generates symmetric handles (handleIn/handleOut). Click-to-click placement automatically fits smooth Bezier curves through nodes.
- Point Conversion: Clicking a node toggles it between 'sharp' (no handles) and 'smooth' (handles aligned).
- Direct Segment Bending: Dragging directly on a curve segment reshapes handles dynamically.
- Live Corners (Sharp Smoothing): For 'sharp' nodes, calculate rounded fillet arcs between adjacent segments based on a `cornerRadius` property.

## 3. VARIABLE WIDTH PROFILE ENGINE

- Support uniform width, presets (oval/width profile 1, wedge, diamond), and custom width points [{t: 0..1, scale: number}].
- Write a contour renderer that converts a path + width profile into offset polygon coordinates using path normal vectors.

## 4. NON-DESTRUCTIVE KNIFE CUT FOR UNFILLED SHAPES

- When cutting across a path with fill === null, split the path at intersection points into distinct open VectorPath objects.
- DO NOT auto-close cut ends or convert open paths into closed shapes. Maintain corner properties, stroke profiles, and editability on remaining pieces.

## 5. SMART 9-POINT INWARD SHAPE SNAPPING

- Empty Space: Hovering in empty space operates as usual (standard drag-creation).
- Target Shape Hover: Hovering over an existing shape renders 9 snap handles (4 corners, 4 midpoints, 1 center).
- Outer Handles: Dragging from any of the 8 outer handles makes it the fixed anchor, creating the new shape constrained inward inside the existing shape.
- Center Handle: Selecting the center handle works for ALL shape types even custom, making the parent shape's center the anchor point for centered/concentric scaling. If shapes are identical, it forms a concentric ring effect.

## 6. CUSTOM BORDER PATTERN BRUSHES

- Extend path stroke rendering to support custom repeating elements (SVG path/icon, text, or image) mapped along path parametric length t with spacing, scale, and tangent rotation controls.

## 7. EXTEND EXISTING BLEND ENGINE (REPLACE SPINE / BLEND ALONG PATH)

- Extend the existing blend system to allow attaching any open/closed VectorPath (line or curve) as a 'spinePath'.
- Update the blend renderer so intermediate steps are positioned along the arc-length C(t) of the attached spinePath instead of a default straight line.
- Add an 'orientToPath' toggle that rotates each blended step to align with the tangent angle of the spine curve at its position.
- Add a smooth color gradient option to look like a conncted shape.

## 8. HOLE FILLING & LAYER UTILITIES

- Shape Builder / Fill Gap: Fill concentric or overlapping unfilled paths using the even-odd winding rule (canvasContext.fill('evenodd')).
- Flatten Group to Image Layer: Rasterize selected vector objects into a single ImageLayer.
- Vectorize: Provide an image tracing module to convert raster images into vector path contours.

## 9. VECTOR EXPORT & CLIPBOARD INTEGRATION (ILLUSTRATOR COMPATIBILITY)

- SVG Exporter: Implement a renderer that compiles internal VectorPath objects into clean, editable SVG document strings (<svg>, <path>, <rect>, <ellipse>, <g>).
- Bézier Mapping: Convert 'sharp' and 'smooth' PathNodes to exact SVG path commands (M, L, C, Z).
- Layer to Group Mapping: Wrap vector layer elements in SVG group tags (<g id="Layer_Name">) to preserve Illustrator layer structures upon opening.
- Vector Copy to Clipboard: Add a helper to write generated SVG strings to navigator.clipboard.writeText(), allowing users to paste (Ctrl+V) editable vectors directly into Adobe Illustrator.

## 10. SMART DRAW-AND-HOLD SHAPE RECOGNITION (AUTO-REFINE)

- Implement a heuristic shape recognizer that analyzes raw freehand pointer coordinates upon stroke release or hold (>300ms).
- Closure Detection: Test Euclidean distance between start and end points to categorize stroke as open vs closed.
- Point Reduction: Apply Ramer-Douglas-Peucker (RDP) algorithm to simplify points and detect sharp corner vertices.
- Primitive Fitting:
  * Open path with high linearity -> Refine to straight Line segment.
  * Closed path with 0 corners and uniform radius -> Refine to Ellipse/Circle.
  * Closed path with 3 corners -> Refine to Triangle.
  * Closed path with 4 corners (~90-degree angles) -> Refine to Rectangle/Square.
- Smooth Replacement: Replace raw stroke array with clean parametric VectorPath geometry instantly.

## 11. ADVANCED TEXTURE, STYLES & EFFECT ENGINE

- Neon & Outer Glows: Multi-pass stroke rendering system with configurable `shadowBlur`, `shadowColor`, and core stroke brightness to produce vibrant neon tubes on shapes and text.
- Pattern & Image Texture Fills: Support image pattern fills (`CanvasPattern`) for leather, fabric, wood, and seamless textures across shapes and text, supporting scale, rotation, and opacity transforms.
- Drop Shadows & Inner Bevels: Configurable drop-shadows (`shadowOffsetX`, `shadowOffsetY`, `shadowBlur`) and inset stroke borders for realistic surface depth.
- Procedural Fur/Edge Displacement: Extrude randomized hair/fur lines along path normal vectors to simulate rough or fuzzy perimeters on text and vector primitives.

## 12. 3D VOLUMETRIC GRADIENT FUR & SCATTER BRUSH ENGINE

- High-Density Spine Sampling: Sample closely spaced points along path C(t) to render continuous 3D volumetric strokes.
- Multi-Stop Color Interpolation: Smoothly interpolate RGB colors along path length t (e.g., Pink -> Yellow -> Green).
- 360-Degree Radial Hair Scatter: Render dense semi-transparent hair strokes extruded radially around the spine center (0-360 degrees) with randomized lengths and alpha transparency.
- 3D Volumetric Depth: Layer radial hair scatter over a soft semi-transparent central core to simulate 3D cylindrical lighting, shadow, and soft plush volume.

## 13. ADVANCED PARAMETRIC LINE TOOLS & CONTINUOUS DUPLICATION

- Parametric Line Primitives: Support interactive drag-to-draw for Line Segment, Quadratic Arc (with normal vector curvature offset), Archimedean Spiral (polar coordinate sampling r = a * theta), and Rectangular/Polar Grid primitives.
- Fixed-Anchor Drag Engine: Base all path generation on an initial anchor point P0 established at pointerdown, adjusting path endpoint P1 dynamically during pointermove.
- Continuous Duplication / Echo Mode ("Tilde ~ Effect"): When continuous copy mode or key modifier is active, emit clones of the active parametric curve into the scene state at dynamic distance thresholds (d > 6px) anchored to P0, producing continuous geometric fan and wing structures.
