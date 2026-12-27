// 3D Set — a rough blockout scene (boxes, stand-in people, walls…) where each shape can
// carry a link to a Character/Object plus a description. Sets are their own library kind
// ("3D Sets" tab, stored as sets/<id>/ with set.json), optionally linked to a Place.
// Opened two ways:
//   • from the 3D Sets tab — build/arrange the set (by hand or "Build with AI");
//   • from a panel ("Stage in 3D set") — same editor plus a camera frame matching the
//     panel's shape; "Use this shot" renders the view (with labels) and hands it to the
//     panel's Generate as a composition guide (see buildPrompt's setShot).
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import {
  Box, Cylinder, Circle, PersonStanding, BrickWall, Square, Table2, Armchair, BedDouble, DoorOpen,
  Move3d, Rotate3d, Scaling, Copy, Trash2, Camera, X, Check, MapPin, Sparkles, Loader2, Maximize,
} from "lucide-react";
import { api } from "./api";

const PRESETS = [
  { type: "person", label: "Person", icon: PersonStanding, scale: [1, 1, 1], color: "#e0a96d" },
  { type: "box", label: "Box", icon: Box, scale: [1, 1, 1], color: "#9aa5b1" },
  { type: "cylinder", label: "Cylinder", icon: Cylinder, scale: [1, 1, 1], color: "#9aa5b1" },
  { type: "sphere", label: "Sphere", icon: Circle, scale: [1, 1, 1], color: "#9aa5b1" },
  { type: "box", label: "Wall", icon: BrickWall, scale: [4, 2.6, 0.15], color: "#c8c2b4" },
  { type: "box", label: "Floor", icon: Square, scale: [6, 0.04, 6], color: "#b9b2a3" },
  { type: "box", label: "Table", icon: Table2, scale: [1.6, 0.75, 0.9], color: "#a0785a" },
  { type: "box", label: "Chair", icon: Armchair, scale: [0.5, 0.9, 0.5], color: "#a0785a" },
  { type: "box", label: "Bed", icon: BedDouble, scale: [1.6, 0.55, 2.1], color: "#8fa3c2" },
  { type: "box", label: "Door", icon: DoorOpen, scale: [0.9, 2.1, 0.08], color: "#7d6650" },
];

const COLORS = ["#9aa5b1", "#e0a96d", "#d97a7a", "#7fb47f", "#7a9fd9", "#b48fd1", "#c8c2b4", "#a0785a", "#555b66"];

// Focal lengths on a 35mm-equivalent frame (24mm tall) → vertical field of view.
const LENSES = [
  { mm: 16, name: "ultra-wide" },
  { mm: 24, name: "wide" },
  { mm: 35, name: "normal-wide" },
  { mm: 50, name: "normal" },
  { mm: 85, name: "close-up / portrait" },
  { mm: 135, name: "telephoto" },
];
const fovForMm = (mm) => (2 * Math.atan(12 / mm) * 180) / Math.PI;
const nearestLens = (fov) =>
  LENSES.reduce((best, l) => (Math.abs(fovForMm(l.mm) - fov) < Math.abs(fovForMm(best.mm) - fov) ? l : best), LENSES[3]);

const DEFAULT_CAMERA = { position: [6, 5, 8], target: [0, 0.8, 0], fov: fovForMm(35) };

const uid = () => Math.random().toString(36).slice(2, 10);

