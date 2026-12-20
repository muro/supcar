import type { Group } from 'three';
import { kit } from './kit.js';

/** Pit lane garages with a glazed timing booth and a giant roof stopwatch. */
export function pit(): Group {
  const { root, box, cylinder, hull } = kit();
  const red = '#ee3021';
  const blue = '#1678ae';

  box('ink', [12, 0.22, 3.3], [0, 0.11, 0], 0.095);
  box('white', [11.74, 1.16, 2.7], [0, 0.76, -0.16], 0.075);
  box('ink', [11.85, 0.12, 2.86], [0, 1.31, -0.16], 0.052);
  box(red, [12, 0.25, 3], [0, 1.46, -0.15], 0.11);

  for (const side of [-1, 1]) {
    for (const center of [2.62, 4.72]) {
      const x = center * side;
      box('ink', [1.85, 0.98, 0.085], [x, 0.7, 1.19]);
      box(red, [1.69, 0.89, 0.065], [x, 0.67, 1.249], 0.025);
      box('glass', [1.53, 0.21, 0.034], [x, 0.92, 1.29]);
      for (const offset of [-0.27, 0.27]) {
        box('white', [0.052, 0.21, 0.042], [x + offset, 0.92, 1.29]);
      }
      box('gold', [1.71, 0.028, 0.17], [x, 0.224, 1.48]);

      // Skylights over the service bays.
      box('ink', [1.67, 0.095, 0.86], [x, 1.61, -0.65], 0.042);
      box(blue, [1.53, 0.095, 0.72], [x, 1.65, -0.65], 0.042);
      box('chrome', [0.084, 0.04, 0.755], [x, 1.70, -0.65]);
      box('#8ee2ff', [1.39, 0.014, 0.069], [x, 1.7, -0.91]);
    }
    for (let i = 0; i < 12; i++) {
      box('white', [0.34, 0.017, 0.34], [side * (1.62 + i * 0.34), 1.59, 0.575 + (i % 2) * 0.34]);
    }
    cylinder('gold', 0.09, 0.51, [side * 1.46, 0.465, 1.475], 'y', 12);
    cylinder('ink', 0.095, 0.106, [side * 1.46, 0.58, 1.475], 'y', 12);
  }

  // Stepped center section leaves a broad glass band visible from overhead.
  box('ink', [2.55, 1.04, 0.11], [0, 0.73, 1.19]);
  box(blue, [2.39, 0.94, 0.09], [0, 0.7, 1.24]);
  box('white', [0.095, 0.94, 0.06], [0, 0.7, 1.298]);
  box('gold', [3.01, 0.16, 3.04], [0, 1.63, 0], 0.07);
  hull(blue, [[1.69, -1.43, 1.43, 1.39, 0.32], [2.47, -1.2, 1.2, 0.96, 0.22]], 0.035);
  for (const x of [-0.91, 0, 0.91]) {
    box('ink', [0.075, 0.91, 0.07], [x, 2.08, 1.18], 0.022, [-0.504, 0, 0]);
  }
  box('ink', [2.75, 0.15, 2.15], [0, 2.47, 0], 0.068);
  box('white', [2.83, 0.15, 2.17], [0, 2.57, 0], 0.074);
  cylinder('gold', 0.89, 0.12, [0, 2.69, 0]);
  cylinder('ink', 0.753, 0.09, [0, 2.765, 0]);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    box('white', [0.071, 0.025, i % 3 === 0 ? 0.21 : 0.105],
      [0.615 * Math.sin(a), 2.818, 0.615 * Math.cos(a)], 0, [0, a, 0]);
  }
  box(red, [0.12, 0.053, 0.765], [0.15, 2.858, -0.18], 0.022, [0, -0.695, 0]);
  cylinder('white', 0.135, 0.061, [0, 2.914, 0], 'y', 12);

  return root;
}
