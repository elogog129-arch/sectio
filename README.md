# sectio

STL viewer editor for the browser.

## Features

- **STL viewing** — open binary or ASCII STL files via `Open STL` or drag-and-drop; the camera auto-frames the model.
- **Sketch mode** — press `S` or click *Sketch Mode* to start drawing 2D sketches on a chosen plane.
  - Plane selection: **XY**, **XZ**, or **YZ**, each with its own snapping grid.
  - Tools: **Line** (polyline), **Circle** (center + radius), **Rectangle** (two corners), **Polygon** (click vertices, Enter closes), **Arc** (start, end, point on arc).
  - Grid snapping (toggleable), live coordinate readout, undo (`Ctrl+Z`), clear, and `Esc` to cancel the shape in progress.
  - While sketching, left-click draws; orbit with the right mouse button, pan/zoom as usual.

## Run

Serve the repo root with any static server (ES modules need http, not `file://`):

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Stack

Vanilla JS + [Three.js](https://threejs.org/) (loaded via CDN import map). No build step.