// ---------- Person poses ----------
// The stand-in person is a jointed mannequin facing +z: pelvis → torso → head, shoulders →
// upper arm → forearm, hips → thigh → shin. A pose is just joint angles in degrees:
//   fwd = swing forward (negative = backward), out = raise sideways, bend = elbow/knee bend.
// hipY = pelvis height above the floor, lean = torso tilt forward, lie = whole body tipped
// (−90 on the back, 90 face down), top = label height for shot captures.
const Z = { fwd: 0, out: 6 };
export const POSES = {
  standing: { label: "Standing", hipY: 0.92, top: 1.45 },
  walking: { label: "Walking", hipY: 0.9, top: 1.45, lHip: { fwd: 25 }, lKnee: 8, rHip: { fwd: -20 }, rKnee: 18,
    lSh: { fwd: -20, out: 6 }, lEl: 12, rSh: { fwd: 22, out: 6 }, rEl: 20 },
  running: { label: "Running", hipY: 0.86, top: 1.4, lean: 18, lHip: { fwd: 60 }, lKnee: 85, rHip: { fwd: -30 }, rKnee: 70,
    lSh: { fwd: -45, out: 8 }, lEl: 95, rSh: { fwd: 55, out: 8 }, rEl: 95 },
  sitting: { label: "Sitting (chair)", hipY: 0.47, top: 1.15, lHip: { fwd: 90 }, lKnee: 90, rHip: { fwd: 90 }, rKnee: 90,
    lSh: { fwd: 30, out: 6 }, lEl: 55, rSh: { fwd: 30, out: 6 }, rEl: 55 },
  sittingFloor: { label: "Sitting (floor)", hipY: 0.1, top: 0.8, lean: -8, lHip: { fwd: 85, out: 10 }, lKnee: 20,
    rHip: { fwd: 85, out: 10 }, rKnee: 20, lSh: { fwd: -25, out: 12 }, rSh: { fwd: -25, out: 12 } },
  kneeling: { label: "Kneeling", hipY: 0.52, top: 1.05, lKnee: 90, rKnee: 90, lHip: { fwd: 0 }, rHip: { fwd: 0 } },
  oneKnee: { label: "On one knee", hipY: 0.5, top: 1.05, lHip: { fwd: 90 }, lKnee: 90, rHip: { fwd: 0 }, rKnee: 90,
    lSh: { fwd: 35 }, lEl: 60 },
  crouching: { label: "Crouching", hipY: 0.56, top: 0.95, lean: 35, lHip: { fwd: 75, out: 8 }, lKnee: 95,
    rHip: { fwd: 75, out: 8 }, rKnee: 95, lSh: { fwd: 45 }, lEl: 40, rSh: { fwd: 45 }, rEl: 40, head: -25 },
  lyingBack: { label: "Lying on back", hipY: 0.12, top: 0.25, lie: -90, lSh: { out: 18 }, rSh: { out: 18 } },
  lyingFront: { label: "Lying face down", hipY: 0.12, top: 0.25, lie: 90, lSh: { out: 30 }, rSh: { out: 30 }, lEl: 60, rEl: 60 },
  pointing: { label: "Pointing", hipY: 0.92, top: 1.45, rSh: { fwd: 85, out: 4 }, rEl: 0 },
  armsUp: { label: "Arms raised", hipY: 0.92, top: 1.5, lSh: { out: 160 }, rSh: { out: 160 }, lEl: 10, rEl: 10 },
  armsCrossed: { label: "Arms crossed", hipY: 0.92, top: 1.45, lSh: { fwd: 30, out: -12 }, lEl: 115, rSh: { fwd: 30, out: -12 }, rEl: 115 },
  fighting: { label: "Fighting stance", hipY: 0.86, top: 1.4, lean: 10, lHip: { fwd: 22, out: 6 }, lKnee: 22,
    rHip: { fwd: -18, out: 6 }, rKnee: 26, lSh: { fwd: 55, out: 15 }, lEl: 115, rSh: { fwd: 40, out: 15 }, rEl: 125 },
  reaching: { label: "Reaching up", hipY: 0.92, top: 1.5, rSh: { fwd: 160, out: 5 }, rEl: 10, lSh: { fwd: 10 } },
  thinking: { label: "Hand to chin", hipY: 0.92, top: 1.45, head: -10, rSh: { fwd: 35, out: -5 }, rEl: 140,
    lSh: { fwd: 25, out: -10 }, lEl: 100 },
  falling: { label: "Falling", hipY: 0.7, top: 1.2, lean: -30, lHip: { fwd: 40, out: 15 }, lKnee: 30, rHip: { fwd: 10, out: 15 },
    rKnee: 50, lSh: { out: 120 }, rSh: { out: 110 }, lEl: 30, rEl: 30 },
};
export const POSE_KEYS = Object.keys(POSES);

const rad = (d) => ((d || 0) * Math.PI) / 180;

function buildPerson(addTo, pose, makeMesh) {
  const P = POSES[pose] || POSES.standing;
  const limb = (r, len) => {
    const g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, 10);
    g.translate(0, -len / 2, 0);
    return g;
  };
  const pelvis = new THREE.Group();
  pelvis.position.y = P.hipY;
  pelvis.rotation.x = rad(P.lie);
  addTo.add(pelvis);
  pelvis.add(makeMesh(new THREE.BoxGeometry(0.34, 0.16, 0.2)));

  const torso = new THREE.Group();
  torso.rotation.x = rad(P.lean);
  pelvis.add(torso);
  const chest = makeMesh(new THREE.CapsuleGeometry(0.17, 0.26, 4, 10));
  chest.scale.set(1.05, 1, 0.68);
  chest.position.y = 0.28;
  torso.add(chest);

  const neck = new THREE.Group();
  neck.position.y = 0.53;
  neck.rotation.x = -rad(P.head); // negative head value = look down
  torso.add(neck);
  const head = makeMesh(new THREE.SphereGeometry(0.12, 16, 12));
  head.scale.set(1, 1.15, 1.05);
  head.position.y = 0.14;
  neck.add(head);
  const nose = makeMesh(new THREE.BoxGeometry(0.05, 0.05, 0.1));
  nose.position.set(0, 0.14, 0.13); // shows which way they face
  neck.add(nose);

  // side: +1 = left (+x when facing +z), −1 = right.
  const arm = (side, sh, el) => {
    const s = new THREE.Group();
    s.position.set(0.21 * side, 0.46, 0);
    s.rotation.order = "ZXY";
    s.rotation.x = -rad(sh?.fwd ?? Z.fwd);
    s.rotation.z = rad(sh?.out ?? Z.out) * side;
    torso.add(s);
    s.add(makeMesh(limb(0.055, 0.3)));
    const e = new THREE.Group();
    e.position.y = -0.3;
    e.rotation.x = -rad(el);
    s.add(e);
    e.add(makeMesh(limb(0.05, 0.3)));
  };
  arm(1, P.lSh, P.lEl);
  arm(-1, P.rSh, P.rEl);

  const leg = (side, hip, knee) => {
    const h = new THREE.Group();
    h.position.set(0.1 * side, -0.04, 0);
    h.rotation.order = "ZXY";
    h.rotation.x = -rad(hip?.fwd);
    h.rotation.z = rad(hip?.out) * side;
    pelvis.add(h);
    h.add(makeMesh(limb(0.075, 0.44)));
    const k = new THREE.Group();
    k.position.y = -0.44;
    k.rotation.x = rad(knee); // knees bend backward
    h.add(k);
    k.add(makeMesh(limb(0.06, 0.44)));
  };
  leg(1, P.lHip, P.lKnee);
  leg(-1, P.rHip, P.rKnee);
}

