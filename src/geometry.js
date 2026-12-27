// manifold による立体生成(プレビューとSTL)
import { derive } from './layout.js';
import { sphereHole, holeShape, baseSpec, lugSpec, tabSpec, STAND, NUM, RIB } from './spec.js';

const DEG = 180 / Math.PI;

function makeKit(M) {
  const trash = [];
  const keep = (m) => (trash.push(m), m);
  return {
    keep,
    free(except) { for (const m of trash) if (m !== except) m.delete(); },
    // 中心軸が u 方向、原点からの距離 from〜to の円柱
    axial(u, r, from, to, seg) {
      const c = keep(M.Manifold.cylinder(to - from, r, r, seg));
      const t = keep(c.translate([0, 0, from]));
      const phi = Math.acos(Math.max(-1, Math.min(1, -u[2])));
      const ry = keep(t.rotate([0, 180 - phi * DEG, 0]));
      return keep(ry.rotate([0, 0, Math.atan2(u[1], u[0]) * DEG]));
    },
    cyl(r, z0, z1, seg, x = 0, y = 0) {
      const c = keep(M.Manifold.cylinder(z1 - z0, r, r, seg));
      return keep(c.translate([x, y, z0]));
    },
    box(sx, sy, sz, center) {
      const c = keep(M.Manifold.cube([sx, sy, sz], true));
      return keep(c.translate(center));
    },
  };
}

// Z軸に沿った穴の削り型。突起のところは削らずに残す
function holeTool(M, kit, { profile, rib }, seg) {
  let tool = kit.keep(M.Manifold.revolve([profile], seg));
  if (rib) {
    for (let i = 0; i < RIB.count; i++) {
      const t = (2 * Math.PI * i) / RIB.count, c = Math.cos(t), s = Math.sin(t), w = RIB.width / 2;
      const prism = kit.keep(M.Manifold.extrude([rib], RIB.width));
      // 断面の(x, y)を(半径, 軸)へ、押し出し方向を周方向へ
      const bar = kit.keep(prism.transform([c, s, 0, 0, 0, 0, 1, 0, s, -c, 0, 0, -s * w, c * w, 0, 1]));
      tool = kit.keep(tool.subtract(bar));
    }
  }
  return tool;
}

