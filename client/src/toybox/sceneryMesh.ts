import { BufferGeometry, Float32BufferAttribute } from 'three';
type Point = [number, number, number];
type UV = [number, number];
const plain: UV = [-1, -1];
type Paint = number | 'window';

// One shared mesh per type of scenery. Y is height, X and Z follow the map.
export function sceneryMesh() {
  const vertices: number[] = [], pigment: number[] = [], coords: number[] = [];
  function tri(a: Point, b: Point, c: Point, color: Paint, u = plain, v = plain, w = plain) {
    vertices.push(...a, ...b, ...c);
    coords.push(...u, ...v, ...w);
    const rgb = color === 'window' ? 0x213943 : color;
    for (let i = 0; i < 3; i++) {
      pigment.push((rgb >> 16) / 255, (rgb >> 8 & 255) / 255, (rgb & 255) / 255, color === 'window' ? 1 : 0);
    }
  }
  function quad(a: Point, b: Point, c: Point, d: Point, color: Paint) {
    tri(a, b, c, color);
    tri(c, d, a, color);
  }
  // UVs refer to the original painted masonry and terracotta in the 540-unit plan.
  function finish(a: Point, b: Point, c: Point, d: Point, u: UV, v: UV, w: UV, t: UV, tint = 0xffffff) {
    tri(a, b, c, tint, u, v, w);
    tri(c, d, a, tint, w, t, u);
  }
  function block(x: number, y: number, z: number, w: number, h: number, depth: number, color: Paint) {
    const foot: Point[] = [[x,y,z], [x+w,y,z], [x+w,y,z+depth], [x,y,z+depth]];
    const top = foot.map(([a,,b]): Point => [a,y+h,b]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(foot[i], foot[j], top[j], top[i], color);
    }
    quad(top[0], top[1], top[2], top[3], color);
  }

  function build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    g.setAttribute('pigment', new Float32BufferAttribute(pigment, 4));
    g.setAttribute('uv', new Float32BufferAttribute(coords, 2));
    g.computeVertexNormals();
    return g;
  }

  return { tri, quad, finish, block, build };
}