function buildItemObject(item, selected) {
  const mat = new THREE.MeshStandardMaterial({
    color: item.color || "#9aa5b1",
    flatShading: true,
    roughness: 0.85,
    emissive: selected ? new THREE.Color("#3a4cff") : new THREE.Color("#000000"),
    emissiveIntensity: selected ? 0.35 : 0,
  });
  const edgeMat = new THREE.LineBasicMaterial({ color: selected ? "#3a4cff" : "#2a2d33" });
  const group = new THREE.Group();
  const makeMesh = (geo) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.itemId = item.id;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edgeMat));
    return mesh;
  };
  const addMesh = (geo, y = 0) => {
    const mesh = makeMesh(geo);
    mesh.position.y = y;
    group.add(mesh);
  };
  if (item.type === "person") {
    buildPerson(group, item.pose, makeMesh);
  } else if (item.type === "cylinder") {
    addMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 24), 0.5);
  } else if (item.type === "sphere") {
    addMesh(new THREE.SphereGeometry(0.5, 24, 16), 0.5);
  } else {
    addMesh(new THREE.BoxGeometry(1, 1, 1), 0.5);
  }
  group.position.fromArray(item.position || [0, 0, 0]);
  group.rotation.y = ((item.rotation || 0) * Math.PI) / 180;
  group.scale.fromArray(item.scale || [1, 1, 1]);
  group.userData.itemId = item.id;
  return group;
}

// Where a shape's label goes in a shot capture (height above its base).
function labelHeight(item) {
  if (item.type === "person") return (POSES[item.pose] || POSES.standing).top * (item.scale?.[1] ?? 1);
  return 0.5 * (item.scale?.[1] ?? 1);
}

