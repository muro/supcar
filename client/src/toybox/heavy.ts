import { Group, Mesh, TorusGeometry } from 'three';
import { kit } from './kit.js';

/** Deliverator. A six-wheel recovery rig with a split plow and a roof-mounted flak gun. */
export function heavy(): Group {
  const { root, box, hull, cylinder, beam, wheel, material } = kit();

  // Slab chassis, overhanging recovery deck and rear crossmember.
  hull('ink', [
    [0.26, -2.34, 1.88, 0.81, 0.12],
    [0.48, -2.49, 2.01, 1, 0.14],
    [1.08, -2.42, 1.95, 1, 0.16],
  ]);
  box('alloy', [0.2, 0.32, 2.08], [-2.43, 0.57, 0], 0.055);
  box('ink', [2.45, 0.15, 2.66], [-1.31, 1.17, 0], 0.065);
  hull('paint', [
    [1.22, -2.5, -0.15, 1.31, 0.12],
    [1.43, -2.43, -0.15, 1.27, 0.16],
  ], 0.035);
  box('ink', [2.16, 0.07, 1.58], [-1.31, 1.43, 0], 0.03);

  // Low armored nose and a cut-back cab under a projecting sun visor.
  hull('paint', [
    [0.49, -0.19, 1.95, 1.08, 0.11],
    [1.37, -0.19, 1.99, 1.08, 0.11],
    [1.51, -0.14, 1.9, 1.015, 0.16],
  ], 0.035);
  hull('glass', [
    [1.49, -0.1, 1.86, 1.02, 0.14],
    [2.14, 0.01, 1.38, 0.97, 0.12],
  ], 0.036);
  hull('paint', [
    [2.11, -0.075, 1.58, 1.075, 0.16],
    [2.22, -0.04, 1.47, 1.01, 0.15],
    [2.255, 0.11, 1.31, 0.87, 0.12],
  ], 0.024);
  beam('ink', [1.875, 1.48, 0], [1.414, 2.12, 0], 0.052);
  box('ink', [0.12, 0.49, 1.09], [1.99, 1.166, 0], 0.046);
  for (const y of [1.13, 1.22, 1.31]) {
    box('alloy', [0.048, 0.039, 0.98], [2.054, y, 0], 0.012);
  }
  box('gold', [0.05, 0.16, 0.16], [2.088, 1.22, 0], 0.014, [Math.PI / 4, 0, 0]);

  // Swivelling base between paired amber beacons, with a stout twin muzzle.
  cylinder('ink', 0.48, 0.12, [0.56, 2.29, 0], 'y', 12);
  box('alloy', [0.74, 0.32, 0.75], [0.59, 2.48, 0], 0.078);
  box('paint', [0.56, 0.09, 0.71], [0.52, 2.615, 0], 0.044);

  // Rear winch and hook suspended from the boom.
  cylinder('gold', 0.215, 1.19, [-0.82, 1.624, 0], 'z', 12);
  cylinder('ink', 0.16, 0.67, [-2.26, 2.14, 0], 'z', 12);
  beam('alloy', [-2.415, 2.14, 0], [-2.415, 1.88, 0], 0.039);
  const hook = new Mesh(new TorusGeometry(0.132, 0.047, 8, 18, Math.PI * 1.58), material('gold'));
  hook.position.set(-2.415, 1.775, 0);
  hook.rotation.z = 0.95;
  root.add(hook);

  for (const side of [-1, 1]) {
    for (const x of [-1.91, -0.735, 1.38]) {
      wheel(x, side * 1.1, 0.552, 0.553, 'alloy', 'gold');
    }
    box('tail', [0.06, 0.16, 0.41], [-2.533, 0.57, 0.71 * side], 0.022);
    box('white', [2.04, 0.058, 0.14], [-1.32, 1.423, 1.013 * side], 0.018);
    box('paint', [1.47, 0.18, 0.48], [1.328, 1.201, 1.11 * side], 0.067);
    box('ink', [1.395, 0.09, 0.453], [1.33, 1.15, 1.145 * side], 0.044);
    box('alloy', [0.732, 0.13, 0.49], [0.255, 0.491, 1.088 * side], 0.026);
    box('ink', [0.56, 0.055, 0.09], [0.244, 0.542, 1.26 * side], 0.022);

    // White racing numeral, mirrored placement keeps it legible on both doors.
    box('white', [0.111, 0.541, 0.03], [0.24 + side * 0.112, 0.935, 1.084 * side]);
    box('white', [0.469, 0.11, 0.03], [0.24, 0.837, 1.087 * side]);
    box('white', [0.113, 0.397, 0.03], [0.24 - side * 0.092, 1.037, 1.09 * side], 0, [0, 0, -0.532 * side]);
    box('ink', [0.187, 0.062, 0.056], [0.077, 1.342, 1.09 * side], 0.016);
    beam('paint', [-0.021, 1.46, 0.991 * side], [0.08, 2.15, 0.96 * side], 0.103);
    beam('paint', [1.721, 1.48, 0.97 * side], [1.26, 2.15, 0.928 * side], 0.089);
    beam('ink', [0.783, 1.482, 1.01 * side], [0.783, 2.142, 0.956 * side], 0.044);
    beam('ink', [1.386, 1.7, 0.966 * side], [1.386, 1.7, 1.285 * side], 0.037);
    box('ink', [0.156, 0.32, 0.187], [1.388, 1.768, 1.278 * side], 0.035);
    box('chrome', [0.127, 0.33, 0.433], [1.982, 1.238, 0.776 * side], 0.043);
    box('lamp', [0.1, 0.204, 0.335], [2.034, 1.246, 0.776 * side], 0.034);

    cylinder('ink', 0.148, 0.086, [1.113, 2.28, 0.731 * side], 'y', 12);
    cylinder('gold', 0.121, 0.172, [1.113, 2.396, 0.731 * side], 'y', 12);
    cylinder('ink', 0.129, 0.881, [1.331, 2.481, 0.175 * side], 'x', 12);
    cylinder('gold', 0.151, 0.12, [1.057, 2.481, 0.175 * side], 'x', 12);
    cylinder('alloy', 0.17, 0.306, [1.783, 2.481, 0.175 * side], 'x', 12);
    cylinder('ink', 0.113, 0.018, [1.939, 2.481, 0.175 * side], 'x', 12);

    // Heat shields around the polished vertical exhausts.
    cylinder('chrome', 0.122, 1.12, [-0.416, 1.991, 0.958 * side], 'y', 16);
    cylinder('ink', 0.164, 0.502, [-0.416, 1.685, 0.958 * side], 'y', 16);
    cylinder('gold', 0.163, 0.07, [-0.416, 1.973, 0.958 * side], 'y', 16);
    cylinder('ink', 0.089, 0.025, [-0.416, 2.546, 0.958 * side], 'y', 16);
    beam('alloy', [-1.64, 1.444, 0.46 * side], [-1.892, 1.99, 0.334 * side], 0.092);
    beam('paint', [-0.807, 1.631, 0.479 * side], [-2.26, 2.14, 0.25 * side], 0.143);
    cylinder('chrome', 0.09, 0.065, [-0.82, 1.624, 0.613 * side], 'z', 8);

    // Angle both halves of the blade inward so the leading point splits wrecks.
    const blade = new Group();
    blade.position.set(2.5, 0.589, 0);
    blade.rotation.set(0, -0.222 * side, 0.18, 'YXZ');
    blade.add(box('ink', [0.195, 0.808, 1.573], [0, 0, side * 0.772], 0.035));
    blade.add(box('chrome', [0.218, 0.123, 1.582], [0.016, -0.389, side * 0.772], 0.026));
    blade.add(box('paint', [0.217, 0.142, 1.587], [0, 0.381, side * 0.772], 0.029));
    for (let stripe = 0; stripe < 3; stripe++) {
      blade.add(box('gold', [0.018, 0.65, 0.214], [0.101, 0, side * (0.295 + stripe * 0.478)],
        0, [-side * 0.464, 0, 0]));
    }
    blade.add(box('alloy', [0.239, 0.939, 0.095], [0, 0, side * 1.537], 0.021));
    root.add(blade);
    beam('alloy', [1.89, 0.58, side * 0.67], [2.34, 0.59, side * 0.67], 0.095);
  }
  return root;
}
