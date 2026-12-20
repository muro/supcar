import { ExtrudeGeometry, Group, Mesh, Path, Shape } from 'three';
import { kit } from './kit.js';

/** Weapon case with a recessed display. The HUD supplies the pickup glyph. */
export function pickup(): Group {
  const { root, box, material } = kit();
  box('ink', [2.82, 0.28, 2.82], [0, 0.14, 0], 0.13);
  box('paint', [2.92, 0.48, 2.92], [0, 0.42, 0], 0.17);
  box('ink', [2.86, 0.23, 2.86], [0, 0.705, 0], 0.09);
  box('paint', [2.98, 0.31, 2.98], [0, 0.926, 0], 0.13);
  box('ink', [2.47, 0.14, 2.47], [0, 1.065, 0], 0.065);

  // Mold the bezel around a true opening to leave a single flat icon surface.
  function outline(path: Path, half: number, radius: number) {
    const d = half - radius;
    path.moveTo(-d, -half);
    path.lineTo(d, -half);
    path.quadraticCurveTo(half, -half, half, -d);
    path.lineTo(half, d);
    path.quadraticCurveTo(half, half, d, half);
    path.lineTo(-d, half);
    path.quadraticCurveTo(-half, half, -half, d);
    path.lineTo(-half, -d);
    path.quadraticCurveTo(-half, -half, -d, -half);
  }
  const bezel = new Shape();
  const opening = new Path();
  outline(bezel, 1.395, 0.26);
  outline(opening, 1.17, 0.21);
  bezel.holes.push(opening);
  const rim = new Mesh(new ExtrudeGeometry(bezel, {
    depth: 0.11, bevelThickness: 0.045, bevelSize: 0.045, bevelSegments: 1, curveSegments: 3,
  }), material('paint'));
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 1.05;
  root.add(rim);

  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      // Diagonal metal guards bridge the lid and lower half.
      box('alloy', [0.28, 0.61, 0.15], [side * 1.38, 0.57, end * 1.38],
        0.05, [0, side * end * Math.PI / 4, 0]);
      box('white', [0.26, 0.07, 0.14], [side * 1.235, 1.19, end * 1.235],
        0.02, [0, side * end * Math.PI / 4, 0]);
      box('ink', [0.44, 0.62, 0.16], [side * 0.75, 0.68, end * 1.42], 0.046);
      box('chrome', [0.285, 0.38, 0.13], [side * 0.75, 0.73, end * 1.455], 0.035);
    }
  }
  return root;
}