function SetViewport({ items, selectedId, onSelect, onItemChange, transformMode, camera, onCameraChange, frameAspect, apiRef }) {
  const hostRef = useRef(null);
  const ctx = useRef(null); // { renderer, scene, cam, orbit, transform, group, objects: Map }
  const [frame, setFrame] = useState(null); // { left, top, width, height } in CSS px
  const cb = useRef({});
  cb.current = { onSelect, onItemChange, onCameraChange, items };

  // One-time three.js setup.
  useEffect(() => {
    const host = hostRef.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e4e6ea");
    scene.add(new THREE.HemisphereLight("#ffffff", "#8a8f99", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 1.4);
    sun.position.set(5, 10, 6);
    scene.add(sun);
    const grid = new THREE.GridHelper(30, 30, "#9097a3", "#c3c7cf");
    scene.add(grid);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ visible: false }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const group = new THREE.Group();
    scene.add(group);

    const c = camera || DEFAULT_CAMERA;
    const cam = new THREE.PerspectiveCamera(c.fov, 1, 0.05, 500);
    cam.position.fromArray(c.position);
    const orbit = new OrbitControls(cam, renderer.domElement);
    orbit.target.fromArray(c.target);
    orbit.enableDamping = true;
    // Middle button rotates, right button pans, wheel zooms; left is kept for
    // selecting and moving shapes.
    orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
    orbit.update();
    let camTimer;
    orbit.addEventListener("change", () => {
      clearTimeout(camTimer);
      camTimer = setTimeout(() => {
        cb.current.onCameraChange?.({ position: cam.position.toArray(), target: orbit.target.toArray(), fov: cam.fov });
      }, 150);
    });

    const transform = new TransformControls(cam, renderer.domElement);
    transform.setSize(0.8);
    const helper = transform.getHelper ? transform.getHelper() : transform;
    scene.add(helper);
    let dragged = false;
    transform.addEventListener("dragging-changed", (e) => {
      orbit.enabled = !e.value;
      if (e.value) dragged = true;
      if (!e.value && transform.object) {
        const o = transform.object;
        const id = o.userData.itemId;
        const y = Math.max(0, o.position.y);
        cb.current.onItemChange?.(id, {
          position: [round(o.position.x), round(y), round(o.position.z)],
          rotation: round((o.rotation.y * 180) / Math.PI),
          scale: o.scale.toArray().map((v) => Math.max(0.02, round(v))),
        });
      }
    });

    // Click (not drag) on a shape selects it; on empty space clears the selection.
    let down = null;
    const raycaster = new THREE.Raycaster();
    const onDown = (e) => {
      down = { x: e.clientX, y: e.clientY };
      dragged = false;
    };
    const onUp = (e) => {
      if (!down || dragged) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, cam);
      const hit = raycaster.intersectObjects(group.children, true).find((h) => h.object.userData.itemId);
      cb.current.onSelect?.(hit ? hit.object.userData.itemId : null);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    let raf;
    const loop = () => {
      orbit.update();
      renderer.render(scene, cam);
      raf = requestAnimationFrame(loop);
    };
    loop();

    ctx.current = { renderer, scene, cam, orbit, transform, helper, group, grid, objects: new Map() };
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(camTimer);
      ro.disconnect();
      transform.detach();
      transform.dispose();
      orbit.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild the shapes whenever the item list or the selection changes.
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.transform.detach();
    for (const o of c.objects.values()) c.group.remove(o);
    c.objects.clear();
    for (const item of items) {
      const o = buildItemObject(item, item.id === selectedId);
      c.group.add(o);
      c.objects.set(item.id, o);
    }
    const sel = selectedId && c.objects.get(selectedId);
    if (sel) c.transform.attach(sel);
  }, [items, selectedId]);

  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.transform.setMode(transformMode);
    // Rotation only around the vertical axis — enough to turn people and furniture.
    c.transform.showX = transformMode !== "rotate";
    c.transform.showZ = transformMode !== "rotate";
    c.transform.showY = true;
  }, [transformMode]);

  // Lens changes from the sidebar.
  useEffect(() => {
    const c = ctx.current;
    if (!c || !camera) return;
    if (Math.abs(c.cam.fov - camera.fov) > 0.01) {
      c.cam.fov = camera.fov;
      c.cam.updateProjectionMatrix();
    }
  }, [camera?.fov]);

  // The panel-shaped frame, centred in the viewport with a margin.
  useEffect(() => {
    const host = hostRef.current;
    if (!frameAspect) return setFrame(null);
    const update = () => {
      const W = host.clientWidth;
      const H = host.clientHeight;
      const m = 28;
      let w = W - 2 * m;
      let h = w / frameAspect;
      if (h > H - 2 * m) {
        h = H - 2 * m;
        w = h * frameAspect;
      }
      setFrame({ left: (W - w) / 2, top: (H - h) / 2, width: w, height: h });
    };
    const ro = new ResizeObserver(update);
    ro.observe(host);
    update();
    return () => ro.disconnect();
  }, [frameAspect]);

  apiRef.current = {
    // Moves the camera to a preset height while keeping roughly the same view direction.
    setHeight(kind) {
      const c = ctx.current;
      const t = c.orbit.target;
      const dir = new THREE.Vector3().subVectors(c.cam.position, t);
      const flat = Math.max(0.5, Math.hypot(dir.x, dir.z));
      const ang = Math.atan2(dir.x, dir.z);
      if (kind === "top") {
        c.cam.position.set(t.x + Math.sin(ang) * 0.01, t.y + Math.max(8, flat * 1.5), t.z + Math.cos(ang) * 0.01);
      } else {
        const y = { low: 0.35, eye: 1.6, high: 3.6 }[kind];
        t.y = kind === "low" ? 1.2 : kind === "eye" ? 1.5 : 0.6;
        c.cam.position.set(t.x + Math.sin(ang) * flat, y, t.z + Math.cos(ang) * flat);
      }
      c.orbit.update();
    },
    // Frames every shape in view (after an AI build, or from the toolbar).
    fitAll() {
      const c = ctx.current;
      const boxB = new THREE.Box3().setFromObject(c.group);
      if (boxB.isEmpty()) return;
      const centre = boxB.getCenter(new THREE.Vector3());
      const radius = boxB.getBoundingSphere(new THREE.Sphere()).radius;
      // Look down from at least ~40° so walls don't hide the inside of a room.
      const dir = new THREE.Vector3().subVectors(c.cam.position, c.orbit.target);
      dir.y = 0;
      if (dir.lengthSq() < 1e-6) dir.set(0.6, 0, 1);
      dir.normalize();
      dir.y = 0.9;
      dir.normalize();
      const fovV = (c.cam.fov * Math.PI) / 180;
      const fov = Math.min(fovV, 2 * Math.atan(Math.tan(fovV / 2) * c.cam.aspect));
      c.orbit.target.copy(centre);
      c.cam.position.copy(centre).addScaledVector(dir, Math.max(3, (radius / Math.sin(fov / 2)) * 1.05));
      c.orbit.update();
    },
    // A plain picture of the current view, for the set's library thumbnail.
    thumbnail() {
      const c = ctx.current;
      c.helper.visible = false;
      c.renderer.render(c.scene, c.cam);
      const src = c.renderer.domElement;
      const out = document.createElement("canvas");
      out.width = 480;
      out.height = Math.round((480 * src.height) / src.width);
      out.getContext("2d").drawImage(src, 0, 0, out.width, out.height);
      c.helper.visible = true;
      return out.toDataURL("image/png");
    },
    // A point on the floor in front of the camera — where new shapes are dropped.
    dropPoint() {
      const t = ctx.current.orbit.target;
      return [round(t.x), 0, round(t.z)];
    },
    // Renders the framed view (or the whole viewport) with a label over each shape.
    capture() {
      const c = ctx.current;
      c.helper.visible = false;
      // Render the shot without the selection highlight.
      const sel = selectedId && c.objects.get(selectedId);
      if (sel) {
        c.group.remove(sel);
        c.group.add(buildItemObject(cb.current.items.find((it) => it.id === selectedId), false));
      }
      c.renderer.render(c.scene, c.cam);
      const src = c.renderer.domElement;
      const ratio = src.width / src.clientWidth;
      const f = frame || { left: 0, top: 0, width: src.clientWidth, height: src.clientHeight };
      const outW = 1024;
      const outH = Math.round(outW / (f.width / f.height));
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const g = canvas.getContext("2d");
      g.drawImage(src, f.left * ratio, f.top * ratio, f.width * ratio, f.height * ratio, 0, 0, outW, outH);
      c.helper.visible = true;
      if (sel) {
        c.group.remove(c.group.children[c.group.children.length - 1]);
        c.group.add(sel);
      }

      const viewW = src.clientWidth;
      const viewH = src.clientHeight;
      const inView = [];
      const camDir = new THREE.Vector3();
      c.cam.getWorldDirection(camDir);
      for (const item of cb.current.items) {
        const p = new THREE.Vector3().fromArray(item.position || [0, 0, 0]);
        p.y += labelHeight(item);
        const depth = new THREE.Vector3().subVectors(p, c.cam.position).dot(camDir);
        if (depth <= 0) continue;
        const ndc = p.clone().project(c.cam);
        const sx = ((ndc.x + 1) / 2) * viewW - f.left;
        const sy = ((1 - ndc.y) / 2) * viewH - f.top;
        const fx = sx / f.width;
        const fy = sy / f.height;
        if (fx < -0.05 || fx > 1.05 || fy < -0.05 || fy > 1.05) continue;
        const horiz = fx < 0.34 ? "left" : fx > 0.66 ? "right" : "center";
        const vert = fy < 0.34 ? "top" : fy > 0.66 ? "bottom" : "middle";
        const dist = depth < 3 ? "foreground" : depth < 8 ? "midground" : "background";
        inView.push({ item, depth, x: fx * outW, y: fy * outH, where: `${horiz} ${vert} of the frame, ${dist}` });
      }
      const fontPx = Math.round(outW / 40);
      g.font = `600 ${fontPx}px sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      // Nearer shapes get their label first; a label that would overlap one already
      // placed is pushed down (then up) until it's clear, so none hide each other.
      const placed = [];
      const overlaps = (a) => placed.some((b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1);
      const ordered = [...inView].sort((a, b) => a.depth - b.depth);
      for (const v of ordered) {
        const text = v.item.label || v.item.type;
        const w = g.measureText(text).width + fontPx;
        const h = fontPx * 1.5;
        const x = Math.min(Math.max(v.x, w / 2), outW - w / 2);
        let y = Math.min(Math.max(v.y, h / 2), outH - h / 2);
        const rectAt = (yy) => ({ x1: x - w / 2 - 4, x2: x + w / 2 + 4, y1: yy - h / 2 - 3, y2: yy + h / 2 + 3 });
        for (let step = 1; overlaps(rectAt(y)) && step < 20; step++) {
          const dy = Math.ceil(step / 2) * (h + 6) * (step % 2 ? 1 : -1);
          const cand = Math.min(Math.max(v.y + dy, h / 2), outH - h / 2);
          if (!overlaps(rectAt(cand))) {
            y = cand;
            break;
          }
        }
        placed.push(rectAt(y));
        g.fillStyle = "rgba(255,255,255,0.88)";
        g.strokeStyle = "#20232a";
        g.lineWidth = 2;
        g.beginPath();
        g.roundRect(x - w / 2, y - h / 2, w, h, h / 3);
        g.fill();
        g.stroke();
        g.fillStyle = "#111";
        g.fillText(text, x, y);
      }
      return { image: canvas.toDataURL("image/png"), inView };
    },
  };

  return (
    <div className="set-viewport" ref={hostRef}>
      {frame && (
        <div className="set-frame" style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}>
          <span className="set-frame-label">Panel frame</span>
        </div>
      )}
    </div>
  );
}

function round(v) {
  return Math.round(v * 100) / 100;
}

// The full-screen editor. `shot` (optional) = { aspect, camera } when staging a panel —
// adds the frame, lens/height controls and "Use this shot".
export function SetEditorModal({ projectId, sets, initialSetId, places, characters, objects, shot, onClose, onUseShot, onSetsChanged, onDelete }) {
  const [setId, setSetId] = useState(initialSetId || sets[0]?.id || "");
  const [items, setItems] = useState(null); // null while loading
  const [placeId, setPlaceId] = useState(null); // the Place this set is linked to (optional)
  const [selectedId, setSelectedId] = useState(null);
  const [mode, setMode] = useState("translate");
  const [camera, setCamera] = useState(
    shot?.camera && shot.camera.setId === (initialSetId || sets[0]?.id) ? shot.camera : DEFAULT_CAMERA
  );
  const [saveState, setSaveState] = useState("");
  const [error, setError] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const viewApi = useRef(null);
  const dirty = useRef(false);
  const touched = useRef(false); // anything changed this session → refresh the thumbnail on close
  const set = sets.find((x) => x.id === setId);
  const [name, setName] = useState(set?.name || "");

  useEffect(() => {
    setName(sets.find((x) => x.id === setId)?.name || "");
    if (!setId) return setItems([]);
    let cancelled = false;
    setItems(null);
    setSelectedId(null);
    api
      .getSetData(projectId, setId)
      .then((s) => {
        if (cancelled) return;
        setItems(s.objects || []);
        setPlaceId(s.placeId || null);
      })
      .catch((e) => !cancelled && (setError(e.message), setItems([])));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, setId]);

  // Autosave (debounced) after any change to the set.
  useEffect(() => {
    if (!items || !dirty.current) return;
    setSaveState("Saving…");
    const t = setTimeout(() => {
      api
        .saveSetData(projectId, setId, { objects: items, placeId })
        .then(() => setSaveState("Saved"))
        .catch((e) => setSaveState(`Save failed: ${e.message}`));
      dirty.current = false;
    }, 500);
    return () => clearTimeout(t);
  }, [items, placeId, projectId, setId]);

  const renameSet = async () => {
    const n = name.trim();
    if (!n || !set || n === set.name) return;
    const fd = new FormData();
    fd.append("name", n);
    await api.updateEntity(projectId, "sets", setId, fd).catch((e) => setError(e.message));
    onSetsChanged?.();
  };

  const linkPlace = (id) => {
    dirty.current = true;
    touched.current = true;
    setPlaceId(id || null);
    setItems((prev) => [...(prev || [])]); // triggers the autosave
  };

  // Saves a picture of the set as its library thumbnail, then closes.
  const close = async () => {
    if ((touched.current || !set?.hasImage) && viewApi.current && setId && items?.length) {
      try {
        const blob = await (await fetch(viewApi.current.thumbnail())).blob();
        const fd = new FormData();
        fd.append("image", blob, "set.png");
        await api.updateEntity(projectId, "sets", setId, fd);
        onSetsChanged?.();
      } catch {
        /* thumbnail is best-effort */
      }
    }
    onClose();
  };

  const buildWithAi = async () => {
    if (!aiPrompt.trim()) return;
    setAiBusy(true);
    setAiError("");
    try {
      const { objects: built } = await api.buildSet(projectId, setId, { prompt: aiPrompt, objects: items || [], placeId });
      change(() => built);
      setSelectedId(null);
      setAiPrompt("");
      setTimeout(() => viewApi.current?.fitAll(), 50);
    } catch (e) {
      setAiError(e.message);
    } finally {
      setAiBusy(false);
    }
  };

  const change = (updater) => {
    dirty.current = true;
    touched.current = true;
    setItems((prev) => updater(prev || []));
  };
  const updateItem = (id, patch) => change((list) => list.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const selected = items?.find((it) => it.id === selectedId) || null;

  const addPreset = (p) => {
    // Drop near the view centre, but step sideways past anything already standing there
    // so new shapes don't land inside each other (floors and walls don't count).
    const at = viewApi.current?.dropPoint() || [0, 0, 0];
    const blockers = (items || []).filter((it) => !["Floor", "Wall"].some((n) => it.label?.startsWith(n)));
    for (let i = 0; i < 12 && blockers.some((it) => Math.hypot(it.position[0] - at[0], it.position[2] - at[2]) < 0.8); i++) {
      at[0] = round(at[0] + 1.1);
    }
    const count = (items || []).filter((it) => it.label?.startsWith(p.label)).length;
    const item = {
      id: uid(),
      type: p.type,
      label: count ? `${p.label} ${count + 1}` : p.label,
      color: p.color,
      position: at,
      rotation: 0,
      scale: [...p.scale],
      link: null,
      description: "",
    };
    change((list) => [...list, item]);
    setSelectedId(item.id);
    setMode("translate");
  };

  const duplicate = () => {
    if (!selected) return;
    const copy = { ...selected, id: uid(), position: [selected.position[0] + 0.6, selected.position[1], selected.position[2] + 0.6] };
    change((list) => [...list, copy]);
    setSelectedId(copy.id);
  };
  const remove = () => {
    if (!selected) return;
    change((list) => list.filter((it) => it.id !== selected.id));
    setSelectedId(null);
  };

  // W / E / R like most 3D tools; Delete removes the selected shape.
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "w") setMode("translate");
      else if (e.key === "e") setMode("rotate");
      else if (e.key === "r") setMode("scale");
      else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) remove();
      else if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const linkOptions = useMemo(
    () => [
      ...characters.map((c) => ({ value: `characters:${c.id}`, label: c.name, group: "Characters" })),
      ...objects.map((o) => ({ value: `objects:${o.id}`, label: o.name, group: "Objects" })),
    ],
    [characters, objects]
  );
  const linkName = (link) =>
    link ? (link.kind === "characters" ? characters : objects).find((e) => e.id === link.id)?.name : null;

  const setLink = (value) => {
    if (!selected) return;
    if (!value) return updateItem(selected.id, { link: null });
    const [kind, id] = value.split(":");
    const name = (kind === "characters" ? characters : objects).find((e) => e.id === id)?.name;
    const isDefaultLabel = PRESETS.some((p) => selected.label === p.label || selected.label?.startsWith(`${p.label} `));
    updateItem(selected.id, { link: { kind, id }, ...(name && isDefaultLabel ? { label: name } : {}) });
  };

  const lens = nearestLens(camera.fov);

  const useShot = () => {
    const { image, inView } = viewApi.current.capture();
    onUseShot({
      image,
      setId,
      placeId,
      lens: `${lens.mm}mm ${lens.name} lens`,
      camera: { ...camera, setId },
      items: inView.map((v) => ({
        label: v.item.label || v.item.type,
        link: v.item.link,
        linkName: linkName(v.item.link),
        description: [
          v.item.type === "person" && v.item.pose && v.item.pose !== "standing" ? `pose: ${(POSES[v.item.pose]?.label || v.item.pose).toLowerCase()}` : "",
          v.item.description || "",
        ]
          .filter(Boolean)
          .join(", "),
        where: v.where,
      })),
    });
  };

  return (
    <div className="modal-backdrop set-editor-backdrop">
      <div className="set-editor">
        <header className="set-editor-header">
          <Box size={18} />
          {shot && sets.length > 1 ? (
            <select value={setId} onChange={(e) => setSetId(e.target.value)} title="Which 3D set to shoot in">
              {sets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="set-name-input"
              value={name}
              disabled={!set}
              onChange={(e) => setName(e.target.value)}
              onBlur={renameSet}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              title="Set name"
            />
          )}
          {set && (
            <label className="set-place-link" title="Link a Place — its picture and description go to the AI with every shot from this set">
              <MapPin size={14} />
              <select value={placeId || ""} onChange={(e) => linkPlace(e.target.value)} disabled={!items}>
                <option value="">No place linked</option>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="set-editor-save">{saveState}</span>
          <div className="set-editor-header-actions">
            {shot && (
              <button className="btn btn-primary" onClick={useShot} disabled={!items}>
                <Camera size={16} /> Use this shot
              </button>
            )}
            {onDelete && set && (
              <button className="btn btn-ghost set-delete-btn" onClick={() => onDelete(setId)} title="Delete this 3D set">
                <Trash2 size={15} /> Delete set
              </button>
            )}
            <button className="btn btn-ghost icon-only" onClick={close} title="Close">
              <X size={18} />
            </button>
          </div>
        </header>

        {!setId ? (
          <p className="empty-hint set-editor-empty">No 3D sets yet — create one in the sidebar’s “3D Sets” tab.</p>
        ) : (
          <div className="set-editor-body">
            <aside className="set-editor-left">
              <div className="set-section-title">
                <Sparkles size={12} /> Build with AI
              </div>
              <textarea
                className="set-ai-input"
                rows={3}
                value={aiPrompt}
                disabled={aiBusy || !items}
                placeholder={(items || []).length ? "e.g. add a sofa under the window and a lamp beside it" : "e.g. small cluttered kitchen, table in the middle with two chairs, window on the left wall"}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && buildWithAi()}
              />
              <button className="btn btn-primary btn-sm set-ai-btn" onClick={buildWithAi} disabled={aiBusy || !aiPrompt.trim() || !items}>
                {aiBusy ? (
                  <>
                    <Loader2 size={14} className="spin" /> Building…
                  </>
                ) : (
                  <>
                    <Sparkles size={14} /> {(items || []).length ? "Change set" : "Build set"}
                  </>
                )}
              </button>
              {aiError && <p className="error">{aiError}</p>}
              <div className="set-section-title">Add</div>
              <div className="set-preset-grid">
                {PRESETS.map((p) => (
                  <button key={p.label} className="set-preset" onClick={() => addPreset(p)} disabled={!items}>
                    <p.icon size={18} />
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
              <div className="set-section-title">In this set</div>
              <div className="set-outliner">
                {(items || []).length === 0 && <p className="empty-hint">Empty — add shapes above.</p>}
                {(items || []).map((it) => (
                  <button
                    key={it.id}
                    className={`set-outliner-item${it.id === selectedId ? " active" : ""}`}
                    onClick={() => setSelectedId(it.id)}
                  >
                    <span className="set-swatch" style={{ background: it.color }} />
                    <span className="set-outliner-name">{it.label || it.type}</span>
                    {it.link && <Check size={13} className="set-linked" />}
                  </button>
                ))}
              </div>
            </aside>

            <div className="set-editor-stage">
              {items ? (
                <SetViewport
                  items={items}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onItemChange={updateItem}
                  transformMode={mode}
                  camera={camera}
                  onCameraChange={(c) => setCamera((prev) => ({ ...prev, ...c, fov: prev.fov }))}
                  frameAspect={shot?.aspect}
                  apiRef={viewApi}
                />
              ) : (
                <div className="set-viewport set-loading">Loading set…</div>
              )}
              {items && items.length > 0 && (
                <button className="btn btn-sm set-fit-btn" onClick={() => viewApi.current?.fitAll()} title="Frame everything">
                  <Maximize size={14} /> Frame all
                </button>
              )}
              <div className="set-hint">
                Middle-drag: rotate · Right-drag: pan · Wheel: zoom · Click a shape to select · W/E/R: move/rotate/scale
              </div>
            </div>

            <aside className="set-editor-right">
              {shot && (
                <>
                  <div className="set-section-title">Camera</div>
                  <label className="set-field">
                    <span>Lens</span>
                    <select
                      value={lens.mm}
                      onChange={(e) => setCamera((c) => ({ ...c, fov: fovForMm(Number(e.target.value)) }))}
                    >
                      {LENSES.map((l) => (
                        <option key={l.mm} value={l.mm}>
                          {l.mm}mm — {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="set-field">
                    <span>Height</span>
                    <div className="set-seg">
                      {[
                        ["low", "Low"],
                        ["eye", "Eye"],
                        ["high", "High"],
                        ["top", "Top"],
                      ].map(([k, l]) => (
                        <button key={k} onClick={() => viewApi.current?.setHeight(k)}>
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="set-note">Frame the shot inside the panel frame, then press “Use this shot”.</p>
                </>
              )}

              <div className="set-section-title">Selected</div>
              {!selected ? (
                <p className="empty-hint">Click a shape to edit it.</p>
              ) : (
                <div className="set-inspector">
                  <div className="set-seg">
                    <button className={mode === "translate" ? "active" : ""} onClick={() => setMode("translate")} title="Move (W)">
                      <Move3d size={15} />
                    </button>
                    <button className={mode === "rotate" ? "active" : ""} onClick={() => setMode("rotate")} title="Rotate (E)">
                      <Rotate3d size={15} />
                    </button>
                    <button className={mode === "scale" ? "active" : ""} onClick={() => setMode("scale")} title="Scale (R)">
                      <Scaling size={15} />
                    </button>
                    <button onClick={duplicate} title="Duplicate">
                      <Copy size={15} />
                    </button>
                    <button onClick={remove} title="Delete (Del)">
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <label className="set-field">
                    <span>Label</span>
                    <input value={selected.label || ""} onChange={(e) => updateItem(selected.id, { label: e.target.value })} />
                  </label>
                  {selected.type === "person" && (
                    <div className="set-field">
                      <span>Pose</span>
                      <div className="set-pose-grid">
                        {POSE_KEYS.map((k) => (
                          <button
                            key={k}
                            className={(selected.pose || "standing") === k ? "active" : ""}
                            onClick={() => updateItem(selected.id, { pose: k })}
                          >
                            {POSES[k].label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <label className="set-field">
                    <span>Is (reference)</span>
                    <select
                      value={selected.link ? `${selected.link.kind}:${selected.link.id}` : ""}
                      onChange={(e) => setLink(e.target.value)}
                    >
                      <option value="">— nothing linked —</option>
                      {["Characters", "Objects"].map((group) => {
                        const opts = linkOptions.filter((o) => o.group === group);
                        return (
                          opts.length > 0 && (
                            <optgroup key={group} label={group}>
                              {opts.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </optgroup>
                          )
                        );
                      })}
                    </select>
                  </label>
                  <label className="set-field">
                    <span>Description</span>
                    <textarea
                      rows={3}
                      value={selected.description || ""}
                      placeholder={selected.type === "person" ? "e.g. sitting on the bed, looking at the window" : "e.g. old wooden wardrobe, half open"}
                      onChange={(e) => updateItem(selected.id, { description: e.target.value })}
                    />
                  </label>
                  <div className="set-field">
                    <span>Color</span>
                    <div className="set-colors">
                      {COLORS.map((col) => (
                        <button
                          key={col}
                          className={`set-color${selected.color === col ? " active" : ""}`}
                          style={{ background: col }}
                          onClick={() => updateItem(selected.id, { color: col })}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {error && <p className="error">{error}</p>}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
