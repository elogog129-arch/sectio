import * as THREE from "three";

export const SKETCH_TOOLS = ["select", "line", "circle", "rectangle", "polygon", "arc", "ellipse"];

export const CLOSED_TYPES = ["circle", "rectangle", "polygon", "ellipse"];

const SNAP_STEP = 1;
const LIFT_EPSILON = 0.02;
const ARC_SEGMENTS = 48;
const PREVIEW_COLOR = 0xffd166;
const SKETCH_COLOR = 0x4da3ff;
const SELECTED_COLOR = 0xffa94d;
const PICK_RATIO = 0.015;

const PLANES = {
  XY: { u: "x", v: "y", n: new THREE.Vector3(0, 0, 1) },
  XZ: { u: "x", v: "z", n: new THREE.Vector3(0, 1, 0) },
  YZ: { u: "y", v: "z", n: new THREE.Vector3(1, 0, 0) },
};

const TOOL_STEPS = {
  select: ["Click an entity to select it", "Drag to move, Del to delete, Esc to deselect"],
  line: ["Click to add line vertices", "Enter or double-click to finish, Esc to cancel"],
  circle: ["Click to set the center", "Click again to set the radius"],
  rectangle: ["Click to set the first corner", "Click again to set the opposite corner"],
  polygon: ["Click to add vertices", "Enter or double-click to close the polygon (3+ points)"],
  arc: ["Click the arc start point", "Click the arc end point", "Click a third point on the arc"],
  ellipse: ["Click to set the center", "Click again to set the bounding-box corner"],
};

