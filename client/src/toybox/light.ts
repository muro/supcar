import { ExtrudeGeometry, Group, Mesh, Shape } from 'three';
import { kit, type Paint } from './kit.js';

type Outline = [number, number][];

/** Interceptor — raked glass, a split wing and a lightning flash down the nose. */
export function light(): Group {
  const { root, hull, box, beam, cylinder, wheel, material } = kit();

  // The same profile tool cuts out the wheel wells, stamped graphics and wing tips.
  function panel(color: Paint, outline: Outline, depth: number, bevel = 0) {
    const shape = new Shape();
    shape.moveTo(...outline[0]);
    for (const point of outline.slice(1)) shape.lineTo(...point);
    shape.closePath();
    const geo = new ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
    });
    const mesh = new Mesh(geo, material(color));
    root.add(mesh);
    return mesh;
  }

  hull('ink', [
    [0.145, -2.10, 2.22, 1.055, 0.16],
    [0.23, -2.13, 2.24, 1.08, 0.16],
    [0.32, -2.05, 2.12, 0.985, 0.14],
  ], 0.012);
  const belt: Outline = [
    [-2.09, 0.96], [-1.75, 1.09], [-0.92, 1.09], [0.94, 1.02], [2.13, 0.66],
    [2.13, 0.28], [1.915, 0.25], [1.915, 0.58], [1.76, 0.855], [1.57, 0.97],
    [1.19, 0.97], [0.98, 0.855], [0.84, 0.58], [0.84, 0.25],
    [-0.735, 0.25], [-0.735, 0.66], [-0.93, 0.96], [-1.12, 1.058],
    [-1.56, 1.058], [-1.75, 0.96], [-1.945, 0.66], [-1.945, 0.25], [-2.09, 0.33],
  ];
  panel('paint', belt, 2.02, 0.026).position.z = -1.01;
  box('ink', [3.95, 0.52, 1.52], [0, 0.58, 0], 0.08);

  // Panoramic canopy and low painted roof, with rear-window louvers.
  hull('glass', [
    [0.99, -1.65, 1.11, 0.90, 0.17],
    [1.47, -0.77, 0.27, 0.694, 0.115],
    [1.49, -0.71, 0.20, 0.65, 0.10],
  ]);
  hull('paint', [[1.46, -0.81, 0.28, 0.72, 0.12], [1.535, -0.67, 0.17, 0.65, 0.10]], 0.022);
  for (let i = 0; i < 4; i++) {
    box('ink', [0.113, 0.042, 1.31 - 0.06 * i], [-1.39 + 0.153 * i, 1.155 + 0.084 * i, 0], 0.014, [0, 0, 0.18]);
  }
  box('#6b9db7', [0.036, 0.009, 1.08], [0.395, 1.406, 0], 0, [0, 0, -0.52]);
  const flash: Outline = [
    [0, -0.23], [0.68, 0.032], [0.63, -0.18], [1.14, 0.13],
    [0.444, 0.045], [0.478, 0.227], [0, 0.035],
  ];
  const bolt = panel('white', flash, 0.012);
  bolt.position.set(1.013, 1.029, 0);
  bolt.rotation.set(-Math.PI / 2, 0, -Math.atan(0.36 / 1.19), 'ZXY');
  const roofBolt = panel('white', flash, 0.007);
  roofBolt.position.set(-0.658, 1.536, 0);
  roofBolt.scale.set(0.7, 1.35, 1);
  roofBolt.rotation.x = -Math.PI / 2;

  // Recessed air dam and a stack of fins under the tail.
  box('ink', [0.09, 0.26, 1.915], [2.136, 0.411, 0], 0.026);
  box('alloy', [0.028, 0.028, 0.75], [2.185, 0.407, 0]);
  box('ink', [0.092, 0.28, 1.915], [-2.096, 0.755, 0], 0.018);
  box('ink', [0.16, 0.245, 1.91], [-2.06, 0.365, 0], 0.034);
  for (const z of [-0.9, -0.69, -0.48, 0, 0.48, 0.69, 0.9]) {
    box('alloy', [0.205, 0.131, 0.034], [-2.075, 0.225, z], 0.008, [0, 0, -0.12]);
  }

  for (const s of [-1, 1]) {
    wheel(-1.34, s * 0.948, 0.512, 0.48, 'gold', 'chrome');
    wheel(1.38, s * 0.959, 0.455, 0.41, 'gold', 'chrome');
    // Angular fenders sweep into the body ahead of each wheel.
    const haunch: Outline = [
      [-2.064, 0.55], [-2.064, 0.92], [-1.71, 1.157], [-1.034, 1.157], [-0.45, 1.057],
      [-0.64, 0.86], [-0.72, 0.6], ...belt.slice(15, 20),
    ];
    const arch: Outline = [
      [0.6, 0.78], [0.78, 1.032], [1.53, 1.064], [1.78, 0.945], [2.08, 0.649],
      [2.045, 0.412], ...belt.slice(7, 13),
    ];
    for (const profile of [haunch, arch]) {
      panel('paint', profile, 0.355, 0.016).position.z = s > 0 ? 0.802 : -1.157;
    }
    for (const x of [-1.53, -1.39, -1.25]) {
      box('ink', [0.063, 0.02, 0.273], [x, 1.175, s * 0.965], 0.006, [0, s * 0.23, 0]);
    }
    beam('paint', [0.884, 1.025, s * 0.809], [0.167, 1.483, s * 0.674], 0.045);
    beam('paint', [-1.35, 1.083, s * 0.801], [-0.643, 1.462, s * 0.675], 0.074);
    box('ink', [0.184, 0.081, 0.31], [0.59, 1.128, s * 0.937], 0.032);
    box('paint', [0.166, 0.101, 0.22], [0.585, 1.172, s * 1.069], 0.033);

    // White number 2 stamped on a slanted dark door roundel.
    const badge: Outline = [[-0.45, 0.309], [0.27, 0.309], [0.48, 0.946], [-0.24, 0.946]];
    panel('ink', badge, 0.015).position.set(0.156, 0, s > 0 ? 1.034 : -1.049);
    const two: Outline = [
      [-0.19, 0.84], [0.18, 0.84], [0.18, 0.582], [-0.09, 0.582], [-0.09, 0.505],
      [0.18, 0.505], [0.18, 0.404], [-0.195, 0.404], [-0.195, 0.679], [0.079, 0.679],
      [0.079, 0.742], [-0.19, 0.742],
    ];
    const number = panel('white', two.map(([x, y]) => [x + s * (y - 0.62) * 0.33, y]), 0.009);
    number.position.set(0.175, 0, s * 1.05);
    if (s < 0) number.rotation.y = Math.PI;
    const inlet: Outline = [[-0.687, 0.388], [-0.358, 0.963], [-0.656, 0.868]];
    panel('ink', inlet, 0.013).position.z = s > 0 ? 1.035 : -1.048;
    box('ink', [1.574, 0.126, 0.19], [0.048, 0.245, s * 1.054], 0.025);
    box('white', [1.471, 0.045, 0.066], [0.056, 0.293, s * 1.126], 0.01);

    // Slim twin headlights wrap onto the angled bonnet. Muzzles clear the splitter.
    box('ink', [0.175, 0.137, 0.612], [2.071, 0.626, s * 0.671], 0.029, [0, 0, -0.29]);
    box('lamp', [0.069, 0.077, 0.5], [2.161, 0.612, s * 0.681], 0.016, [0, 0, -0.29]);
    box('paint', [0.105, 0.249, 0.073], [2.155, 0.401, s * 0.471], 0.012, [-s * 0.34, 0, 0]);
    box('ink', [0.521, 0.157, 0.242], [1.358, 0.957, s * 0.588], 0.035, [0, 0, -0.14]);
    cylinder('alloy', 0.111, 0.423, [1.445, 1.004, s * 0.588], 'x', 10);
    cylinder('ink', 0.066, 0.534, [1.907, 1.004, s * 0.588], 'x', 12);
    cylinder('gold', 0.089, 0.069, [1.72, 1.004, s * 0.588], 'x', 12);
    cylinder('alloy', 0.096, 0.158, [2.128, 1.004, s * 0.588], 'x', 12);
    cylinder('tire', 0.063, 0.02, [2.209, 1.004, s * 0.588], 'x', 12);

    box('tail', [0.041, 0.097, 0.66], [-2.151, 0.773, s * 0.565], 0.014);
    cylinder('chrome', 0.132, 0.254, [-2.083, 0.433, s * 0.25], 'x', 12);
    cylinder('ink', 0.093, 0.028, [-2.208, 0.433, s * 0.25], 'x', 12);
    box('ink', [0.143, 0.42, 0.108], [-1.789, 1.252, s * 0.671], 0.016, [0, 0, 0.378]);
    box('paint', [0.377, 0.105, 1.084], [-1.839, 1.453, s * 0.648], 0.026, [0, s * 0.216, -0.157]);
    box('white', [0.35, 0.018, 0.21], [-1.901, 1.509, s * 0.926], 0.006, [0, s * 0.216, -0.157]);
    const endPlate: Outline = [[-2.158, 1.319], [-2.166, 1.638], [-1.737, 1.537], [-1.657, 1.338]];
    panel('ink', endPlate, 0.068, 0.009).position.z = s > 0 ? 1.144 : -1.212;
  }
  return root;
}
