import { Group, LatheGeometry, Mesh, Vector2 } from 'three';
import { kit, type Paint } from './kit.js';

/** A triangular tire wall. Each painted casing wraps around a dark, open bore. */
export function tires(): Group {
  const { root, material } = kit();
  const red = '#e72a1f';
  const height = 0.55;
  const profile = [
    [0.36, 0], [0.63, 0], [0.73, 0.085],
    [0.73, 0.155], [0.667, 0.185], [0.73, 0.215],
    [0.73, 0.305], [0.667, 0.335], [0.73, 0.365],
    [0.73, 0.435], [0.66, 0.515], [0.59, height],
    [0.54, height], [0.52, 0.505], [0.428, 0.505],
    [0.402, height], [0.36, height], [0.33, 0.502],
  ];
  const casing = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 20);
  const lining = new LatheGeometry([
    new Vector2(0.33, 0.502), new Vector2(0.33, 0.035), new Vector2(0.36, 0),
  ], 20);

  function stack(x: number, z: number, colors: Paint[]) {
    colors.forEach((color, level) => {
      const tire = new Mesh(casing, material(color));
      tire.add(new Mesh(lining, material('#0a0d17')));
      tire.position.set(x, level * height, z);
      root.add(tire);
    });
  }

  stack(0, -0.66, ['tire', 'white', red]);
  stack(-0.76, 0.66, [red, 'white']);
  stack(0.76, 0.66, [red, 'tire']);
  return root;
}
