import { ExtrudeGeometry, Group, Mesh, Shape, Vector2 } from 'three';
import { kit, type Paint } from './kit.js';

type Profile = [number, number][];

/** Gladiator — a V8 hot rod in a legionary helmet, with twin reaping wheels. */
export function chariot(): Group {
  const { root, material, box, beam, cylinder, wheel, hull } = kit();

  function casting(outline: Profile, depth: number, bevel = 0) {
    const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
    shape.closePath();
    return new ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel,
    }).translate(0, 0, -depth / 2);
  }
  function plate(color: Paint, outline: Profile, depth: number, bevel: number, z = 0) {
    const mesh = new Mesh(casting(outline, depth, bevel), material(color));
    mesh.position.z = z;
    root.add(mesh);
    return mesh;
  }

  // Narrow chassis between the exposed axle ends, with a wider armored tub in the middle.
  hull('ink', [[0.21, -1.96, 2.06, 0.5], [0.49, -2.08, 2.13, 0.63]], 0.04);
  hull('paint', [[0.41, -2.1, 2.02, 0.62], [1.02, -2.02, 1.96, 0.57]], 0.045);
  hull('paint', [
    [0.37, -0.84, 0.77, 0.83, 0.17], [0.92, -0.89, 0.72, 0.94, 0.21],
    [1.23, -0.91, 0.49, 0.82, 0.15],
  ], 0.05);
  hull('ink', [[0.28, -0.8, 0.81, 0.86], [0.46, -0.78, 0.81, 0.92]], 0.025);
  cylinder('alloy', 0.115, 1.94, [1.49, 0.48, 0], 'z');
  box('ink', [0.18, 0.21, 1.72], [-2.092, 0.43, 0], 0.034);

  // A narrow gold brow separates the crest from the panoramic dark visor.
  hull('glass', [
    [1.1, -1.78, 0.49, 0.855, 0.29], [1.41, -1.78, 0.41, 0.83, 0.29],
    [1.78, -1.54, 0.18, 0.693, 0.23],
  ], 0.05);
  hull('gold', [[1.62, -1.72, 0.32, 0.81, 0.26], [1.73, -1.64, 0.25, 0.766, 0.25]], 0.022);
  hull('paint', [
    [1.705, -1.68, 0.27, 0.78, 0.25], [1.87, -1.49, 0.09, 0.686, 0.23],
    [1.965, -1.18, -0.2, 0.447, 0.16],
  ], 0.025);
  box('gold', [0.102, 0.492, 0.126], [0.386, 1.431, 0], 0.025, [0, 0, 0.434]);
  plate('gold', [[-2.025, 1.617], [-1.606, 1.968], [-1.16, 2.013], [-0.22, 2.008],
    [0.05, 1.848], [-0.58, 1.77], [-1.36, 1.625]], 0.263, 0.015);
  plate('paint', [[-2.166, 1.739], [-1.711, 2.12], [-0.195, 2.14], [0.055, 1.958],
    [-0.51, 1.97], [-1.586, 1.943]], 0.199, 0.016);
  for (let i = 0; i < 5; i++) {
    box('ink', [0.041, 0.028, 0.222], [-1.491 + 0.247 * i, 2.125 + 0.003 * i, 0], 0.008);
  }

  // Tall vertical grille, gold guard and inset slats.
  box('gold', [0.225, 0.878, 1.075], [2.01, 0.775, 0], 0.105);
  box('ink', [0.097, 0.728, 0.884], [2.115, 0.778, 0], 0.044);
  for (let i = -3; i <= 3; i++) {
    box('alloy', [0.056, 0.584, 0.048], [2.166, 0.773, 0.112 * i], 0.015);
  }
  box('ink', [0.224, 0.152, 1.66], [2.11, 0.309, 0], 0.044);
  hull('paint', [[1.006, 0.43, 1.995, 0.56], [1.164, 0.516, 1.972, 0.525]], 0.035);
  box('gold', [1.401, 0.025, 0.19], [1.229, 1.169, 0], 0.008);

  for (const side of [-1, 1]) {
    wheel(-1.468, side * 0.919, 0.666, 0.583, 'gold', 'chrome');
    wheel(1.49, side * 0.946, 0.48, 0.417, 'gold', 'chrome');
    const haunch: Profile = [[-2.134, 1.114], [-1.962, 1.447], [-1.351, 1.539], [-0.952, 1.337],
      [-0.627, 0.961], [-0.743, 0.77], [-0.989, 1.215], [-1.296, 1.366], [-1.749, 1.338]];
    plate('paint', haunch, 0.65, 0.024, side * 0.862);
    plate('gold', [[-2.068, 1.186], [-1.93, 1.393], [-1.362, 1.475],
      [-1.262, 1.415], [-1.899, 1.345]], 0.013, 0, side * 1.209);
    box('tail', [0.121, 0.135, 0.42], [-2.085, 1.185, side * 0.863], 0.032);
    cylinder('gold', 0.168, 0.167, [-0.979, 1.491, side * 0.827], 'z', 14);
    cylinder('ink', 0.087, 0.047, [-0.979, 1.491, side * 0.913], 'z', 8);
    beam('gold', [-0.972, 1.53, side * 0.839], [-0.735, 1.047, side * 0.917], 0.064);

    // Shield-shaped door badges and an inset white 5 on both sides.
    plate('gold', [[-0.633, 1.145], [0.194, 1.145], [0.114, 0.677],
      [-0.217, 0.485], [-0.562, 0.705]], 0.073, 0.016, side * 0.937);
    plate('ink', [[-0.566, 1.093], [0.12, 1.093], [0.061, 0.713],
      [-0.217, 0.55], [-0.512, 0.738]], 0.02, 0, side * 0.99);
    const five: Profile = [[0.157, 1.046], [-0.159, 1.046], [-0.159, 0.816], [0.068, 0.816],
      [0.068, 0.75], [-0.159, 0.75], [-0.159, 0.672], [0.157, 0.672], [0.157, 0.892],
      [-0.07, 0.892], [-0.07, 0.967], [0.157, 0.967]];
    plate('white', five.map(([x,y]) => [side * x - 0.22, y]), 0.011, 0, side * 1.003);

    // Eight upward swept, hollow exhaust stacks on the hot rod's exposed banks.
    for (let i = 0; i < 4; i++) {
      const x = 0.448 + i * 0.209;
      const y = 1.44 - i * 0.061;
      beam('chrome', [x + 0.202, 0.823, side * 0.53], [x, y, side * 0.935], 0.089);
      beam('ink', [x, y, side * 0.935], [x - 0.004, y + 0.011, side * 0.944], 0.062);
    }
    cylinder('ink', 0.156, 0.556, [0.876, 1.255, side * 0.313], 'x', 10);
    cylinder('alloy', 0.097, 0.941, [1.573, 1.255, side * 0.313], 'x', 12);
    cylinder('gold', 0.135, 0.132, [1.246, 1.255, side * 0.313], 'x', 12);
    cylinder('ink', 0.13, 0.289, [2.045, 1.255, side * 0.313], 'x', 12);
    cylinder('chrome', 0.123, 0.068, [2.191, 1.255, side * 0.313], 'x', 12);
    cylinder('ink', 0.077, 0.019, [2.227, 1.255, side * 0.313], 'x', 12);
    cylinder('ink', 0.193, 0.248, [1.982, 0.795, side * 0.674], 'x');
    cylinder('gold', 0.171, 0.096, [2.088, 0.795, side * 0.674], 'x');
    cylinder('lamp', 0.139, 0.055, [2.137, 0.795, side * 0.674], 'x');

    // Outriggers are fixed. Only the individual rotor finishes turn after batching.
    const z = 2.15 * side;
    beam('ink', [-0.2, 0.343, side * 0.868], [-0.2, 0.343, z], 0.135);
    box('paint', [0.55, 0.165, 0.566], [-0.2, 0.359, side * 1.061], 0.047);
    cylinder('alloy', 0.243, 0.195, [-0.2, 0.339, z], 'y', 14);
    const rotor = (color: Paint) => {
      const finish = material(color).clone();
      finish.name = 'rotor-' + (side < 0 ? 'left-' : 'right-') + color;
      return finish;
    };
    const steel = rotor('chrome');
    const gold = rotor('gold');
    const black = rotor('ink');
    const sickle: Profile = [[0.08, -0.1], [0.486, -0.17], [0.766, -0.102],
      [0.914, 0.087], [0.634, 0.031], [0.254, 0.163], [0.08, 0.163]];
    const blade = casting(sickle.map(([x, y]) => [x, y * side]), 0.056, 0.013);
    for (let b = 0; b < 4; b++) {
      const mesh = new Mesh(blade, steel);
      mesh.position.set(-0.2, 0.56, z);
      mesh.rotation.set(-Math.PI / 2, b * Math.PI / 2 + side * 0.264, 0, 'YXZ');
      root.add(mesh);
    }
    cylinder('ink', 0.297, 0.191, [-0.2, 0.543, z], 'y', 16).material = black;
    cylinder('gold', 0.244, 0.11, [-0.2, 0.669, z], 'y', 12).material = gold;
    cylinder('ink', 0.136, 0.064, [-0.2, 0.732, z], 'y', 6).material = black;
    cylinder('chrome', 0.063, 0.058, [-0.2, 0.757, z], 'y', 6).material = steel;
  }
  return root;
}
