import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildScene, THICKNESS, type Panel, type Vec } from '../lib/scene';
import type { FloorPlan, Item, Layout } from '../lib/types';

interface Props {
  plan: FloorPlan;
  items: Map<string, Item>;
  layout: Layout;
}

/** Polished face with its patch of the slab, plus a back and edges to give it thickness. */
function panelMeshes(panel: Panel, texture: THREE.Texture) {
  const flat = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));
  const tris = THREE.ShapeUtils.triangulateShape(flat(panel.local), panel.holes.map((h) => flat(h.local)));
  // Triangle corners count through the outline first, then each opening in turn.
  const face = [panel.face, ...panel.holes.map((h) => h.face)].flat();
  const uvs = [panel.uv, ...panel.holes.map((h) => h.uv)].flat();
  const shift = ([x, y, z]: Vec): Vec => [x + panel.back[0], y + panel.back[1], z + panel.back[2]];
  const behind = face.map(shift);
  const mesh = (points: Vec[], material: THREE.Material, uv?: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return new THREE.Mesh(g, material);
  };
  // Upright faces are a touch darker so the corners read.
  const shade = panel.upright ? 0xe4e4e4 : 0xffffff;
  const stone = (color: number) => new THREE.MeshBasicMaterial({ map: texture, color, side: THREE.DoubleSide });
  const uv = tris.flatMap((t) => t.flatMap((i) => uvs[i]));
  const edges: Vec[] = [];
  const edgeUv: number[] = [];
  for (const ring of [panel, ...panel.holes]) {
    ring.face.forEach((a, i) => {
      const j = (i + 1) % ring.face.length;
      edges.push(a, ring.face[j], shift(ring.face[j]), a, shift(ring.face[j]), shift(a));
      for (const k of [i, j, j, i, j, i]) edgeUv.push(...ring.uv[k]);
    });
  }
  return [
    mesh(tris.flatMap((t) => t.map((i) => face[i])), stone(shade), uv),
    mesh(tris.flatMap((t) => t.map((i) => behind[i])), stone(0x8a8a8a), uv),
    mesh(edges, stone(0xb4b4b4), edgeUv),
  ];
}

export default function Preview3D({ plan, items, layout }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<(where: 'angle' | 'front' | 'top') => void>(() => {});
  const [failed, setFailed] = useState(false);
  const scene3 = useMemo(() => buildScene(plan, items, layout), [plan, items, layout]);
  const empty = !scene3.panels.length;

  useEffect(() => {
    const el = host.current;
    if (!el || empty) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe9e4da);
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    const controls = new OrbitControls(camera, renderer.domElement);
    const draw = () => renderer.render(scene, camera);

    const textures = new Map<string, THREE.Texture>();
    const loader = new THREE.TextureLoader();
    for (const panel of scene3.panels) {
      let t = textures.get(panel.slab.id);
      if (!t) {
        t = loader.load(panel.slab.image, draw);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        textures.set(panel.slab.id, t);
      }
      scene.add(...panelMeshes(panel, t));
      for (const hole of panel.upright ? [] : panel.holes) {
        const g = new THREE.ShapeGeometry(new THREE.Shape(hole.face.map(([x, , z]) => new THREE.Vector2(x, z))));
        g.rotateX(Math.PI / 2);
        g.translate(0, scene3.height - THICKNESS + 0.05, 0);
        scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x33302b, side: THREE.DoubleSide })));
      }
    }

    // Plain cabinets under the counters, for a sense of height.
    const h = scene3.height - THICKNESS;
    for (const poly of scene3.cabinets) {
      const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      // The shape is drawn in x/y and extruded along z; tip it so it stands on the floor.
      g.rotateX(Math.PI / 2);
      g.translate(0, h, 0);
      scene.add(new THREE.Mesh(g, [new THREE.MeshBasicMaterial({ color: 0xbdb5a6 }), new THREE.MeshBasicMaterial({ color: 0xd6cfc1 })]));
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0x9c9382 }));
      scene.add(lines);
    }

    const box = new THREE.Box3();
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) box.expandByObject(o);
    });
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    const floor = new THREE.GridHelper(Math.ceil(radius / 12) * 36, Math.ceil(radius / 12) * 3, 0xc9c1b1, 0xd8d1c3);
    floor.position.set(center.x, 0, center.z);
    scene.add(floor);

    const dirs = { angle: [0.35, 0.75, 1], front: [0, 0.2, 1], top: [0, 1, 0.001] } as const;
    let where: keyof typeof dirs = 'angle';
    const frame = () => {
      // Stand far enough back to fit the narrower side of the screen.
      const half = Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect);
      const dist = (radius / half) * 0.95;
      camera.position.copy(new THREE.Vector3(...dirs[where]).normalize().multiplyScalar(dist).add(center));
      controls.target.copy(center);
      controls.update();
      draw();
    };
    view.current = (w) => {
      where = w;
      frame();
    };
    const size = () => {
      const w = el.clientWidth;
      const hh = el.clientHeight;
      if (!w || !hh) return;
      renderer.setSize(w, hh);
      camera.aspect = w / hh;
      camera.updateProjectionMatrix();
      frame();
    };
    const ro = new ResizeObserver(size);
    ro.observe(el);
    size();
    controls.addEventListener('change', draw);

    return () => {
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          [o.material].flat().forEach((m) => m.dispose());
        }
      });
      textures.forEach((t) => t.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [scene3, empty]);

  return (
    <div className="preview3d">
      <div ref={host} className="preview3d-canvas" />
      {(empty || failed) && (
        <div className="plan-empty">
          <strong>{failed ? "3D isn't available in this browser" : 'Nothing to show in 3D yet'}</strong>
          <span>{failed ? 'Your 2D layout is unchanged.' : 'In Stone layout, cut your pieces, then arrange them on the Mock-up tab.'}</span>
        </div>
      )}
      {!empty && !failed && (
        <>
          <div className="plan-jumps" role="group" aria-label="Camera">
            <button type="button" onClick={() => view.current('angle')}>Angle</button>
            <button type="button" onClick={() => view.current('front')}>Front</button>
            <button type="button" onClick={() => view.current('top')}>Top</button>
          </div>
          <div className="plan-hints">Drag to turn · scroll or pinch to zoom · a backsplash or waterfall folds along the counter edge it touches in 2D</div>
        </>
      )}
    </div>
  );
}
