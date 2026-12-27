// 分割の面の決定、組み合わせピンの位置、部品への分割
import { derive } from './layout.js';

export const PIN = { d: 3, hole: 3.2, depth: 5, length: 9.4, minWall: 1 };
const DEG = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// 平面 n·x = off が穴を切るか
function crosses(g, u, n, off) {
  const k = dot(u, n);
  const lo = g.Ri * k - off, hi = g.Ro * k - off;
  const dist = lo * hi <= 0 ? 0 : Math.min(Math.abs(lo), Math.abs(hi));
  return dist < g.a;
}

export function planSplit(p, dirs, g = derive(p)) {
  if (p.split === 1) return { planes: [], crossed: [] };
  const limit = Math.min(15, g.Ri * 0.2);
  const offsets = [0];
  for (let d = 0.5; d <= limit; d += 0.5) offsets.push(d, -d);
  const best = (deg) => {
    const n = [-Math.sin(deg * DEG), Math.cos(deg * DEG), 0];
    let pick;
    for (const off of offsets) {
      let score = 0;
      for (const u of dirs) if (crosses(g, u, n, off)) score++;
      score += Math.abs(off) * 0.01;
      // 耳を切る向きは避ける
      if (p.posts && [45, 135].some((az) => Math.abs(((deg - az + 270) % 180) - 90) < 12)) score += 1000;
      if (p.standTabs && [22.5, 112.5].some((az) => Math.abs(((deg - az + 270) % 180) - 90) < 12)) score += 1000;
      if (!pick || score < pick.score) pick = { n, off, score, deg };
    }
    return pick;
  };
  let planes, total = Infinity;
  for (let deg = 0; deg < (p.split === 2 ? 180 : 90); deg++) {
    const set = p.split === 2 ? [best(deg)] : [best(deg), best(deg + 90)];
    const s = set.reduce((t, q) => t + q.score, 0);
    if (s < total) { total = s; planes = set; }
  }
  const crossed = dirs.map((u, i) => (planes.some((q) => crosses(g, u, q.n, q.off)) ? i : -1)).filter((i) => i >= 0);
  return { planes, crossed };
}

export function pinSpots(p, dirs, plan, g = derive(p)) {
  if (!p.pins || !plan.planes.length) return { pins: [], seams: 0, empty: 0, thin: false };
  if (p.thick < PIN.hole + 2 * PIN.minWall) return { pins: [], seams: 0, empty: 0, thin: true };
  const Rm = (g.Ri + g.Ro) / 2;
  const pins = [];
  let seams = 0, empty = 0;
  plan.planes.forEach((q, qi) => {
    const m = [q.n[1], -q.n[0], 0]; // 面内の水平方向
    const rho = Math.sqrt(Rm * Rm - q.off * q.off);
    const top = (g.zRim - PIN.hole) / -rho;
    if (top >= 1) return;
    const bMax = Math.acos(Math.max(0, top)) ;
    const at = (b) => [0, 1, 2].map((k) => q.off * q.n[k] + rho * (Math.sin(b) * m[k] - (k === 2 ? Math.cos(b) : 0)));
    const other = plan.planes[1 - qi];
    const clear = (c) => {
      if (other && Math.abs(dot(c, other.n) - other.off) < PIN.depth + 2) return false;
      for (let s = -PIN.depth; s <= PIN.depth; s += 1) {
        const x = c.map((v, k) => v + s * q.n[k]);
        for (const u of dirs) {
          const t = Math.max(g.Ri, Math.min(g.Ro, dot(x, u)));
          if (Math.hypot(x[0] - t * u[0], x[1] - t * u[1], x[2] - t * u[2]) < g.a + PIN.hole / 2 + 0.8) return false;
        }
      }
      return true;
    };
    // もう一方の切断面で区切られた区間ごとに、最大2本
    const step = 1 / rho;
    const runs = [[]];
    let side;
    for (let b = -bMax; b <= bMax; b += step) {
      const sd = other ? Math.sign(dot(at(b), other.n) - other.off) : 1;
      if (side !== undefined && sd !== side) runs.push([]);
      side = sd;
      runs.at(-1).push(b);
    }
    for (const run of runs) {
      if (run.length < 8) continue;
      seams++;
      const good = run.filter((b) => clear(at(b)));
      const chosen = [];
      for (const f of [0.28, 0.72]) {
        const want = run[0] + f * (run.at(-1) - run[0]);
        const b = good.filter((x) => chosen.every((y) => Math.abs(x - y) * rho > 12))
          .sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0];
        if (b !== undefined) chosen.push(b);
      }
      if (!chosen.length) empty++;
      for (const b of chosen) pins.push({ c: at(b), n: q.n });
    }
  });
  return { pins, seams, empty, thin: false };
}

// ピン穴を開けて部品に分ける。戻り値の各 solid は呼び出し側で delete する
export function splitSolid(M, solid, plan, pins) {
  let body = solid.translate([0, 0, 0]);
  for (const { c, n } of pins) {
    const rod = M.Manifold.cylinder(PIN.depth * 2, PIN.hole / 2, PIN.hole / 2, 32, true);
    const lay = rod.rotate([0, 90, 0]);
    const turn = lay.rotate([0, 0, Math.atan2(n[1], n[0]) / DEG]);
    const put = turn.translate(c);
    const next = body.subtract(put);
    for (const x of [rod, lay, turn, put, body]) x.delete();
    body = next;
  }
  let parts = [{ solid: body, shift: [0, 0, 0] }];
  for (const { n, off } of plan.planes) {
    parts = parts.flatMap(({ solid: s, shift }) => {
      const out = [1, -1].map((sign) => ({
        solid: s.trimByPlane(n.map((v) => v * sign), off * sign),
        shift: shift.map((v, k) => v + n[k] * sign),
      }));
      s.delete();
      return out;
    });
  }
  // 切り口にできる体積ほぼ0の薄片は取り除く
  for (const part of parts) {
    const list = part.solid.decompose();
    if (list.length > 1) {
      const keep = list.filter((x) => x.volume() > 0.5);
      part.solid.delete();
      part.solid = M.Manifold.union(keep);
    }
    list.forEach((x) => x.delete());
  }
  return parts;
}

export function buildPins(M, count) {
  const rods = Array.from({ length: count }, (_, i) => {
    const c = M.Manifold.cylinder(PIN.length, PIN.d / 2, PIN.d / 2, 32, true);
    const lay = c.rotate([0, 90, 0]);
    const put = lay.translate([0, i * (PIN.d + 3), PIN.d / 2]);
    c.delete(); lay.delete();
    return put;
  });
  const all = M.Manifold.union(rods);
  rods.forEach((r) => r.delete());
  return all;
}
