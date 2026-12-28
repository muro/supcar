import { BufferGeometry, Float32BufferAttribute, Group, Mesh, SphereGeometry } from 'three';
import { kit, type P, type Paint } from './kit.js';

// Each row describes a transverse section from the tail to the nose.
// Interpolate the widths and heights separately so the waist can pinch in.
type Section = [x: number, halfWidth: number, height: number];
function profile(rows: Section[], x: number, axis: 1 | 2) {
  const i = rows.findIndex(row => row[0] >= x);
  if (i < 1) return rows[i === 0 ? 0 : rows.length - 1][axis];
  const a = rows[i - 1], b = rows[i];
  const prev = rows[Math.max(0, i - 2)], next = rows[Math.min(i + 1, rows.length - 1)];
  const span = b[0] - a[0], t = (x - a[0]) / span;
  const m = span * (b[axis] - prev[axis]) / (b[0] - prev[0]);
  const n = span * (next[axis] - a[axis]) / (next[0] - a[0]);
  return a[axis] + (b[axis] - a[axis]) * t * t * (3 - 2 * t) +
    t * (1 - t) * (m * (1 - t) - n * t);
}

const body: Section[] = [
  [-2.43, 0.02, 0.65], [-2.37, 0.51, 0.76], [-2.09, 0.86, 0.87],
  [-1.44, 1.01, 0.96], [-0.52, 0.92, 0.95], [0.25, 0.91, 0.95],
  [1.46, 0.99, 0.92], [2.03, 0.93, 0.83], [2.32, 0.73, 0.70],
  [2.45, 0.37, 0.6], [2.48, 0.015, 0.55],
];
const cabin: Section[] = [
  [-2.07, 0.18, 0.85], [-1.76, 0.56, 1.06], [-1.27, 0.72, 1.33],
  [-0.81, 0.782, 1.47], [-0.24, 0.79, 1.47], [0.06, 0.773, 1.42],
  [0.49, 0.72, 1.09], [0.63, 0.51, 0.91],
];

