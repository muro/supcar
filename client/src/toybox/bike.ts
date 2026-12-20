import { Group, Mesh, SphereGeometry, Vector3 } from 'three';
import { kit, type P, type Paint } from './kit.js';

/** Road Ripper. The rider and the bike lean as a single miniature. */
export function bike(): Group {
  const { root, box, hull, beam, cylinder, wheel, material } = kit();

  function oval(color: Paint, center: P, radii: P, tilt = 0) {
    const mesh = new Mesh(new SphereGeometry(1, 16, 10), material(color));
    mesh.position.set(...center);
    mesh.scale.set(...radii);
    mesh.rotation.z = tilt;
    root.add(mesh);
  }

  // Unlike the car the bike has both sides of each rim exposed.
  for (const [axle, radius, width] of [[-1.36, 0.61, 0.58], [1.39, 0.56, 0.46]]) {
    const rim = wheel(axle, 0, radius, width, 'gold', 'alloy');
    const reverse = new Group();
    for (const detail of rim.children) {
      if (detail.position.z > 0) reverse.add(detail.clone());
    }
    reverse.rotation.y = Math.PI;
    rim.add(reverse);
  }

  // Central engine, painted belly pan, fuel tank and narrow saddle.
  hull('ink', [[0.33, -0.55, 0.45, 0.29], [0.65, -0.8, 0.75, 0.42], [1.15, -0.74, 0.85, 0.31]], 0.05);
  hull('paint', [[0.26, -0.59, 0.35, 0.32], [0.41, -0.72, 0.55, 0.45], [0.55, -0.43, 0.64, 0.43]], 0.035);
  hull('paint', [[0.91, -0.34, 0.76, 0.37], [1.22, -0.31, 0.88, 0.49, 0.18],
    [1.46, 0.09, 0.7, 0.32, 0.14]], 0.07);
  box('tire', [0.98, 0.17, 0.68], [-0.67, 1.16, 0], 0.08, [0, 0, -0.105]);
  hull('paint', [[1.06, -1.05, -0.61, 0.27], [1.31, -1.68, -0.88, 0.4, 0.15],
    [1.48, -1.71, -1.1, 0.33, 0.12]], 0.035);
  box('white', [0.6, 0.012, 0.19], [-1.41, 1.481, 0]);
  box('tail', [0.09, 0.108, 0.49], [-1.676, 1.389, 0], 0.025);

  // Canted front fairing with a dark flyscreen and inset headlamp.
  hull('paint', [[1.19, 0.61, 1.19, 0.32], [1.37, 0.75, 1.51, 0.49, 0.17],
    [1.63, 0.77, 1.16, 0.39, 0.14]], 0.035);
  hull('glass', [[1.47, 0.73, 1.36, 0.37, 0.16], [1.72, 0.68, 0.94, 0.29, 0.1]], 0.03);
  box('ink', [0.13, 0.175, 0.625], [1.405, 1.337, 0], 0.055, [0, 0, 0.22]);
  box('lamp', [0.09, 0.117, 0.52], [1.45, 1.34, 0], 0.038, [0, 0, 0.22]);
  cylinder('alloy', 0.046, 1.63, [0.77, 1.43, 0], 'z', 12);

  // Rider in a crouch, jacket closed over the tucked knees.
  oval('ink', [-0.57, 1.295, 0], [0.36, 0.225, 0.39]);
  oval('paint', [-0.323, 1.495, 0], [0.485, 0.276, 0.398], 0.55);
  oval('white', [-0.13, 1.657, 0], [0.292, 0.227, 0.432], 0.43);
  oval('ink', [0.006, 1.754, 0], [0.25, 0.19, 0.267]);

  for (const s of [-1, 1]) {
    // Rear wishbone, exposed suspension, engine fins and high twin pipes.
    beam('alloy', [-1.36, 0.61, 0.34 * s], [-0.49, 0.69, 0.33 * s], 0.081);
    beam('gold', [-1.15, 0.63, 0.355 * s], [-0.86, 1.19, 0.355 * s], 0.063);
    cylinder('chrome', 0.102, 0.08, [-1.36, 0.61, 0.396 * s], 'z', 8);
    for (const y of [0.62, 0.71, 0.8, 0.89]) {
      box('alloy', [0.42, 0.042, 0.1], [0.4, y, s * 0.41], 0.01);
    }
    beam('chrome', [-0.39, 0.37, 0.416 * s], [-1.08, 0.83, 0.462 * s], 0.065);
    beam('alloy', [-0.958, 0.774, 0.462 * s], [-1.765, 1.05, 0.462 * s], 0.137);
    beam('chrome', [-1.64, 1.007, 0.462 * s], [-1.774, 1.054, 0.462 * s], 0.148);
    beam('ink', [-1.74, 1.043, 0.462 * s], [-1.79, 1.06, 0.462 * s], 0.104);

    beam('chrome', [1.39, 0.56, 0.279 * s], [0.911, 1.382, 0.279 * s], 0.071);
    beam('gold', [1.192, 0.9, 0.279 * s], [0.911, 1.382, 0.279 * s], 0.094);
    cylinder('ink', 0.124, 0.103, [1.39, 0.56, 0.32 * s], 'z', 16);
    cylinder('chrome', 0.069, 0.044, [1.39, 0.56, 0.375 * s], 'z', 8);
    box('white', [0.55, 0.112, 0.126], [0.52, 1.145, 0.444 * s], 0.028, [0, 0, 0.401]);

    // Stubby cannons mounted to the fairing, ahead of the knuckles.
    cylinder('ink', 0.085, 0.534, [1.259, 1.29, 0.482 * s], 'x', 12);
    cylinder('gold', 0.1, 0.096, [1.25, 1.29, 0.482 * s], 'x', 12);
    cylinder('alloy', 0.111, 0.149, [1.556, 1.29, 0.482 * s], 'x', 12);
    cylinder('tire', 0.068, 0.013, [1.633, 1.29, 0.482 * s], 'x', 12);

    // Knees hug the tank and heels sit just above the footrests.
    const knee: P = [0.012, 0.901, 0.508 * s];
    beam('ink', [-0.607, 1.299, 0.26 * s], knee, 0.185);
    oval('paint', [-0.298, 1.121, 0.556 * s], [0.322, 0.094, 0.057], -0.527);
    beam('tire', knee, [-0.497, 0.59, 0.503 * s], 0.145);
    oval('white', knee, [0.184, 0.184, 0.174]);
    box('ink', [0.495, 0.236, 0.278], [-0.397, 0.515, 0.545 * s], 0.085);
    box('alloy', [0.442, 0.055, 0.273], [-0.392, 0.412, 0.552 * s], 0.025);
    cylinder('gold', 0.054, 0.36, [-0.483, 0.367, 0.556 * s], 'z', 12);

    const shoulder: P = [-0.091, 1.646, 0.392 * s];
    const elbow: P = [0.224, 1.351, 0.68 * s];
    const grip: P = [0.77, 1.43, 0.665 * s];
    beam('paint', shoulder, elbow, 0.142);
    oval('paint', shoulder, [0.174, 0.164, 0.164]);
    oval('ink', elbow, [0.153, 0.145, 0.144]);
    beam('white', elbow, grip, 0.123);
    beam('ink', [0.55, 1.398, 0.669 * s], grip, 0.13);
    oval('paint', grip, [0.159, 0.151, 0.143]);
    oval('ink', [0.848, 1.391, 0.682 * s], [0.107, 0.113, 0.119]);
    cylinder('gold', 0.075, 0.062, [0.77, 1.43, 0.822 * s], 'z', 12);
  }

  // Helmet trim, crown stripe and visor follow the same ellipsoid.
  function shell(color: Paint, scale: number, from: number, width: number, top: number, height: number) {
    const shape = new SphereGeometry(1, 28, 12, Math.PI + from, width, top, height);
    const mesh = new Mesh(shape, material(color));
    mesh.position.set(0.15, 2.081, 0);
    mesh.scale.set(0.511 * scale, 0.475 * scale, 0.517 * scale);
    mesh.rotation.z = -0.119;
    root.add(mesh);
  }
  shell('paint', 1, -Math.PI, Math.PI * 2, 0, Math.PI);
  shell('white', 1.009, -0.225, 0.45, 0, 1.045);
  shell('white', 1.009, Math.PI - 0.225, 0.45, 0, 2.325);
  shell('ink', 1.026, -1.595, 3.19, 0.981, 1.002);
  shell('glass', 1.05, -1.462, 2.924, 1.069, 0.821);
  shell('#61c9ec', 1.061, -1.279, 1.104, 1.142, 0.062);
  for (const s of [-1, 1]) {
    cylinder('ink', 0.126, 0.048, [0.1, 2.093, 0.507 * s], 'z', 16);
    cylinder('gold', 0.071, 0.043, [0.1, 2.093, 0.529 * s], 'z', 12);
  }
  box('paint', [0.263, 0.199, 0.541], [0.493, 1.779, 0], 0.083, [0, 0, 0.11]);
  box('ink', [0.043, 0.082, 0.278], [0.621, 1.797, 0], 0.019, [0, 0, 0.11]);

  // Diagonal club clipped across the back of the rider.
  const bat = (t: number): P => new Vector3(-0.951, 1.514, -0.639)
    .lerp(new Vector3(-0.62, 1.944, 0.771), t).toArray();
  beam('ink', bat(0), bat(0.34), 0.047);
  beam('gold', bat(0), bat(0.046), 0.071);
  beam('gold', bat(0.31), bat(0.53), 0.071);
  beam('gold', bat(0.5), bat(1), 0.096);
  beam('ink', bat(0.86), bat(0.916), 0.099);
  for (const t of [0.36, 0.62]) {
    beam('ink', bat(t), [-0.439, 1.592, bat(t)[2]], 0.079);
    beam('tire', bat(t - 0.03), bat(t + 0.03), 0.103);
  }
  oval('gold', bat(1), [0.096, 0.096, 0.096]);
  return root;
}
