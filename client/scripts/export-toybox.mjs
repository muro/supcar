import { mkdir, writeFile } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { assemble, props, vehicles } from '../src/toybox/models.ts';

// The Three.js binary exporter uses FileReader even for untextured meshes.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

const output = new URL('../../dist/toybox/', import.meta.url);
await mkdir(output, { recursive: true });
const names = {
  balanced: 'vagabond', bike: 'road-ripper', light: 'interceptor', heavy: 'deliverator',
  chariot: 'gladiator', tree: 'pine', building: 'pit', rock: 'tires',
};

for (const [id, make] of Object.entries({ ...vehicles, ...props })) {
  const name = names[id] || id;
  const model = assemble(make());
  model.name = name;
  for (const mesh of model.children) {
    mesh.geometry = mergeVertices(mesh.geometry);
    mesh.name = mesh.material.name;
  }
  const glb = await new GLTFExporter().parseAsync(model, { binary: true, trs: true });
  const result = await new GLTFLoader().parseAsync(glb, '');
  if (result.scene.children[0]?.children.length !== model.children.length) {
    throw new Error(`Missing parts in ${name}.glb`);
  }
  await writeFile(new URL(name + '.glb', output), new Uint8Array(glb));
  console.log(`${name}.glb · ${Math.round(glb.byteLength / 1024)} KiB`);
}
