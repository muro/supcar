import { describe, expect, it } from 'vitest';
import { Box3, Mesh, Vector3 } from 'three';
import { CAR_CLASSES, CarClassId } from '@supcar/shared';
import { assemble, paintModel, props, vehicles } from './models.js';

describe('Toybox models', () => {
  for (const [id, build] of Object.entries({ ...vehicles, ...props })) {
    it(`builds a grounded ${id} with finite geometry`, () => {
      const model = assemble(build());
      const bounds = new Box3().setFromObject(model);
      const size = bounds.getSize(new Vector3());
      expect(Math.abs(bounds.min.y)).toBeLessThan(0.05);
      expect(Math.min(...size.toArray())).toBeGreaterThan(0.5);
      for (const mesh of model.children as Mesh[]) {
        for (const attr of ['position', 'normal']) {
          expect(mesh.geometry.getAttribute(attr).array.every(Number.isFinite)).toBe(true);
        }
      }
      if (id in CAR_CLASSES) {
        // Even mid-roll, the body must fit in its 7.5-unit tile.
        const pivot = new Vector3(0, 0.85, 0);
        const point = new Vector3();
        let radius = 0;
        for (const mesh of model.children as Mesh[]) {
          const positions = mesh.geometry.getAttribute('position');
          for (let i = 0; i < positions.count; i++) {
            point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
            radius = Math.max(radius, point.distanceTo(pivot));
          }
        }
        expect(radius).toBeLessThan(3.75);
        const second = model.clone();
        paintModel(second, '#00d4ff');
        const paint = (group: typeof model) => (group.children as Mesh[])
          .find(mesh => !Array.isArray(mesh.material) && mesh.material.name === 'paint') as Mesh;
        expect(paint(second).material).not.toBe(paint(model).material);
        expect(paint(second).geometry).toBe(paint(model).geometry);
      }
    });
  }

  it('provides a different sculpt for every class and separate pivots for the two blades', () => {
    const classes = Object.keys(CAR_CLASSES) as CarClassId[];
    expect(new Set(classes.map(id => vehicles[id])).size).toBe(classes.length);
    const blades = assemble(vehicles.chariot()).children.filter(p => p.userData.spin);
    expect(new Set(blades.map(p => p.position.z))).toEqual(new Set([-2.15, 2.15]));
  });
});
