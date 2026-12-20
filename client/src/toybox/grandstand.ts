import { Group, Mesh, SphereGeometry } from 'three';
import { kit, type Paint } from './kit.js';

/** Three tiers of painted wooden fans. The track runs along the +Z edge. */
export function grandstand(): Group {
  const { root, box, cylinder, beam, material } = kit();
  const red = '#ef3324';
  const shirts: Paint[] = ['#0facfa', 'white', red, 'gold', '#1ecd89', '#465dfc'];
  const faces: Paint[] = ['#ffbe84', '#b2683d', '#ffdeb3', '#e99b5d'];
  const cap = new SphereGeometry(0.202, 10, 4, 0, 2 * Math.PI, 0, Math.PI / 2);

  box('ink', [12, 0.3, 3], [0, 0.15, 0], 0.12);
  box('white', [11.9, 0.21, 2.94], [0, 0.325, 0], 0.065);
  box(red, [11.82, 0.14, 2.91], [0, 0.427, 0], 0.05);
  box('ink', [11.4, 1.45, 0.19], [0, 1.08, -1.35], 0.065);
  box(red, [11.5, 0.17, 0.26], [0, 1.83, -1.35], 0.06);

  for (let row = 0; row < 3; row++) {
    const z = 0.83 - 0.82 * row;
    const y = 0.57 + 0.375 * row;
    box('ink', [11.58, y - 0.45, 0.84], [0, (y + 0.45) / 2, z]);
    // The central stair has bright yellow nosings visible between the two banks.
    box('alloy', [0.86, 0.08, 0.82], [0, y + 0.035, z]);
    box('gold', [0.86, 0.055, 0.12], [0, y + 0.08, z + 0.338]);
    for (const side of [-1, 1]) {
      box('#34456c', [5.09, 0.17, 0.67], [side * 3, y + 0.063, z], 0.05);
      box('white', [5.02, 0.06, 0.065], [side * 3, y + 0.063, z + 0.33]);
      box(red, [0.33, y - 0.12, 0.86], [side * 5.7, (y + 0.74) / 2, z], 0.045);

      for (let seat = 0; seat < 7; seat++) {
        const index = 7 * row + seat + (side < 0 ? 21 : 0);
        const x = side * (0.87 + 0.658 * seat + 0.1 * (row % 2));
        const color = shirts[(index * 5 + Math.floor(index / 4) * 3) % shirts.length];
        const top = y + 0.664 + (index % 3) * 0.035;
        cylinder(color, 0.235, 0.39, [x, y + 0.314, z], 'y', 10);
        cylinder(faces[(index + row) % faces.length], 0.176, 0.26, [x, top - 0.125, z], 'y', 10);
        const hat = new Mesh(cap, material(color));
        hat.position.set(x, top, z);
        root.add(hat);
        box(color, [0.32, 0.055, 0.165], [x, top, z + 0.166]);
        if (index % 3 === 0) {
          beam(color, [x + 0.14 * side, top - 0.31, z], [x + 0.287 * side, top, z + 0.07], 0.073);
        }
      }
    }
  }

  for (const side of [-1, 1]) {
    const x = side * 5.7;
    beam('gold', [x, 0.87, 1.27], [x, 1.98, -1.27], 0.068);
    cylinder('chrome', 0.055, 2.19, [x, 1.64, 1.13], 'y', 10);
    cylinder('gold', 0.11, 0.12, [x, 2.78, 1.13], 'y', 10);
    // Tilt the flags skyward so the checks stay legible in the overhead camera.
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row < 4; row++) {
        const offset = (row - 1.5) * 0.23;
        box((col + row) % 2 ? 'white' : 'ink', [0.242, 0.231, 0.042],
          [x - side * (0.16 + col * 0.24), 2.33 - offset * 0.6, 1.13 + offset * 0.8],
          0, [-Math.atan2(4, 3), 0, 0]);
      }
    }
  }
  return root;
}