/** Interceptor, with a recessed grille, a long clamshell bonnet and a glass fastback. */
export function light(): Group {
  const { root, material, wheel, cylinder, beam, box } = kit();

  // Adjacent panels share the same surface function, including the paint band.
  function sheet(color: Paint, length: number, width: number, sample: (u: number, v: number) => P) {
    const positions: number[] = [], indices: number[] = [];
    for (let i = 0; i <= length; i++) {
      for (let j = 0; j <= width; j++) {
        positions.push(...sample(i / length, j / width));
        if (i === length || j === width) continue;
        const a = i * (width + 1) + j, b = a + width + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    root.add(new Mesh(geo, material(color)));
  }

  function oval(color: Paint, center: P, radii: P, angle = 0) {
    const mesh = new Mesh(new SphereGeometry(1, 28, 16), material(color));
    mesh.position.set(...center);
    mesh.scale.set(...radii);
    mesh.rotation.z = angle;
    root.add(mesh);
  }

  function shell(x: number, v: number): P {
    const w = profile(body, x, 1), h = profile(body, x, 2);
    const a = (2 * v - 1) * Math.PI;
    const z = Math.sin(a), top = Math.cos(a);
    // Raise the wings on either side of the centre pressing.
    const ridge = Math.exp(-Math.pow((Math.abs(z) - 0.74) * 6, 2));
    const wing = 0.14 * ridge * Math.min(1, Math.abs(x * 0.85)) * Math.min(1, w);
    const arch = Math.sqrt(Math.max(0, 0.436 ** 2 - (Math.abs(x) - 1.47) ** 2));
    const belt = Math.max(0.56, 0.39 + arch);
    const base = 0.235 + Math.max(0, Math.abs(x) - 1.97) * 0.5;
    const y = top > 0 ? belt + (h - belt) * Math.pow(top, 0.78) + wing
      : base + (belt - base) * (1 + top) + arch * Math.pow(Math.abs(z), 6) * -top;
    const bonnet = Math.max(0, 1 - ((x - 1.11) / 0.98) ** 2);
    const bulge = top > 0 ? 0.065 * bonnet * Math.exp(-((z / 0.2) ** 2)) : 0;
    return [x, y + bulge, w * z];
  }
  sheet('paint', 118, 40, (u, v) => shell(-2.43 + 4.91 * u, v));
  sheet('#ffb20c', 10, 34, (u, v) => {
    const [x,y,z] = shell(1.57 + 0.285 * u, 0.255 + v * 0.49);
    return [x, y + 0.007, z * 1.008];
  });


  function canopy(x: number, v: number, offset = 0): P {
    const a = (v - 0.5) * Math.PI;
    const z = profile(cabin, x, 1) * Math.sin(a);
    const y = 0.82 + (profile(cabin, x, 2) - 0.82) * Math.pow(Math.max(0, Math.cos(a)), 0.77);
    return [x, y + offset, z];
  }
  sheet('glass', 48, 28, (u, v) => canopy(-2.07 + u * 2.7, v));
  sheet('paint', 20, 20, (u, v) => canopy(-1.14 + 1.23 * u, 0.224 + 0.552 * v, 0.012));
  for (const x of [-1.14, 0.09]) {
    for (let j = 0; j < 12; j++) {
      beam('chrome', canopy(x, 0.224 + j * 0.046, 0.01), canopy(x, 0.27 + j * 0.046, 0.01), 0.018);
    }
  }
  // Lay the ivory number disc directly onto the curved roof.
  sheet('white', 16, 12, (u, v) => {
    const dx = 2 * u - 1;
    const z = (v * 2 - 1) * 0.414 * Math.sqrt(1 - dx * dx);
    const x = -0.52 + 0.414 * dx;
    return canopy(x, 0.5 + Math.asin(z / profile(cabin, x, 1)) / Math.PI, 0.022);
  });
  function number(x: number, z: number, w: number, d: number, slope = 0) {
    sheet('#161424', 2, 8, (u, v) => {
      const px = x + (u - 0.5) * w - slope * (v - 0.5);
      const pz = z + (v - 0.5) * d;
      return canopy(px, 0.5 + Math.asin(pz / profile(cabin, px, 1)) / Math.PI, 0.031);
    });
  }
  number(-0.64, 0, 0.093, 0.418);
  number(-0.69, -0.15, 0.097, 0.074, 0.04);
  number(-0.403, -0.164, 0.225, 0.09);
  number(-0.398, 0.035, 0.099, 0.35, 0.134);

  oval('chrome', [2.401, 0.532, 0], [0.105, 0.154, 0.46]);
  oval('ink', [2.427, 0.529, 0], [0.093, 0.125, 0.425]);
  for (const s of [-1, 1]) {
    for (const axle of [-1.47, 1.47]) wheel(axle, 0.887 * s, 0.396, 0.274, 'chrome', 'alloy');
    // Window surrounds, rear quarter pillars and chrome sills.
    for (const [x, dx] of [[-1.14, -0.605], [0.09, 0.46], [-0.84, -0.04]]) {
      for (let i = 0; i < 7; i++) {
        const point = (u: number) => canopy(x + dx * u, 0.5 + s * (0.276 + 0.18 * u), 0.012);
        beam(x < -1 ? 'paint' : 'chrome', point(i / 7), point((i + 1) / 7), x < -1 ? 0.055 : 0.018);
      }
    }
    // Slim chrome rain gutters along the side windows.
    for (let i = 0; i < 24; i++) {
      const trim = (t: number) => canopy(-1.59 + 2.08 * t, 0.5 + s * 0.424, 0.025);
      beam('chrome', trim(i / 24), trim((i + 1) / 24), 0.016);
    }
    beam('chrome', [-1.04, 0.35, 0.822 * s], [1.04, 0.35, 0.822 * s], 0.023);
    beam('chrome', [0.31, 0.905, 0.79 * s], [0.33, 1.02, 0.964 * s], 0.021);
    oval('chrome', [0.32, 1.041, s * 0.998], [0.083, 0.067, 0.105]);
    box('chrome', [0.163, 0.026, 0.048], [-0.91, 0.754, s * 0.935], 0.012);
    // Follow the door skin around the narrow waist.
    const flank = (x: number, y: number, inset: number): P => {
      const height = profile(body, x, 2);
      const cosine = y > 0.56 ? ((y - 0.56) / (height - 0.56)) ** (1 / 0.78) : (y - 0.56) / 0.325;
      const point = shell(x, 0.5 + s * Math.acos(cosine) / (2 * Math.PI));
      point[2] += inset * s;
      return point;
    };
    sheet('white', 22, 20, (u, v) => {
      const t = 2 * u - 1;
      return flank(-0.35 + t * 0.283, 0.615 - (v - 0.5) * 0.545 * Math.sqrt(1 - t*t) * s, 0.008);
    });
    for (const [x, offset, width, height, lean] of [[-0.08, 0, 0.058, 0.264, 0.012],
        [-0.109, -0.085, 0.044, 0.055, 0.026], [0.087, -0.103, 0.15, 0.057, 0],
        [0.082, 0.025, 0.06, 0.21, 0.084]]) {
      sheet('ink', 2, 10, (u, v) => {
        const t = (v - 0.5) * s;
        return flank(-0.35 + (u - 0.5) * width + (x - t * lean) * s, 0.615 - offset - t * height, 0.014);
      });
    }
    // Glass-covered headlamps and small concealed grille guns.
    oval('chrome', [2.146, 0.779, 0.622 * s], [0.244, 0.101, 0.15], -0.46);
    oval('lamp', [2.182, 0.81, 0.622 * s], [0.192, 0.093, 0.12], -0.46);
    cylinder('alloy', 0.038, 0.12, [2.497, 0.532, 0.238 * s], 'x');
    cylinder('ink', 0.027, 0.017, [2.563, 0.532, 0.238 * s], 'x');
    beam('chrome', [2.455, 0.51, 0.5 * s], [2.202, 0.52, 0.9 * s], 0.042);
    beam('chrome', [-2.415, 0.465, 0.04 * s], [-2.249, 0.465, 0.778 * s], 0.039);
    oval('tail', [-2.327, 0.657, 0.538 * s], [0.053, 0.043, 0.124]);
    cylinder('ink', 0.058, 0.235, [-2.344, 0.32, 0.079 * s], 'x');
    for (let i = 0; i < 7; i++) {
      box('ink', [0.019, 0.012, 0.168], [0.745 + i * 0.055, 0.945, 0.359 * s], 0.004, [0, 0, -0.025]);
    }
  }
  return root;
}
