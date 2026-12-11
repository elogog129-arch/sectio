# SECTIO

A browser-based 3D CAD model viewer and cross-section inspector. Explore sample assemblies, import STL or OBJ models, adjust a cutting plane, inspect internal layers, and measure geometry in an interactive Three.js viewport.

## Features

- **Sample assemblies:** Turbo piston and cylinder, torus knot and plasma core, geodesic cryo-sphere, and hydraulic spool valve.
- **STL and OBJ import:** Load a local model using the import button or drag and drop it into the viewer.
- **Cross-section inspection:** Slice along the X, Y, or Z axis; adjust the plane offset and tilt; flip the cut direction; and customize the plane and cap display.
- **Model inspection:** Switch between solid, wireframe, and X-ray views; show dimensions and the grid; and measure distances between points.
- **Assembly tools:** Explode multi-part samples, toggle part visibility, and inspect layers.
- **CAD Studio:** Add box, cylinder, sphere, cone, torus, or wedge primitives, then transform and manage bodies.
- **Camera controls:** Orbit around the model and jump to isometric, front, top, or right views.

## Getting started

This repository is a single-page application. There is no build step or package installation required.

1. Clone or download this repository.
2. Open `sectio-cad-viewer.html` in a modern browser, or serve the repository with a static web server and open that file in the browser.
3. Choose a sample assembly or select **Import .STL / .OBJ** to load a local model.

The page loads Three.js, OrbitControls, Tailwind CSS, and fonts from third-party CDNs, so an internet connection is required unless those dependencies are made available locally. WebGL must be enabled in the browser.

## Using the viewer

- **Navigate:** Drag to orbit, scroll to zoom, and use the camera preset buttons for standard views.
- **Slice:** Use the Cross-Section Slicer panel to enable slicing, select an axis, and adjust the offset or tilt. Use **Cut in Half (50%)** to center the cut.
- **Measure:** Enable **Measure**, then click two points on the model or cross-section. Use **Clear** to remove measurements.
- **Edit bodies:** In CAD Studio, add a primitive, select a body, and adjust its position, rotation, or scale. Duplicate, center, or delete the selected body.
- **Inspect assemblies:** Adjust the explode control and use the parts list to show or hide individual parts.
- **Reset:** Use the reset control in the top toolbar to restore the view.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `C` | Toggle slicing |
| `F` | Flip the cutting side |
| `X`, `Y`, `Z` | Select the cutting axis |
| `Space` | Set the cut to 50% |

## Tech stack

- HTML, CSS, and JavaScript
- [Three.js](https://threejs.org/) (r128) and OrbitControls
- [Tailwind CSS](https://tailwindcss.com/) via CDN

## Project structure

```text
.
├── README.md
└── sectio-cad-viewer.html
```

## Contributing

Bug reports and improvements are welcome. For changes, describe the issue or feature, include clear steps to reproduce or verify it, and test the viewer in a modern WebGL-capable browser.

## License

No license is currently specified. Unless a license is added to the repository, all rights remain with the copyright holder; check with the project owner before redistributing or reusing the code.
