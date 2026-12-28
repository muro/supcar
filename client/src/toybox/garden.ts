import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { Planting } from '../scenery.js';

type Point = [number, number, number];
type UV = [number, number];
const plain: UV = [-1, -1];
const tau = 2 * Math.PI;

// Each species is one shared mesh. Y is height, X and Z follow the road map.
export function gardenModel(kind: Planting['kind']) {
  const vertices: number[] = [], pigment: number[] = [], coords: number[] = [];
  let seed = 73;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  function tri(a: Point, b: Point, c: Point, color: number, u = plain, v = plain, w = plain) {
    vertices.push(...a, ...b, ...c);
    coords.push(...u, ...v, ...w);
    for (let i = 0; i < 3; i++) pigment.push((color >> 16) / 255, (color >> 8 & 255) / 255, (color & 255) / 255);
  }
  function quad(a: Point, b: Point, c: Point, d: Point, color: number) {
    tri(a, b, c, color);
    tri(c, d, a, color);
  }
  // UVs refer to the original painted masonry and terracotta in the 540-unit plan.
  function finish(a: Point, b: Point, c: Point, d: Point, u: UV, v: UV, w: UV, t: UV, tint = 0xffffff) {
    tri(a, b, c, tint, u, v, w);
    tri(c, d, a, tint, w, t, u);
  }
  function block(x: number, y: number, z: number, w: number, h: number, depth: number, color: number) {
    const foot: Point[] = [[x,y,z], [x+w,y,z], [x+w,y,z+depth], [x,y,z+depth]];
    const top = foot.map(([a,,b]): Point => [a,y+h,b]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(foot[i], foot[j], top[j], top[i], color);
    }
    quad(top[0], top[1], top[2], top[3], color);
  }

  function villa() {
    // Two intersecting wings, a hipped tile roof, raised ridge caps and flues.
    block(319, 0, 237, 152, 151, 130, 0xd8aa80);
    block(287, 0, 242, 42, 119, 101, 0xb76e47);
    finish([286,119,344],[325,119,344],[325,0,344],[286,0,344],
      [288,284],[331,284],[331,356],[288,356]);
    block(285, 116, 341, 41, 4, 5, 0x693829);
    finish([319,151,368],[471,151,368],[471,0,368],[319,0,368],
      [321,273],[472,273],[472,368],[321,368]);
    block(314, 147, 231, 164, 8, 144, 0x532d2c);
    const ridgeL: Point = [356, 198, 300], ridgeR: Point = [443, 198, 300];
    const a: Point = [312,155,228], b: Point = [480,155,228];
    const c: Point = [480,155,377], d: Point = [312,155,377];
    finish(ridgeL, ridgeR, c, d, [357,204],[443,204],[479,267],[317,267]);
    finish(a, b, ridgeR, ridgeL, [315,147],[475,147],[441,181],[353,181], 0xffebcc);
    tri(d, a, ridgeL, 0xffe1bb, [278,267],[276,173],[356,196]);
    tri(b, c, ridgeR, 0xa3796a, [276,173],[278,267],[356,196]);
    finish([275,126,229],[344,159,229],[344,159,352],[275,126,352],
      [276,173],[315,165],[321,275],[280,282]);
    block(354, 198, 298, 91, 4, 5, 0xffac5b);
    block(311, 152, 375, 170, 4, 4, 0x733b25);
    for (const x of [355, 435]) {
      block(x, 166, 302, 16, 60, 17, 0xe9ba91);
      block(x-2, 222, 300, 20, 5, 21, 0xffdfad);
      block(x+2, 227, 304, 12, 1, 12, 0x653333);
      finish([x,222,320],[x+16,222,320],[x+16,180,320],[x,180,320],
        [361,181],[377,181],[377,201],[361,201]);
    }
    for (const x of [346, 395, 442]) {
      block(x - 12, 111, 368, 25, 4, 4, 0xe7ae79);
      for (const dx of [-11, 7]) block(x + dx, 115, 368, 5, 25, 3, 0x1f5040);
    }
    // Flowering vines spilling over the entrance arches.
    for (let i = 0; i < 110; i++) {
      const x = 312 + rand() * 156;
      const y = 86 + 11 * Math.sin(x * 0.085) + rand() * 15;
      const r = 1.6 + rand() * 3.4;
      const color = [0x952447,0xb62b53,0xf65a73,0xff9777,0x40532a][i % 5];
      tri([x-r,y,373], [x+r,y+3,374], [x,y+6,377+rand()*6], color);
    }
  }

  // The four transparent cutouts live on curved, intersecting surfaces, with
  // their own depths. There are no camera-facing quads or whole-tree sprites.
  function foliage(tile: number, tint: number, point: (u: number, v: number) => Point) {
    const segments = 5;
    function uv(u: number, v: number): UV {
      return [(tile % 2 + 0.012 + 0.976 * u) * 270, (Math.floor(tile / 2) + 0.012 + 0.976 * v) * 270];
    }
    for (let i = 0; i < segments; i++) for (let j = 0; j < segments; j++) {
      const u = i / segments, v = j / segments;
      const x = (i+1) / segments, y = (j+1) / segments;
      finish(point(u,v), point(x,v), point(x,y), point(u,y), uv(u,v), uv(x,v), uv(x,y), uv(u,y), tint);
    }
  }

  function umbrella() {
    // A forked trunk supports five boughs around a higher central crown.
    block(-0.068, 0, -0.068, 0.136, 1.72, 0.136, 0x512d1d);
    for (let i = 0; i < 6; i++) {
      const a = i * tau / 5;
      const cx = i ? 0.54 * Math.cos(a) : 0;
      const cz = i ? 0.44 * Math.sin(a) : 0;
      const cy = i ? 1.58 + 0.2 * rand() : 2.05;
      const width = i ? 0.53 + rand() * 0.12 : 0.78;
      tri([-0.06,0.32,0],[0.06,0.52,0],[cx,cy,cz],0x552c21);
      foliage(0, i ? 0xcbd1ca : 0xfff9e4, (u, v) => {
        const x = 2*u-1, z = 2*v-1;
        return [cx + x*width, cy + width*(0.52 - 0.49*(x*x + z*z)), cz + z*width*0.71];
      });
    }
  }

  function evergreen() {
    const column = kind === 'cypress';
    const height = column ? 9 : 2.45;
    block(-0.055, 0, -0.055, 0.11, height * 0.93, 0.11, 0x483129);
    // Drooping sprays arranged in whorls up a conical or columnar trunk.
    for (let row = 0; row < 4; row++) {
      const radius = column ? [0.87, 1, 0.87, 0.55][row] : 1 - 0.21 * row;
      for (let i = 0; i < 4; i++) {
        const a = tau * (i + 0.37*row) / 4;
        const sin = Math.sin(a), cos = Math.cos(a);
        const branch = radius * (0.98 + rand() * 0.22);
        const h = height * (0.42 + 0.185*row);
        const tint = column ? 0x879048 : [0x69868e,0x92a4a8,0xe5ebd6,0xfff8ae][row];
        foliage(1, tint, (u,v) => {
          const x = (u-0.5) * branch * 1.32;
          const z = (1-v) * branch;
          const drop = (column ? 2.93 : 0.64) * (1-v) ** 1.6 + 0.4*x*x;
          return [x*cos+z*sin, h-drop, z*cos-x*sin];
        });
      }
    }
  }

  function clump() {
    // Two fans of blades spring from the same root at different angles.
    for (const side of [-1, 1]) {
      const tile = kind === 'flowers' ? 3 : kind === 'grass' ? 2 : 1;
      const tint = side < 0 ? 0xbec095 : 0xfff5db;
      foliage(tile, tint, (u,v) => {
        const rise = 1-v;
        const x = (u-0.5) * 39 + side*rise*8;
        return [x, rise*(side < 0 ? 16 : 24), -rise*rise*12 + side*x*0.28 + side*5];
      });
    }
  }

  if (kind === 'villa') villa();
  else if (kind === 'pine') umbrella();
  else if (kind === 'cypress' || kind === 'fir') evergreen();
  else clump();
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  g.setAttribute('pigment', new Float32BufferAttribute(pigment, 3));
  g.setAttribute('uv', new Float32BufferAttribute(coords, 2));
  g.computeVertexNormals();
  return g;
}
