import { ExtrudeGeometry, Group, Mesh, Shape } from 'three';
import { kit } from './kit.js';

/** Vagabond — short wheelbase, big arches, twin hood cannons. */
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
  box('#6596ae', [0.035, 0.01, 1.29], [0.362, 1.713, 0], 0.003, [0, 0, -0.757]);

  // Uninterrupted white center band across wing, roof and nose with a paint pinstripe.
  for (const s of [-1, 1]) {
    box('white', [1.37, 0.015, 0.22], [-0.565, 1.901, s * 0.137], 0.005);
    box('white', [1.009, 0.012, 0.22], [1.46, 1.162, s * 0.137], 0.004);
    box('paint', [0.115, 0.3, 0.09], [-1.62, 1.84, s * 0.695], 0.016, [0, 0, 0.45]);
  }
  box('ink', [0.37, 0.082, 2.095], [-1.76, 2.008, 0], 0.03, [0, 0, -0.106]);
  box('paint', [0.34, 0.06, 2.076], [-1.76, 2.054, 0], 0.019, [0, 0, -0.106]);
  box('white', [0.34, 0.015, 0.495], [-1.76, 2.084, 0], 0.006, [0, 0, -0.106]);
  box('ink', [0.42, 0.11, 0.36], [1.195, 1.217, 0], 0.028, [0, 0, 0.081]);
  box('alloy', [0.02, 0.04, 0.26], [1.405, 1.23, 0], 0.005);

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
      wheel(axle, 1.04 * s, 0.554, 0.457, 'white', 'gold');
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

    // Door number, readable from either flank.
    box('white', [0.626, 0.575, 0.031], [0, 0.766, 1.043 * s], 0.014);
    box('ink', [0.365, 0.101, 0.016], [0, 0.941, 1.066 * s], 0.004);
    box('ink', [0.126, 0.411, 0.016], [0.011 * s, 0.76, 1.068 * s], 0.004, [0, 0, -0.515 * s]);

    // Paired oversized cannon pods with gold collars and dark bores.
    box('ink', [0.487, 0.195, 0.347], [1.268, 1.246, 0.582 * s], 0.039);
    cylinder('alloy', 0.147, 0.512, [1.317, 1.351, 0.582 * s], 'x', 10);
    cylinder('ink', 0.097, 0.603, [1.864, 1.351, 0.582 * s], 'x', 12);
    cylinder('gold', 0.125, 0.099, [1.632, 1.351, 0.582 * s], 'x', 12);
    cylinder('alloy', 0.137, 0.208, [2.139, 1.351, 0.582 * s], 'x', 12);
    cylinder('tire', 0.089, 0.016, [2.244, 1.351, 0.582 * s], 'x', 12);

    box('chrome', [0.078, 0.297, 0.408], [2.114, 0.869, 0.681 * s], 0.032);
    box('lamp', [0.056, 0.239, 0.349], [2.148, 0.869, 0.681 * s], 0.026);
    box('gold', [0.07, 0.1, 0.231], [2.18, 0.47, 0.819 * s], 0.02);
    box('tail', [0.08, 0.19, 0.49], [-2.08, 0.86, 0.635 * s], 0.028);
    cylinder('chrome', 0.092, 0.24, [-2.085, 0.28, 0.687 * s], 'x', 12);
    cylinder('ink', 0.066, 0.022, [-2.206, 0.28, 0.687 * s], 'x', 12);
  }
  return root;
}
