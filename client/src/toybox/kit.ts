import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  Vector2, Vector3,
} from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const finishes = {
  // sRGB, roughness, metalness
  paint:  ['#e53a24', 0.22, 0.3],
  ink:    ['#1f2425', 0.46, 0.23],
  glass:  ['#425b65', 0.065, 0.78],
  tire:   ['#212123', 0.76, 0.04],
  alloy:  ['#8d8c85', 0.31, 0.66],
  chrome: ['#e3f0ff', 0.22, 0.72],
  white:  ['#fff5d9', 0.34, 0.14],
  lamp:   ['#ffefac', 0.22, 0.16],
  tail:   ['#ee1233', 0.25, 0.24],
  gold:   ['#ffb814', 0.28, 0.42],
} as const;

export type Paint = keyof typeof finishes | `#${string}`;
export type P = [number, number, number];
type Section = [y: number, rearX: number, frontX: number, halfWidthZ: number, chamfer?: number];

// One model unit spans about ten track pixels. +X is forward, +Y up, +Z right.
export function kit() {
  const root = new Group();
  const palette = new Map<Paint, MeshStandardMaterial>();
  function material(name: Paint): MeshStandardMaterial {
    let mat = palette.get(name);
    if (!mat) {
      const [color, roughness, metalness] = name in finishes
        ? finishes[name as keyof typeof finishes] : [name, 0.36, 0.16] as const;
      mat = new MeshStandardMaterial({ name, color, roughness, metalness });
      if (name === 'lamp' || name === 'tail') mat.emissive.set(color).multiplyScalar(0.48);
      palette.set(name, mat);
    }
    return mat;
  }

  function part(color: Paint, geometry: BufferGeometry, center: P, rotation?: P) {
    const mesh = new Mesh(geometry, material(color));
    mesh.position.set(...center);
    if (rotation) mesh.rotation.set(...rotation);
    root.add(mesh);
    return mesh;
  }

  function box(color: Paint, size: P, center: P, bevel = 0, rotation?: P) {
    const geo = bevel ? new RoundedBoxGeometry(...size, 1, bevel) : new BoxGeometry(...size);
    return part(color, geo, center, rotation);
  }

  // Loft the convex body through horizontal octagonal cross sections.
  function hull(color: Paint, sections: Section[], bevel = 0) {
    const points: Vector3[] = [];
    function ring(y: number, rear: number, front: number, w: number, chamfer: number) {
      const d = Math.min(chamfer, w * 0.96, (front - rear) * 0.48);
      for (const sign of [-1, 1]) {
        points.push(new Vector3(rear, y, sign * (w - d)), new Vector3(front, y, sign * (w - d)));
        if (d > 0) points.push(new Vector3(rear + d, y, sign * w), new Vector3(front - d, y, sign * w));
      }
    }
    sections.forEach(([y, rear, front, w, d = 0.08], i) => {
      const neighbor = i === 0 ? sections[1] : i === sections.length - 1 ? sections[i - 1] : null;
      if (!bevel || !neighbor) return ring(y, rear, front, w, d);
      const h = neighbor[0] - y;
      const b = Math.min(bevel, Math.abs(h) * 0.45, w * 0.5, (front - rear) * 0.25);
      const t = b / Math.abs(h);
      ring(y, rear + b, front - b, w - b, d * 0.72);
      ring(y + t * h, rear + t * (neighbor[1] - rear), front + t * (neighbor[2] - front),
           w + t * (neighbor[3] - w), d);
    });
    return part(color, new ConvexGeometry(points), [0, 0, 0]);
  }

  function cylinder(color: Paint, radius: number, length: number, center: P, axis: 'x'|'y'|'z' = 'y', segments = 24) {
    return part(color, new CylinderGeometry(radius, radius, length, segments), center,
      axis === 'x' ? [0, 0, -Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : undefined);
  }

  function beam(color: Paint, start: P, end: P, radius: number) {
    const dir = new Vector3(...end).sub(new Vector3(...start));
    const center = new Vector3(...start).addScaledVector(dir, 0.5);
    const mesh = cylinder(color, radius, dir.length(), center.toArray(), 'y', 12);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
    return mesh;
  }

  function wheel(x: number, z: number, radius: number, width: number, rim: Paint = 'chrome', hub: Paint = 'gold') {
    const assembly = new Group();
    const r = radius, w = width * 0.5;
    // Rounded shoulder, two tread grooves and a raised lip on the sidewall.
    const profile = [[0.58,-0.94],[0.85,-1],[0.97,-0.83],[1,-0.64],[1,-0.32],[0.97,-0.26],
      [1,-0.22],[1,0.22],[0.97,0.26],[1,0.32],[1,0.64],[0.97,0.83],[0.89,1],
      [0.8,1.02],[0.78,0.97],[0.61,0.97],[0.58,0.92],[0.58,-0.94]];
    const tire = new LatheGeometry(profile.map(([a, b]) => new Vector2(a * r, b * w)), 32);
    assembly.add(part('tire', tire, [0, 0, 0], [Math.PI / 2, 0, 0]));
    assembly.add(cylinder(rim, r * 0.61, w * 1.93, [0, 0, 0], 'z', 32));
    assembly.add(cylinder('ink', r * 0.49, w * 1.98, [0, 0, 0], 'z', 32));
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * i / 4;
      assembly.add(box(rim, [r * 0.4, r * 0.11, w * 0.12],
        [Math.cos(a) * r * 0.33, Math.sin(a) * r * 0.33, w], 0, [0, 0, a]));
      assembly.add(cylinder('chrome', r * 0.035, w * 0.12,
        [Math.cos(a) * r * 0.17, Math.sin(a) * r * 0.17, w * 1.11], 'z', 6));
    }
    assembly.add(cylinder(hub, r * 0.21, w * 0.22, [0, 0, w], 'z', 12));
    assembly.add(cylinder('ink', r * 0.11, w * 0.12, [0, 0, w * 1.1], 'z', 6));
    if (z < 0) assembly.rotation.y = Math.PI;
    assembly.position.set(x, radius, z);
    root.add(assembly);
    return assembly;
  }

  return { root, material, box, hull, cylinder, beam, wheel };
}