// 7セグメントの数字。[中心x, 中心y, 幅, 高さ] の並びを返す
const SEG = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abfgcd'];
export function textStrokes(text) {
  const { h, w, pitch, stroke: s } = NUM;
  const bars = {
    a: [0, h / 2, w, s], g: [0, 0, w, s], d: [0, -h / 2, w, s],
    f: [-w / 2, h / 4, s, h / 2], b: [w / 2, h / 4, s, h / 2],
    e: [-w / 2, -h / 4, s, h / 2], c: [w / 2, -h / 4, s, h / 2],
  };
  const chars = [...text];
  const out = [];
  chars.forEach((ch, i) => {
    const x = (i - (chars.length - 1) / 2) * pitch;
    if (ch === '.') out.push([x, -h / 2, s * 1.4, s * 1.4]);
    else for (const k of SEG[+ch]) { const [bx, by, bw, bh] = bars[k]; out.push([x + bx, by, bw, bh]); }
  });
  return out;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

// 各穴の番号を外面のどこに彫るかを決める。置けない番号は null
export function labelSpots(p, g, dirs) {
  const outerR = (p.hole === 'step' ? p.wire / 2 : g.a);
  const holeAng = Math.asin(outerR / g.Ro);
  const zMaxOk = g.zRim - 0.8;
  const taken = [];
  const stand = p.base ? baseSpec(p, g) : null;
  const lug = p.posts ? lugSpec(p, g) : null;
  const tab = p.standTabs ? tabSpec(p, g) : null;
  // 台座の柱や耳に隠れる位置には彫らない
  const covered = (c, rad) => {
    const m = rad * g.Ro, x = c[0] * g.Ro, y = c[1] * g.Ro, z = c[2] * g.Ro, rh = Math.hypot(x, y);
    if (stand && z < 0 && rh > stand.rb - stand.tube - m && rh < stand.rb + m) return true;
    return [lug, tab].some((part) => part && z > part.zb - m && part.azimuths.some((az) => {
      const t = az / DEG;
      return x * Math.cos(t) + y * Math.sin(t) > 0 && Math.abs(-x * Math.sin(t) + y * Math.cos(t)) < part.width / 2 + m;
    }));
  };
  return dirs.map((u, i) => {
    const half = [((String(i + 1).length - 1) * NUM.pitch + NUM.w) / 2 + 0.3, NUM.h / 2 + 0.3];
    const rad = Math.hypot(half[0], half[1]) / g.Ro;
    // 文字の「上」はふち側
    let up = [-u[2] * u[0], -u[2] * u[1], 1 - u[2] * u[2]].map((v, k) => (k < 2 ? u[2] * -u[k] : v));
    if (Math.hypot(...up) < 1e-6) up = [0, 1, 0];
    up = unit(up);
    const right = unit(cross(up, u));
    const off = holeAng + half[1] / g.Ro + 0.3 / g.Ro;
    for (const turn of [180, 0, 90, 270, 135, 225, 45, 315]) {
      const t = turn / DEG;
      const side = up.map((v, k) => v * Math.cos(t) + right[k] * Math.sin(t));
      const extra = Math.abs(Math.sin(t)) * (half[0] - half[1]) / g.Ro;
      const c = unit(u.map((v, k) => v * Math.cos(off + extra) + side[k] * Math.sin(off + extra)));
      // 文字の中心cでの接平面に長方形を置き、全穴の円との距離で判定
      const k0 = up[0] * c[0] + up[1] * c[1] + up[2] * c[2];
      const y0 = unit(up.map((v, k) => v - k0 * c[k]));
      const x0 = cross(y0, c);
      const clear = dirs.every((v) => {
        const d = v[0] * c[0] + v[1] * c[1] + v[2] * c[2];
        if (d < 0.8) return true;
        const x = (v[0] * x0[0] + v[1] * x0[1] + v[2] * x0[2]) / d * g.Ro;
        const y = (v[0] * y0[0] + v[1] * y0[1] + v[2] * y0[2]) / d * g.Ro;
        return Math.hypot(Math.max(0, Math.abs(x) - half[0]), Math.max(0, Math.abs(y) - half[1])) >= outerR;
      });
      const inRim = c[2] * g.Ro + rad * g.Ro <= zMaxOk;
      const free = taken.every((o) => Math.acos(Math.min(1, o.c[0] * c[0] + o.c[1] * c[1] + o.c[2] * c[2])) >= o.rad + rad * 0.85);
      if (clear && inRim && free && !covered(c, rad)) {
        const spot = { c, up, right, rad, text: String(i + 1) };
        taken.push(spot);
        return spot;
      }
    }
    return null;
  });
}

function engraving(M, kit, g, spots) {
  const parts = [];
  for (const s of spots) {
    if (!s) continue;
    const n = s.c;
    // 接平面上の正規直交基底
    const dotUp = s.up[0] * n[0] + s.up[1] * n[1] + s.up[2] * n[2];
    const y = unit(s.up.map((v, k) => v - dotUp * n[k]));
    const x = cross(y, n);
    const o = n.map((v) => v * g.Ro);
    const mat = [...x, 0, ...y, 0, ...n, 0, ...o, 1];
    for (const [cx, cy, w, h] of textStrokes(s.text)) {
      const b = kit.box(w, h, NUM.depth * 2, [cx, cy, 0]);
      parts.push(kit.keep(b.transform(mat)));
    }
  }
  return parts;
}

// 結束バンドを通す輪を置ける位置(穴・番号・台座・耳を避ける)
export const TIE = { w: 9, d: 4, h: 3.2, tunnelW: 5, tunnelH: 1.8, count: 8 };
export function tieSpots(p, g, dirs, labels = []) {
  const outerR = p.hole === 'step' ? p.wire / 2 : g.a;
  const rad = Math.hypot(TIE.w / 2, TIE.d / 2);
  const stand = p.base ? baseSpec(p, g) : null, lug = p.posts ? lugSpec(p, g) : null;
  const tab = p.standTabs ? tabSpec(p, g) : null;
  const phiTop = Math.acos(Math.min(1, -(g.zRim - rad - 1) / g.Ro));
  const out = [];
  for (let phi = phiTop; phi > 0.2 && out.length < TIE.count; phi -= 2 / g.Ro) {
    for (let k = 0; k < TIE.count && out.length < TIE.count; k++) {
      for (const shift of [0, 7, -7, 14, -14, 21, -21]) {
        const psi = (22.5 + k * 45 + shift) / DEG;
        if (out.some((o) => o.slot === k)) break;
        const c = [Math.sin(phi) * Math.cos(psi), Math.sin(phi) * Math.sin(psi), -Math.cos(phi)];
        const dist = (v) => Math.acos(Math.max(-1, Math.min(1, v[0] * c[0] + v[1] * c[1] + v[2] * c[2]))) * g.Ro;
        const rh = Math.sin(phi) * g.Ro;
        if (dirs.some((u) => dist(u) < rad + outerR + 0.6)) continue;
        if (labels.some((s) => s && dist(s.c) < rad + s.rad * g.Ro)) continue;
        if (stand && rh > stand.rb - stand.tube - rad && rh < stand.rb + stand.flange) continue;
        if (lug && lug.azimuths.some((az) => Math.abs(((psi * DEG - az + 540) % 360) - 180) < 12) && -Math.cos(phi) * g.Ro > lug.zb - rad) continue;
        if (tab && tab.azimuths.some((az) => Math.abs(((psi * DEG - az + 540) % 360) - 180) < 14) && -Math.cos(phi) * g.Ro > tab.zb - rad) continue;
        if (out.some((o) => dist(o.c) < 2 * rad + 1)) continue;
        out.push({ c, slot: k });
      }
    }
  }
  return out;
}

function tieLoops(M, kit, g, spots) {
  return spots.map(({ c }) => {
    const up = unit(Math.abs(c[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1].map((v, k) => v - c[2] * c[k]));
    const x = cross(up, c);
    const o = c.map((v) => v * g.Ro);
    const block = kit.box(TIE.w, TIE.d, TIE.h + 1, [0, 0, (TIE.h - 1) / 2]);
    const tunnel = kit.box(TIE.tunnelW, TIE.d + 2, TIE.tunnelH, [0, 0, TIE.tunnelH / 2 + 0.2]);
    return kit.keep(kit.keep(block.subtract(tunnel)).transform([...x, 0, ...up, 0, ...c, 0, ...o, 1]));
  });
}

export function buildArray(M, p, dirs, { seg = 24, sphereSeg = 96, numbers = false } = {}) {
  const g = derive(p);
  const kit = makeKit(M);
  const outer = kit.keep(M.Manifold.sphere(g.Ro, sphereSeg));
  const inner = kit.keep(M.Manifold.sphere(g.Ri, sphereSeg));
  const hollow = kit.keep(outer.subtract(inner));
  let body = kit.keep(hollow.trimByPlane([0, 0, -1], -g.zRim));

  if (p.base) {
    const b = baseSpec(p, g);
    const tube = kit.keep(kit.cyl(b.rb, b.z0, b.top, sphereSeg).subtract(kit.cyl(b.rb - b.tube, b.z0 - 1, b.top + 1, sphereSeg)));
    const flange = kit.keep(kit.cyl(b.rb + b.flange, b.z0, b.z0 + b.flangeH, sphereSeg).subtract(kit.cyl(b.rb - b.tube, b.z0 - 1, b.z0 + b.flangeH + 1, sphereSeg)));
    const cutter = kit.keep(M.Manifold.sphere(g.Ro - 1, sphereSeg));
    const stand = kit.keep(kit.keep(tube.add(flange)).subtract(cutter));
    body = kit.keep(body.add(stand));
  }
  if (p.posts) {
    const l = lugSpec(p, g);
    for (const az of l.azimuths) {
      const bar = kit.box(l.r1 - l.r0, l.width, l.h, [(l.r0 + l.r1) / 2, 0, l.zb + l.h / 2]);
      const bored = kit.keep(bar.subtract(kit.cyl(l.hole / 2, l.zb - 1, g.zRim + 1, 32, l.rHole, 0)));
      const lug = kit.keep(kit.keep(bored.rotate([0, 0, az])).subtract(inner));
      body = kit.keep(body.add(lug));
    }
  }
  if (p.standTabs) {
    const t = tabSpec(p, g);
    for (const az of t.azimuths) {
      const bar = kit.box(STAND.pegR - t.r0, t.width, t.h, [(t.r0 + STAND.pegR) / 2, 0, t.zb + t.h / 2]);
      const end = kit.keep(bar.add(kit.cyl(t.width / 2, t.zb, g.zRim, 64, STAND.pegR, 0)));
      const bored = kit.keep(end.subtract(kit.cyl(STAND.hole / 2, t.zb - 1, g.zRim + 1, 64, STAND.pegR, 0)));
      body = kit.keep(body.add(kit.keep(kit.keep(bored.rotate([0, 0, az])).subtract(inner))));
    }
  }
  const labels = p.numbers && dirs.length ? labelSpots(p, g, dirs) : [];
  const ties = p.ties ? tieSpots(p, g, dirs, labels) : [];
  if (ties.length) {
    const inside = kit.keep(M.Manifold.sphere(g.Ro - 1.2, sphereSeg));
    for (const loop of tieLoops(M, kit, g, ties)) body = kit.keep(body.add(kit.keep(loop.subtract(inside))));
  }
  if (dirs.length) {
    const tool = holeTool(M, kit, sphereHole(p, g), seg);
    const tools = dirs.map((u) => {
      const phi = Math.acos(Math.max(-1, Math.min(1, -u[2])));
      // 回す順番は step.js と同じ(突起の向きをSTLとSTEPでそろえる)
      const psi = Math.atan2(u[1], u[0]) * DEG;
      const rz = kit.keep(tool.rotate([0, 0, -psi]));
      const ry = kit.keep(rz.rotate([0, 180 - phi * DEG, 0]));
      return kit.keep(ry.rotate([0, 0, psi]));
    });
    body = kit.keep(body.subtract(kit.keep(M.Manifold.union(tools))));
  }
  const spots = numbers ? labels : [];
  if (spots.length) {
    const parts = engraving(M, kit, g, spots);
    if (parts.length) body = kit.keep(body.subtract(kit.keep(M.Manifold.union(parts))));
  }
  kit.free(body);
  return { solid: body, spots, ties: ties.length };
}

// はめ合い試験片: 突起ありは締め代を0.05 mm刻み、突起なしは直径差を0.1 mm刻みで5種類
export function couponSteps(p) {
  if (p.ribs) return [0, 0.05, 0.1, 0.15, 0.2];
  const start = Math.max(0, Math.round((p.clearance - 0.2) * 10) / 10);
  return [0, 1, 2, 3, 4].map((i) => Math.round((start + i * 0.1) * 10) / 10);
}
export function buildCoupon(M, p, seg = 96) {
  const kit = makeKit(M);
  const pitch = p.d + 6, W = pitch * 5 + 4, D = p.d + 14;
  let body = kit.box(W, D, p.thick, [0, 0, p.thick / 2]);
  couponSteps(p).forEach((c, i) => {
    const x = (i - 2) * pitch, y = 2.5;
    const q = p.ribs ? { ...p, fit: c } : { ...p, clearance: c };
    const shape = holeShape(q, (q.d + q.clearance) / 2, 0, p.pocket, p.thick + 2);
    const tool = holeTool(M, kit, shape, seg);
    const flipped = kit.keep(tool.rotate([180, 0, 0]));
    body = kit.keep(body.subtract(kit.keep(flipped.translate([x, y, p.thick]))));
    for (const [cx, cy, w, h] of textStrokes(c.toFixed(p.ribs ? 2 : 1))) {
      body = kit.keep(body.subtract(kit.box(w, h, NUM.depth * 2, [x + cx, -D / 2 + 3 + cy, p.thick])));
    }
  });
  kit.free(body);
  return body;
}

// 対向用の支柱4本(印刷用に並べる)
export function buildPosts(M, p, seg = 64) {
  const kit = makeKit(M);
  const tubes = [0, 1, 2, 3].map((i) => {
    const x = (i - 1.5) * 16;
    return kit.keep(kit.cyl(6, 0, p.gap, seg, x, 0).subtract(kit.cyl(2.25, -1, p.gap + 1, seg, x, 0)));
  });
  const all = kit.keep(M.Manifold.union(tubes));
  kit.free(all);
  return all;
}

// 使い回す土台: 底が平らなU字を十字に組み、4本の腕の上に円柱を立てる
export function buildStand(M, seg = 96) {
  const kit = makeKit(M), S = STAND, end = S.pegR + S.arm / 2;
  const parts = [kit.box(2 * end, S.arm, S.base, [0, 0, S.base / 2]), kit.box(S.arm, 2 * end, S.base, [0, 0, S.base / 2])];
  for (const az of [0, 90, 180, 270]) {
    const turn = (m) => kit.keep(m.rotate([0, 0, az]));
    parts.push(turn(kit.box(S.arm, S.arm, S.height, [S.pegR, 0, S.height / 2])));
    // 根元の三角の当て板
    const x = S.pegR - S.arm / 2;
    const tri = kit.keep(M.Manifold.extrude([[[x - S.gusset, S.base - 0.1], [x + 0.1, S.base - 0.1], [x + 0.1, S.base + S.gusset]]], S.arm));
    parts.push(turn(kit.keep(tri.transform([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, S.arm / 2, 0, 1]))));
    const r = S.pegD / 2;
    const peg = kit.keep(M.Manifold.revolve([[[0, 0], [r, 0], [r, S.pegH - 1.5], [r - 1.2, S.pegH], [0, S.pegH]]], seg));
    parts.push(turn(kit.keep(peg.translate([S.pegR, 0, S.height]))));
  }
  const all = kit.keep(M.Manifold.union(parts));
  kit.free(all);
  return all;
}

export function toSTL(solid) {
  const { vertProperties: v, triVerts: t, numProp: n } = solid.getMesh();
  const tris = t.length / 3;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  const head = 'Acoustic Array Designer binary STL, unit = mm';
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, tris, true);
  let o = 84;
  for (let i = 0; i < tris; i++) {
    const P = [0, 1, 2].map((k) => { const q = t[i * 3 + k] * n; return [v[q], v[q + 1], v[q + 2]]; });
    const e1 = P[1].map((c, k) => c - P[0][k]), e2 = P[2].map((c, k) => c - P[0][k]);
    const nr = cross(e1, e2), l = Math.hypot(...nr) || 1;
    for (const c of nr) { dv.setFloat32(o, c / l, true); o += 4; }
    for (const q of P) for (const c of q) { dv.setFloat32(o, c, true); o += 4; }
    o += 2;
  }
  return buf;
}
