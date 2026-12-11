import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { SketchManager } from "./sketch.js";

const viewport = document.getElementById("viewport");
const statusHint = document.getElementById("status-hint");
const statusCoords = document.getElementById("status-coords");
const btnSketch = document.getElementById("btn-sketch");
const btnOpen = document.getElementById("btn-open");
const fileInput = document.getElementById("stl-file");
const planeSelect = document.getElementById("plane-select");
const toolbar = document.getElementById("toolbar");
const btnUndo = document.getElementById("btn-undo");
const btnClear = document.getElementById("btn-clear");
const chkSnap = document.getElementById("chk-snap");
const btnExtrude = document.getElementById("btn-extrude");
const extrudeDepth = document.getElementById("extrude-depth");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x16181c);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
camera.position.set(120, 90, 120);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
viewport.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.HemisphereLight(0xffffff, 0x30343c, 1.1));
const dir = new THREE.DirectionalLight(0xffffff, 1.4);
dir.position.set(100, 180, 120);
scene.add(dir);

const worldGrid = new THREE.GridHelper(400, 100, 0x3a4150, 0x242932);
scene.add(worldGrid);

const modelGroup = new THREE.Group();
modelGroup.name = "models";
scene.add(modelGroup);

let sketchMode = false;

const sketch = new SketchManager({
  scene,
  camera,
  domElement: renderer.domElement,
  controls,
  onStatus: (msg) => { statusHint.textContent = msg; },
  onCoords: (msg) => { statusCoords.textContent = msg; },
});

function resize() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener("resize", resize);
resize();

function frameObject(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const dist = maxDim * 2.2;
  camera.position.copy(center).add(new THREE.Vector3(dist * 0.7, dist * 0.55, dist * 0.7));
  controls.target.copy(center);
  controls.update();
}

function loadSTL(buffer, name) {
  let geometry;
  try {
    geometry = new STLLoader().parse(buffer);
  } catch (err) {
    statusHint.textContent = `Failed to parse ${name}: ${err.message}`;
    return;
  }
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0x9fb2c8, metalness: 0.1, roughness: 0.65 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  modelGroup.clear();
  modelGroup.add(mesh);
  frameObject(mesh);
  statusHint.textContent = `Loaded ${name} — ${geometry.attributes.position.count / 3} triangles.`;
}

function openFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => loadSTL(reader.result, file.name);
  reader.readAsArrayBuffer(file);
}

btnOpen.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  openFile(fileInput.files[0]);
  fileInput.value = "";
});

viewport.addEventListener("dragover", (e) => {
  e.preventDefault();
  viewport.classList.add("droppable");
});
viewport.addEventListener("dragleave", () => viewport.classList.remove("droppable"));
viewport.addEventListener("drop", (e) => {
  e.preventDefault();
  viewport.classList.remove("droppable");
  openFile(e.dataTransfer.files[0]);
});

function setSketchMode(on) {
  sketchMode = on;
  sketch.setEnabled(on);
  worldGrid.visible = !on;
  btnSketch.classList.toggle("active", on);
  planeSelect.classList.toggle("hidden", !on);
  toolbar.classList.toggle("hidden", !on);
}

function setActiveTool(tool) {
  sketch.setTool(tool);
  toolbar.querySelectorAll(".tool").forEach((b) => b.classList.toggle("active", b.dataset.tool === tool));
}

btnSketch.addEventListener("click", () => {
  setSketchMode(!sketchMode);
  if (sketchMode) setActiveTool("line");
});

planeSelect.querySelectorAll(".plane-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    sketch.setPlane(btn.dataset.plane);
    planeSelect.querySelectorAll(".plane-btn").forEach((b) => b.classList.toggle("active", b === btn));
  });
});

toolbar.querySelectorAll(".tool").forEach((btn) => {
  btn.addEventListener("click", () => setActiveTool(btn.dataset.tool));
});

btnUndo.addEventListener("click", () => sketch.undo());
btnClear.addEventListener("click", () => sketch.clear());
chkSnap.addEventListener("change", () => sketch.setSnap(chkSnap.checked));

const EXTRUDE_BASIS = {
  XY: { map: (u, v) => [u, v], ex: [1, 0, 0], ey: [0, 1, 0], ez: [0, 0, 1] },
  XZ: { map: (u, v) => [v, u], ex: [0, 0, 1], ey: [1, 0, 0], ez: [0, 1, 0] },
  YZ: { map: (u, v) => [u, v], ex: [0, 1, 0], ey: [0, 0, 1], ez: [1, 0, 0] },
};

const solidMaterial = new THREE.MeshStandardMaterial({ color: 0xffb454, metalness: 0.1, roughness: 0.6 });

function ensureCCW(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area < 0 ? pts.slice().reverse() : pts;
}

function extrudeSketch() {
  const loops = sketch.getClosedLoops();
  if (loops.length === 0) {
    statusHint.textContent = "Nothing to extrude — draw a circle, rectangle, polygon, or ellipse first.";
    return;
  }
  const depth = Math.max(parseFloat(extrudeDepth.value) || 0, 0.1);
  const spec = EXTRUDE_BASIS[sketch.planeName];
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(...spec.ex),
    new THREE.Vector3(...spec.ey),
    new THREE.Vector3(...spec.ez)
  );
  loops.forEach((loop) => {
    const shape = new THREE.Shape(
      ensureCCW(loop).map(([u, v]) => {
        const [sx, sy] = spec.map(u, v);
        return new THREE.Vector2(sx, sy);
      })
    );
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geo.applyMatrix4(basis);
    const mesh = new THREE.Mesh(geo, solidMaterial);
    mesh.name = `extrusion-${modelGroup.children.length}`;
    modelGroup.add(mesh);
  });
  statusHint.textContent = `Extruded ${loops.length} shape${loops.length > 1 ? "s" : ""} to depth ${depth} along the ${sketch.planeName} plane normal.`;
}

btnExtrude.addEventListener("click", extrudeSketch);

window.addEventListener("keydown", (e) => {
  const target = e.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
  if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    setSketchMode(!sketchMode);
    if (sketchMode) setActiveTool("line");
  }
});

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
