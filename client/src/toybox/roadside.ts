import type { RoadsidePlot } from '../scenery.js';
import type { sceneryMesh } from './sceneryMesh.js';

type Point = [number, number, number];
type Parts = ReturnType<typeof sceneryMesh>;
const tau = Math.PI * 2;

// The mill has two corrugated roof bays. The lodges use the same painted
// terracotta as the larger villas. Both have raised eaves and inset windows.
function building({ block, tri, quad, finish }: Parts, lodge: boolean) {
  const w = lodge ? 53 : 61;
  const h = lodge ? 42 : 48;
  const d = lodge ? 33 : 41;
  block(-w, 0, -d, w*2, h, d*2, lodge ? 0x9a5735 : 0x79504a);
  block(-w-1, 0, -d-1, w*2+2, 6, d*2+2, 0x786767);
  for (const side of [-1, 1]) {
    for (let x = -w+5; x < w-12; x += 21) {
      const z = side * (d+1);
      block(x, 14, z-1, 14, 19, 2, 0x422938);
      for (const dx of [2, 8]) block(x+dx, 16, z + side*1.3 - 0.5, 4, 15, 1, 'window');
      block(x-1, 11, z-2, 16, 3, 4, 0xe4bb84);
    }
    for (const z of [-d+10, d-25]) {
      block(side*w-1, 15, z, 2, 17, 15, 'window');
      block(side*w-1.5, 15, z+6, 3, 17, 2, 0x4a2936);
    }
  }
  const half = lodge ? d+5 : d/2+2;
  const top = h + (lodge ? 29 : 15);
  const edge = w+6;
  for (const ridge of lodge ? [0] : [-d/2, d/2]) {
    for (const side of [-1, 1]) {
      const z = ridge + half*side;
      const a: Point = [-edge, top, ridge], b: Point = [edge, top, ridge];
      const c: Point = [edge, h, z], e: Point = [-edge, h, z];
      tri([side*w, h, ridge-half], [side*w, top, ridge], [side*w, h, ridge+half], 0x70412e);
      if (lodge) {
        finish(a, b, c, e, [357,206], [473,206], [473,268], [357,268], side < 0 ? 0xffedda : 0xd6a891);
      } else {
        quad(a, b, c, e, side < 0 ? 0xbf6650 : 0x784142);
        for (let x = -edge; x < edge; x += 7) {
          quad([x,top+1,ridge], [x+1,top+1,ridge], [x+1,h+1,z], [x,h+1,z], 0xde926e);
        }
      }
      block(-edge, h-3, z-1, edge*2, 3, 2, 0x472837);
    }
    block(-edge, top, ridge-1.5, edge*2, 2, 3, 0xf4a062);
  }
  for (const x of lodge ? [-26] : [-40, 23]) {
    const z = lodge ? -9 : -19;
    block(x, h, z, 12, 39, 13, 0xb58d70);
    block(x-2, h+36, z-2, 16, 4, 17, 0xe5c4a3);
    block(x+1, h+40, z+1, 10, 0.6, 11, 0x352838);
  }
}

function logs({ block, quad, tri }: Parts) {
  for (let row = 0; row < 3; row++) for (let i = 0; i < 5-row; i++) {
    const y = 6+10*row, z = 12*(i-2+row/2);
    const start = -53 + 5*Math.sin(3*i+row), end = start+106;
    const ring = (x: number, j: number): Point => [x, y+6*Math.cos(tau*j/10), z+6*Math.sin(tau*j/10)];
    for (let j = 0; j < 10; j++) {
      quad(ring(start,j), ring(start,j+1), ring(end,j+1), ring(end,j),
        [0xc58648,0x95502b,0x633321,0x502835,0x462327,0x563024,0x703924,0xa95a29,0xc5793d,0xe7ad68][j]);
      for (const x of [start, end]) tri([x,y,z], ring(x,j), ring(x,j+1), 0xedbe80);
    }
  }
  for (const x of [-32, 32]) block(x, 31, -20, 4, 2, 40, 0x393541);
}

function coils({ quad }: Parts) {
  for (const x of [-30, 30]) {
    const point = (i: number, r: number, y: number): Point => [x+r*Math.sin(i*tau/28), y, r*Math.cos(i*tau/28)];
    for (let i = 0; i < 28; i++) {
      for (const r of [9, 27]) {
        quad(point(i,r,0), point(i+1,r,0), point(i+1,r,32), point(i,r,32), r === 9 ? 0x271d2b : 0x796467);
      }
      for (let r = 9; r < 27; r += 3) {
        quad(point(i,r,32), point(i+1,r,32), point(i+1,r+3,32), point(i,r+3,32), r % 2 ? 0xc89473 : 0x945b4c);
      }
    }
  }
}

function rocks({ tri, quad }: Parts) {
  for (const [x, z, r] of [[-25, 2, 32], [25, -10, 26], [10, 19, 15], [-43, -24, 11], [41, 13, 9]]) {
    const corner = (i: number, level: number): Point => {
      const a = i*tau/7 + x;
      const width = r * (1 - 0.36*level) * (0.9 + 0.16*Math.cos(4*a));
      return [x+width*Math.cos(a)-level*3, level*r*(0.63+0.2*Math.sin(3*a)), z+width*Math.sin(a)];
    };
    for (let i = 0; i < 7; i++) {
      quad(corner(i,0), corner(i+1,0), corner(i+1,1), corner(i,1), i % 2 ? 0x846975 : 0xb38978);
      tri(corner(i,1), corner(i+1,1), [x-6, r*0.93, z-4], i % 3 ? 0xe7b891 : 0xfad2a5);
    }
  }
}

export function roadsideModel(parts: Parts, kind: Exclude<RoadsidePlot['kind'], 'orchard'>) {
  switch (kind) {
    case 'mill':
    case 'lodge': return building(parts, kind === 'lodge');
    case 'logs': return logs(parts);
    case 'coils': return coils(parts);
    case 'rocks': return rocks(parts);
  }
}
