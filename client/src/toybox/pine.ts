import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three';
import { kit, type P, type Paint } from './kit.js';

/** A turned wooden base and three staggered whorls of carved branches. */
export function pine(): Group {
  const { root, cylinder, beam, material } = kit();
  cylinder('#164533', 0.84, 0.16, [0, 0.08, 0], 'y', 16);
  cylinder('#65ab36', 0.79, 0.09, [0, 0.205, 0], 'y', 16);
  cylinder('#98552b', 0.24, 1.55, [0, 1.025, 0], 'y', 10);
  beam('#854224', [0, 0.59, 0], [0.56, 1.16, 0.49], 0.1);
  beam('#854224', [0, 0.46, 0], [-0.59, 1.12, -0.27], 0.12);

  function tier(color: Paint, radius: number, base: number, top: number, yaw: number) {
    const vertices: number[] = [];
    function edge(i: number, scale: number, y: number): P {
      const angle = i * Math.PI / 8 + yaw;
      const notch = i % 2;
      const r = radius * scale * (1 - 0.19 * notch);
      return [Math.sin(angle) * r, y + notch * 0.14 * scale, Math.cos(angle) * r];
    }
    for (let i = 0; i < 16; i++) {
      const a = edge(i, 0.94, base), b = edge(i + 1, 0.94, base);
      const c = edge(i, 1, base + 0.12), d = edge(i + 1, 1, base + 0.12);
      vertices.push(...b, ...a, 0, base + 0.18, 0);
      vertices.push(...a, ...b, ...c, ...c, ...b, ...d);
      vertices.push(...c, ...d, 0, top, 0);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    root.add(new Mesh(geometry, material(color)));
  }
  tier('#08714e', 1.5, 0.92, 2.89, 0);
  tier('#19a655', 1.17, 1.87, 3.65, Math.PI / 8);
  tier('#83ca37', 0.81, 2.79, 4.4, 0.08);
  return root;
}
