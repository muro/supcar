// A station with no radius is a point on a straight, usually the start line.
// At a turn the coordinates are the intersection of the two approach tangents.
export type Station = [x: number, y: number, radius?: number, halfWidth?: number];

export function roadAlignment(stations: Station[], halfWidth: number, step: number) {
  const corners = stations.map(([x, y, radius = 0, width = halfWidth], i) => {
    const [ax, ay] = stations[(i + stations.length - 1) % stations.length];
    const [bx, by] = stations[(i + 1) % stations.length];
    const heading = Math.atan2(y - ay, x - ax);
    const delta = Math.atan2(by - y, bx - x) - heading;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(turn) > 0.001 && !radius) throw new Error(`Missing turn radius at ${x}, ${y}`);
    const trim = radius * Math.tan(Math.abs(turn) / 2);
    const startX = x - trim * Math.cos(heading);
    const startY = y - trim * Math.sin(heading);
    const endX = x + trim * Math.cos(heading + turn);
    const endY = y + trim * Math.sin(heading + turn);
    return { startX, startY, endX, endY, heading, turn, radius, width };
  });

  // Construct a closed sequence of circular arcs and tangents at exact distances.
  let length = 0;
  const spans = corners.map((p, i) => {
    const next = corners[(i + 1) % corners.length];
    const dx = next.startX - p.endX, dy = next.startY - p.endY;
    const heading = p.heading + p.turn;
    if (dx * Math.cos(heading) + dy * Math.sin(heading) < -0.01) {
      throw new Error(`Bends overlap near ${stations[i]}`);
    }
    const arc = Math.abs(p.turn) * p.radius;
    const straight = Math.hypot(dx, dy);
    const start = length;
    length += arc + straight;
    return { p, next, dx, dy, arc, straight, start, end: length };
  });
  const count = Math.max(48, Math.round(length / step));
  const points = Array.from({ length: count }, (_, i) => {
    const dist = length * i / count;
    const { p, next, dx, dy, arc, straight, start } = spans.find(s => dist < s.end)!;
    const d = dist - start;
    if (d < arc) {
      const r = Math.sign(p.turn) * p.radius;
      const a = p.heading + d / r;
      return {
        x: p.startX + r * (Math.sin(a) - Math.sin(p.heading)),
        y: p.startY - r * (Math.cos(a) - Math.cos(p.heading)),
        width: p.width,
      };
    }
    const t = (d - arc) / straight;
    return {
      x: p.endX + t * dx, y: p.endY + t * dy,
      width: p.width + (next.width - p.width) * t * t * (3 - 2 * t),
    };
  });

  // Average over a short, fixed distance so steering builds up progressively
  // where a straight meets a curve. Collinear samples stay on the straight.
  const resampled = points.map((p, i) => {
    let x = 0, y = 0;
    for (let j = -3; j <= 3; j++) {
      const q = points[(i + j + count) % count];
      x += q.x;
      y += q.y;
    }
    return { x: x / 7, y: y / 7, width: p.width };
  });
  const totalLength = resampled.reduce((sum, p, i) => {
    const next = resampled[(i + 1) % count];
    return sum + Math.hypot(p.x - next.x, p.y - next.y);
  }, 0);
  return { resampled, totalLength, count, sampleStep: totalLength / count };
}