function circleFrom3Points(a, b, c) {
  const ax = a[0], ay = a[1], bx = b[0], by = b[1], cx = c[0], cy = c[1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  let a0 = Math.atan2(ay - uy, ax - ux);
  let a1 = Math.atan2(by - uy, bx - ux);
  let a2 = Math.atan2(cy - uy, cx - ux);
  const norm = (t) => (t % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const ccw = norm(a2 - a0) <= norm(a1 - a0) + 1e-9;
  if (!ccw) [a0, a1] = [a1, a0];
  let span = norm(a1 - a0);
  if (span < 1e-9) span = 2 * Math.PI;
  return { cx: ux, cy: uy, r, a0, span };
}

export class SketchManager {
  constructor({ scene, camera, domElement, controls, onStatus, onCoords }) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.controls = controls;
    this.onStatus = onStatus;
    this.onCoords = onCoords;

    this.enabled = false;
    this.planeName = "XY";
    this.tool = "select";
    this.snap = true;
    this.entities = [];
    this.current = null;
    this.selectedIndex = -1;
    this.dragging = false;
    this.dragOrig = null;
    this.dragStartRaw = null;
    this.hoverRaw = null;

    this.group = new THREE.Group();
    this.group.name = "sketches";
    this.group.visible = false;
    this.scene.add(this.group);

    this.grid = null;
    this.cursor = null;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.planeMath = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.hover2D = null;

    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onDoubleClick = () => this.handleDoubleClick();
    this._onPointerUp = () => this.stopDrag();
    this._onKeyDown = (e) => this.handleKeyDown(e);

    domElement.addEventListener("pointermove", this._onPointerMove);
    domElement.addEventListener("pointerdown", this._onPointerDown);
    domElement.addEventListener("dblclick", this._onDoubleClick);
    domElement.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("keydown", this._onKeyDown);
  }

  setPlane(name) {
    if (!PLANES[name] || this.planeName === name) return;
    this.planeName = name;
    this.cancelCurrent();
    this.rebuildGrid();
    this.redraw();
    this.updateHint();
  }

  setTool(tool) {
    if (!SKETCH_TOOLS.includes(tool)) return;
    this.stopDrag();
    this.cancelCurrent();
    this.tool = tool;
    this.updateHint();
  }

  setSnap(on) {
    this.snap = on;
  }

  setEnabled(on) {
    this.enabled = on;
    this.group.visible = on;
    this.cancelCurrent();
    if (on) {
      this.rebuildGrid();
      if (!this.cursor) this.buildCursor();
      this.controls.mouseButtons.LEFT = null;
    } else {
      this.destroyGrid();
      this.destroyCursor();
      this.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    }
    this.updateHint();
  }

  undo() {
    if (this.current && this.current.points.length > 0) {
      this.current.points.pop();
      if (this.current.points.length === 0 && this.currentNeedsFirstClick()) this.current = null;
      this.redraw();
      return;
    }
    if (this.entities.length > 0) {
      this.entities.pop();
      this.clampSelection();
      this.redraw();
    }
  }

  clear() {
    this.cancelCurrent();
    this.entities = [];
    this.selectedIndex = -1;
    this.redraw();
  }

  clampSelection() {
    if (this.selectedIndex >= this.entities.length) this.selectedIndex = this.entities.length - 1;
  }

  deleteSelected() {
    if (this.selectedIndex < 0) return;
    this.entities.splice(this.selectedIndex, 1);
    this.clampSelection();
    this.redraw();
  }

  currentNeedsFirstClick() {
    return ["circle", "rectangle", "arc"].includes(this.tool) ||
      this.tool === "line" || this.tool === "polygon";
  }

  handlePointerMove(event) {
    if (!this.enabled) return;
    const p = this.pointOnPlane(event);
    if (!p) return;
    this.hoverRaw = p;
    if (this.dragging) {
      const du = p[0] - this.dragStartRaw[0];
      const dv = p[1] - this.dragStartRaw[1];
      const entity = this.entities[this.selectedIndex];
      if (entity) entity.points = this.dragOrig.map((q) => [q[0] + du, q[1] + dv]);
      this.redraw();
      return;
    }
    this.hover2D = this.snap ? [Math.round(p[0] / SNAP_STEP) * SNAP_STEP, Math.round(p[1] / SNAP_STEP) * SNAP_STEP] : [p[0], p[1]];
    this.moveCursor();
    if (this.onCoords) this.onCoords(this.formatPoint(this.hover2D));
    if (this.current) this.updatePreview();
  }

  handlePointerDown(event) {
    if (!this.enabled || event.button !== 0) return;
    if (this.tool === "select") {
      const hit = this.hitTest(this.hoverRaw);
      if (hit >= 0) {
        this.selectedIndex = hit;
        this.startDrag();
      } else {
        this.selectedIndex = -1;
      }
      this.redraw();
      return;
    }
    if (!this.hover2D) return;
    const pt = [this.hover2D[0], this.hover2D[1]];

    if (!this.current) this.current = { type: this.tool, points: [] };
    const c = this.current;
    c.points.push(pt);

    if (c.type === "circle" && c.points.length === 2) this.finishCurrent();
    else if (c.type === "rectangle" && c.points.length === 2) this.finishCurrent();
    else if (c.type === "ellipse" && c.points.length === 2) this.finishCurrent();
    else if (c.type === "arc" && c.points.length === 3) this.finishCurrent();
    else if (c.type === "line" && c.points.length === 1) { /* awaiting next vertex */ }
    this.updateHint();
    this.redraw();
  }

  handleDoubleClick() {
    if (!this.enabled) return;
    if (this.current && (this.current.type === "line" || this.current.type === "polygon")) {
      if (this.current.type === "polygon" && this.current.points.length < 3) return;
      this.finishCurrent();
    }
  }

  handleKeyDown(event) {
    if (!this.enabled) return;
    if (event.key === "Escape") {
      if (this.current) this.cancelCurrent();
      else if (this.selectedIndex >= 0) {
        this.selectedIndex = -1;
        this.redraw();
      } else this.setTool("select");
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && this.selectedIndex >= 0) {
      event.preventDefault();
      this.deleteSelected();
      return;
    }
    if (event.key === "Enter") {
      if (this.current && (this.current.type === "line" || this.current.type === "polygon")) {
        if (this.current.type === "line" && this.current.points.length >= 2) this.finishCurrent();
        else if (this.current.type === "polygon" && this.current.points.length >= 3) this.finishCurrent();
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      this.undo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const map = { l: "line", c: "circle", r: "rectangle", p: "polygon", a: "arc", e: "ellipse", s: "select" };
    const tool = map[event.key.toLowerCase()];
    if (tool) this.setTool(tool);
  }

  finishCurrent() {
    if (!this.current) return;
    const c = this.current;
    const min = { line: 2, polygon: 3, circle: 2, rectangle: 2, arc: 3, ellipse: 2 };
    if (c.points.length >= (min[c.type] ?? 1)) {
      this.entities.push(c);
    }
    this.current = null;
    this.redraw();
    this.updateHint();
  }

  cancelCurrent() {
    this.current = null;
    if (this.enabled) {
      this.redraw();
      this.updateHint();
    }
  }

  pointOnPlane(event) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const spec = PLANES[this.planeName];
    this.planeMath.setFromNormalAndCoplanarPoint(spec.n, new THREE.Vector3(0, 0, 0));
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.planeMath, hit)) return null;
    return [hit[spec.u], hit[spec.v]];
  }

  to3D(pt, lift = LIFT_EPSILON) {
    const spec = PLANES[this.planeName];
    const v = new THREE.Vector3();
    v[spec.u] = pt[0];
    v[spec.v] = pt[1];
    v.addScaledVector(spec.n, lift);
    return v;
  }

  loop2D(entity) {
    const pts = entity.points;
    switch (entity.type) {
      case "line":
      case "polygon":
        return pts.map((p) => [p[0], p[1]]);
      case "rectangle": {
        const [a, b] = pts;
        return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
      }
      case "circle": {
        const [center, edge] = pts;
        const r = Math.hypot(edge[0] - center[0], edge[1] - center[1]);
        const out = [];
        for (let i = 0; i < 64; i++) {
          const t = (i / 64) * Math.PI * 2;
          out.push([center[0] + r * Math.cos(t), center[1] + r * Math.sin(t)]);
        }
        return out;
      }
      case "ellipse": {
        const [center, corner] = pts;
        const rx = Math.abs(corner[0] - center[0]);
        const ry = Math.abs(corner[1] - center[1]);
        const out = [];
        for (let i = 0; i < 64; i++) {
          const t = (i / 64) * Math.PI * 2;
          out.push([center[0] + rx * Math.cos(t), center[1] + ry * Math.sin(t)]);
        }
        return out;
      }
      case "arc": {
        const circ = circleFrom3Points(pts[0], pts[1], pts[2]);
        if (!circ) return pts.map((p) => [p[0], p[1]]);
        const out = [];
        for (let i = 0; i <= ARC_SEGMENTS; i++) {
          const t = circ.a0 + (i / ARC_SEGMENTS) * circ.span;
          out.push([circ.cx + circ.r * Math.cos(t), circ.cy + circ.r * Math.sin(t)]);
        }
        return out;
      }
      default:
        return pts.map((p) => [p[0], p[1]]);
    }
  }

  polylinePoints2D(entity) {
    const pts = this.loop2D(entity);
    if (CLOSED_TYPES.includes(entity.type) && pts.length > 0) return [...pts, pts[0]];
    return pts;
  }

  getClosedLoops() {
    return this.entities
      .filter((e) => CLOSED_TYPES.includes(e.type))
      .map((e) => this.loop2D(e))
      .filter((pts) => pts.length >= 3);
  }

  pickThreshold() {
    const ref = this.hoverRaw ? this.to3D(this.hoverRaw, 0) : this.controls.target;
    return this.camera.position.distanceTo(ref) * PICK_RATIO;
  }

  pointToSegmentDist(p, a, b) {
    const abx = b[0] - a[0], aby = b[1] - a[1];
    const apx = p[0] - a[0], apy = p[1] - a[1];
    const lenSq = abx * abx + aby * aby;
    const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, (apx * abx + apy * aby) / lenSq)) : 0;
    return Math.hypot(p[0] - (a[0] + t * abx), p[1] - (a[1] + t * aby));
  }

  hitTest(p) {
    if (!p) return -1;
    const threshold = this.pickThreshold();
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const pts = this.polylinePoints2D(this.entities[i]);
      for (let j = 0; j < pts.length - 1; j++) {
        if (this.pointToSegmentDist(p, pts[j], pts[j + 1]) <= threshold) return i;
      }
    }
    return -1;
  }

  startDrag() {
    const entity = this.entities[this.selectedIndex];
    if (!entity || !this.hoverRaw) return;
    this.dragging = true;
    this.dragOrig = entity.points.map((p) => [p[0], p[1]]);
    this.dragStartRaw = [this.hoverRaw[0], this.hoverRaw[1]];
  }

  stopDrag() {
    this.dragging = false;
    this.dragOrig = null;
    this.dragStartRaw = null;
  }

  updatePreview() {
    if (!this.current || !this.hover2D) return;
    const preview = { type: this.current.type, points: [...this.current.points, this.hover2D] };
    this.drawPreview(this.polylinePoints2D(preview));
  }

  makeLineObject(points2D, color) {
    if (!points2D || points2D.length < 2) return null;
    const verts = new Float32Array(points2D.length * 3);
    points2D.forEach((p, i) => {
      const v = this.to3D(p);
      verts[i * 3] = v.x;
      verts[i * 3 + 1] = v.y;
      verts[i * 3 + 2] = v.z;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    return new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
  }

  drawPreview(points2D) {
    const key = "__preview";
    const existing = this.group.getObjectByName(key);
    if (existing) {
      existing.geometry.dispose();
      this.group.remove(existing);
    }
    const obj = this.makeLineObject(points2D, PREVIEW_COLOR);
    if (obj) {
      obj.name = key;
      this.group.add(obj);
    }
  }

  redraw() {
    const preview = this.group.getObjectByName("__preview");
    if (preview) {
      preview.geometry.dispose();
      this.group.remove(preview);
    }
    for (const child of [...this.group.children]) {
      if (child.name.startsWith("entity-")) {
        child.geometry.dispose();
        this.group.remove(child);
      }
    }
    this.entities.forEach((entity, i) => {
      const color = i === this.selectedIndex ? SELECTED_COLOR : SKETCH_COLOR;
      const obj = this.makeLineObject(this.polylinePoints2D(entity), color);
      if (obj) {
        obj.name = `entity-${i}`;
        obj.userData.entity = entity;
        this.group.add(obj);
      }
    });
    if (this.current) this.updatePreview();
  }

  buildCursor() {
    const size = 8;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(4 * 3), 3));
    this.cursor = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ color: PREVIEW_COLOR, transparent: true, opacity: 0.7 })
    );
    this.cursor.visible = false;
    this.cursor.frustumCulled = false;
    this.scene.add(this.cursor);
    this.cursorSize = size;
  }

  moveCursor() {
    if (!this.cursor || !this.hover2D) return;
    const s = this.cursorSize / 2;
    const pos = this.cursor.geometry.attributes.position;
    const cx = this.hover2D[0], cy = this.hover2D[1];
    const corners = [[cx - s, cy], [cx + s, cy], [cx, cy - s], [cx, cy + s]];
    corners.forEach((p, i) => {
      const v = this.to3D(p, 0);
      pos.setXYZ(i, v.x, v.y, v.z);
    });
    pos.needsUpdate = true;
    this.cursor.visible = true;
  }

  destroyCursor() {
    if (this.cursor) {
      this.scene.remove(this.cursor);
      this.cursor.geometry.dispose();
      this.cursor.material.dispose();
      this.cursor = null;
    }
  }

  rebuildGrid() {
    this.destroyGrid();
    this.grid = new THREE.GridHelper(200, 200, 0x3a4150, 0x272d38);
    if (this.planeName === "XY") this.grid.rotation.x = Math.PI / 2;
    else if (this.planeName === "YZ") this.grid.rotation.z = Math.PI / 2;
    this.scene.add(this.grid);
  }

  destroyGrid() {
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid.material.dispose();
      this.grid = null;
    }
  }

  formatPoint(p) {
    return `${this.planeName}: u ${p[0].toFixed(1)}, v ${p[1].toFixed(1)}`;
  }

  updateHint() {
    if (!this.enabled) {
      this.onStatus?.("Sketch mode off — press S or click Sketch Mode to start drawing.");
      return;
    }
    const steps = TOOL_STEPS[this.tool] ?? [];
    const selected = this.selectedIndex >= 0 ? ` — entity ${this.selectedIndex + 1} selected` : "";
    const base = `${this.planeName} plane — ` + steps.join(" → ");
    const progress = this.current
      ? ` (${this.current.points.length} point${this.current.points.length > 1 ? "s" : ""} placed)`
      : "";
    this.onStatus?.(base + progress + selected);
  }

  dispose() {
    this.domElement.removeEventListener("pointermove", this._onPointerMove);
    this.domElement.removeEventListener("pointerdown", this._onPointerDown);
    this.domElement.removeEventListener("dblclick", this._onDoubleClick);
    this.domElement.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("keydown", this._onKeyDown);
    this.destroyGrid();
    this.destroyCursor();
    this.clear();
  }
}
