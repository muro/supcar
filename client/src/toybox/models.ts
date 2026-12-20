import { BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarClassId } from '@supcar/shared';
import { bike } from './bike.js';
import { heavy } from './heavy.js';
import { light } from './light.js';
import { chariot } from './chariot.js';
import { balanced } from './balanced.js';
import { grandstand } from './grandstand.js';
import { pine } from './pine.js';
import { pit } from './pit.js';
import { tires } from './tires.js';
import { pickup } from './pickup.js';

export const props = { grandstand, tree: pine, building: pit, rock: tires, pickup };
export const vehicles = { balanced, light, heavy, bike, chariot } satisfies Record<CarClassId, () => Group>;

// Bake static detail into a single draw call per finish. Instances share the geometry
// and all finishes except the driver's paint.
export function assemble(source: Group) {
  const batches = new Map<MeshStandardMaterial, BufferGeometry[]>();
  source.updateMatrixWorld();
  source.traverse(part => {
    if (!(part instanceof Mesh)) return;
    const geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    geo.applyMatrix4(part.matrixWorld);
    for (const attr of Object.keys(geo.attributes)) {
      if (attr !== 'position' && attr !== 'normal') geo.deleteAttribute(attr);
    }
    let batch = batches.get(part.material);
    if (!batch) batches.set(part.material, batch = []);
    batch.push(geo);
  });
  const group = new Group();
  for (const [material, batch] of batches) {
    const mesh = new Mesh(mergeGeometries(batch), material);
    if (material.name.startsWith('rotor-')) {
      const side = material.name.startsWith('rotor-left-') ? -1 : 1;
      mesh.position.set(-0.2, 0.56, side * 2.15);
      mesh.geometry.translate(0.2, -0.56, -side * 2.15);
      mesh.userData.spin = side;
    }
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

export function paintModel(group: Group, color: string) {
  for (const child of group.children) {
    if (child instanceof Mesh && child.material.name === 'paint') {
      child.material = child.material.clone();
      child.material.color.set(color);
    }
  }
}
