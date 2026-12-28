import { ExtrudeGeometry, Group, Mesh, Shape } from 'three';
import { kit } from './kit.js';

/** Vagabond — box flares, twin stripes and four amber driving lights. */
export function balanced(): Group {
  const { root, box, hull, cylinder, beam, wheel, material } = kit();
  const axles = [-1.32, 1.32];

  // The tub narrows below the bumpers, leaving the tires proud of the body.
  hull('ink', [
    [0.19, -1.9, 1.92, 0.85, 0.18],
    [0.36, -2.08, 2.08, 1.015, 0.15],
    [0.66, -2.08, 2.08, 1.015, 0.15],
  ]);
  hull('paint', [
    [0.36, -2.02, 2.04, 1.04, 0.13],
    [1.04, -2.02, 2.04, 1.04, 0.13],
    [1.16, -1.92, 1.96, 0.97, 0.15],
  ], 0.035);

  // Single wraparound smoked canopy with separately molded A, B and C posts.
  hull('glass', [
    [1.14, -1.8, 0.96, 0.975, 0.13],
    [1.82, -1.39, 0.24, 0.82, 0.09],
  ], 0.04);
  hull('paint', [
    [1.78, -1.45, 0.295, 0.846, 0.13],
    [1.86, -1.39, 0.24, 0.81, 0.13],
    [1.9, -1.24, 0.11, 0.72, 0.12],
  ], 0.02);
  box('ink', [0.07, 0.054, 1.62], [0.938, 1.188, 0], 0.018);
  box('ink', [0.15, 0.014, 1.56], [0.379, 1.708, 0], 0, [0, 0, -0.757]);

  // Twin ivory stripes run over the hatch, roof and bonnet.
  for (const side of [-1, 1]) {
    const z = side * 0.157;
    box('white', [1.44, 0.015, 0.24], [-0.565, 1.901, z], 0.005);
    box('white', [1.009, 0.012, 0.24], [1.46, 1.162, z], 0.004);
    box('white', [0.26, 0.016, 0.24], [-1.905, 1.158, z], 0.003);
    box('white', [0.017, 0.275, 0.24], [-2.026, 0.995, z]);
    for (let i = 0; i < 5; i++) {
      box('ink', [0.031, 0.02, 0.244], [1.38 + i * 0.054, 1.16, 0.59 * side]);
    }
  }
  box('ink', [0.13, 0.065, 1.69], [-1.455, 1.814, 0], 0.02);

  // Square grille, split front valance and lower skid plate.
  box('ink', [0.14, 0.395, 1.884], [2.051, 0.866, 0], 0.05);
  box('ink', [0.255, 0.254, 2.18], [2.061, 0.477, 0], 0.055);
  box('paint', [0.214, 0.098, 2.19], [2.087, 0.589, 0], 0.023);
  box('alloy', [0.255, 0.086, 1.21], [2.079, 0.322, 0], 0.022);
  for (const y of [0.769, 0.854, 0.939]) {
    box('#374254', [0.04, 0.028, 0.847], [2.122, y, 0], 0.008);
  }
  box('gold', [0.043, 0.118, 0.118], [2.154, 0.862, 0], 0.012, [Math.PI / 4, 0, 0]);
  box('ink', [0.213, 0.23, 2.143], [-2.041, 0.436, 0], 0.047);
  box('ink', [0.106, 0.278, 1.91], [-2.025, 0.858, 0], 0.042);

  // Two-piece polygonal fenders. Share geometry between all four wheels.
  function arch(inner: number, outer: number, depth: number) {
    const shape = new Shape();
    const profile = [[-1, -0.22], [-1, 0.36], [-0.59, 0.897], [0.59, 0.897], [1, 0.36], [1, -0.22]];
    const points = [
      ...profile.map(([x, y]) => [x * outer, y * outer]),
      ...profile.reverse().map(([x, y]) => [x * inner, y * inner]),
    ];
    shape.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) shape.lineTo(x, y);
    shape.closePath();
    return new ExtrudeGeometry(shape, {
      depth, bevelSegments: 1, bevelThickness: 0.012, bevelSize: 0.012,
    });
  }
  const flare = arch(0.639, 0.76, 0.262);
  const insert = arch(0.588, 0.647, 0.286);

  for (const s of [-1, 1]) {
    for (const axle of axles) {
      wheel(axle, 1.04 * s, 0.554, 0.457, 'alloy', 'ink');
      for (const geometry of [flare, insert]) {
        const piece = new Mesh(geometry, material(geometry === flare ? 'paint' : 'ink'));
        piece.position.set(axle, 0.554, 0.95 * s);
        piece.rotation.y = s === 1 ? 0 : Math.PI;
        root.add(piece);
      }
    }
    box('ink', [1.267, 0.148, 0.147], [0, 0.383, 1.073 * s], 0.031);
    box('white', [1.167, 0.055, 0.085], [0, 0.418, 1.121 * s], 0.018);
    beam('paint', [0.843, 1.15, 0.929 * s], [0.164, 1.803, 0.796 * s], 0.052);
    beam('ink', [-0.584, 1.15, 0.978 * s], [-0.674, 1.79, 0.825 * s], 0.067);
    beam('paint', [-1.671, 1.15, 0.92 * s], [-1.26, 1.8, 0.788 * s], 0.103);
    box('ink', [0.19, 0.065, 0.225], [0.577, 1.23, 1.023 * s], 0.02);
    box('paint', [0.162, 0.136, 0.243], [0.588, 1.272, 1.145 * s], 0.042);
    box('chrome', [0.035, 0.091, 0.177], [0.511, 1.272, 1.154 * s], 0.016);
    box('ink', [0.196, 0.056, 0.044], [-0.438, 1.012, 1.051 * s], 0.016);

    // Period rally roundel, sill stripes and mud flaps.
    box('gold', [1.17, 0.067, 0.032], [0, 0.507, 1.052 * s]);
    box('#ec6a22', [1.17, 0.067, 0.032], [0, 0.574, 1.052 * s]);
    for (const axle of axles) {
      box('tire', [0.065, 0.42, 0.4], [axle - 0.61, 0.317, s * 0.99], 0.01, [0, 0, -0.12]);
    }
    cylinder('white', 0.323, 0.046, [0, 0.766, 1.048 * s], 'z', 32);
    box('ink', [0.34, 0.085, 0.016], [0, 0.922, 1.078 * s], 0.004);
    box('ink', [0.106, 0.39, 0.016], [0.011 * s, 0.751, 1.078 * s], 0.004, [0, 0, -0.515 * s]);

    // Paired chrome-bezel driving lights and amber fog lights.
    for (const outer of [true, false]) {
      const z = (outer ? 0.71 : 0.31) * s;
      const y = 0.866;
      const x = 2.135;
      cylinder('ink', 0.198, 0.17, [x - 0.06, y, z], 'x');
      cylinder('chrome', 0.18, 0.07, [x + 0.02, y, z], 'x');
      cylinder('#ffb818', 0.15, 0.04, [x + 0.05, y, z], 'x');
      for (let i = -2; i <= 2; i++) {
        box(outer ? '#ffe49a' : '#ffdb78', [0.01, 0.24 - i * i * 0.016, 0.014],
          [x + 0.07, y, z + i * 0.049]);
      }
    }
    box('gold', [0.07, 0.1, 0.231], [2.18, 0.47, 0.819 * s], 0.02);
    box('tail', [0.08, 0.19, 0.49], [-2.08, 0.86, 0.635 * s], 0.028);
    cylinder('chrome', 0.092, 0.24, [-2.085, 0.28, 0.687 * s], 'x', 12);
    cylinder('ink', 0.066, 0.022, [-2.206, 0.28, 0.687 * s], 'x', 12);
  }
  root.scale.set(1, 0.853, 0.88);
  return root;
}
