// OpenCascade(replicad)によるSTEP生成。番号の刻印は含めない
import * as r from 'replicad';
import { derive } from './layout.js';
import { sphereHole, baseSpec, lugSpec, tabSpec, STAND, NUM, RIB } from './spec.js';
import { labelSpots, textStrokes, tieSpots, TIE } from './geometry.js';
import { planSplit, pinSpots, PIN } from './split.js';

const DEG = 180 / Math.PI;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const along = (a, v, k) => a.map((x, i) => x + v[i] * k);

// (半径, 軸方向) の輪郭を XZ 平面に描く
function outline(points) {
  let pen = r.draw(points[0]);
  for (const pt of points.slice(1)) pen = pen.lineTo(pt);
  return pen.close().sketchOnPlane('XZ');
}

// Z軸に沿った穴の削り型(manifold側の holeTool と同じ形)
function holeTool({ profile, rib }, seam = 0) {
  // seam は回転体の継ぎ目の向きだけを変える(形は変わらない)
  let tool = outline(profile).revolve([0, 0, 1]).rotate(seam, [0, 0, 0], [0, 0, 1]);
  if (rib) {
    for (let i = 0; i < RIB.count; i++) {
      const bar = outline(rib).extrude(RIB.width).translate([0, RIB.width / 2, 0]).rotate((360 * i) / RIB.count, [0, 0, 0], [0, 0, 1]);
      tool = tool.cut(bar);
    }
  }
  return tool;
}

// 接平面の上に長方形を置いて、面の外向き n に伸ばす
const plate = (drawing, origin, x, n, from, length) =>
  drawing.sketchOnPlane(new r.Plane(along(origin, n, from), x, n)).extrude(length);

export function buildStepShape(p, dirs) {
  const g = derive(p);
  const big = g.Ro * 3;
  const below = (z) => r.makeCylinder(big, big, [0, 0, z - big], [0, 0, 1]);
  const cyl = (rad, z0, z1, x = 0, y = 0) => r.makeCylinder(rad, z1 - z0, [x, y, z0], [0, 0, 1]);
  let body = r.makeSphere(g.Ro).cut(r.makeSphere(g.Ri)).intersect(below(g.zRim));
  if (p.base) {
    const b = baseSpec(p, g);
    const stand = cyl(b.rb, b.z0, b.top)
      .fuse(cyl(b.rb + b.flange, b.z0, b.z0 + b.flangeH))
      .cut(cyl(b.rb - b.tube, b.z0 - 1, b.top + 1))
      .cut(r.makeSphere(g.Ro - 1));
    body = body.fuse(stand);
  }
  if (p.posts) {
    const l = lugSpec(p, g);
    for (const az of l.azimuths) {
      const lug = r.makeBox([l.r0, -l.width / 2, l.zb], [l.r1, l.width / 2, g.zRim])
        .cut(cyl(l.hole / 2, l.zb - 1, g.zRim + 1, l.rHole, 0))
        .rotate(az, [0, 0, 0], [0, 0, 1])
        .cut(r.makeSphere(g.Ri));
      body = body.fuse(lug);
    }
  }
  if (p.standTabs) {
    const t = tabSpec(p, g);
    for (const az of t.azimuths) {
      const tab = r.makeBox([t.r0, -t.width / 2, t.zb], [STAND.pegR, t.width / 2, g.zRim])
        .fuse(cyl(t.width / 2, t.zb, g.zRim, STAND.pegR, 0))
        .cut(cyl(STAND.hole / 2, t.zb - 1, g.zRim + 1, STAND.pegR, 0))
        .rotate(az, [0, 0, 0], [0, 0, 1])
        .cut(r.makeSphere(g.Ri));
      body = body.fuse(tab);
    }
  }
  const labels = p.numbers && dirs.length ? labelSpots(p, g, dirs) : [];
  const ties = p.ties ? tieSpots(p, g, dirs, labels) : [];
  if (ties.length) {
    const inside = r.makeSphere(g.Ro - 1.2);
    for (const { c } of ties) {
      const up = unit(Math.abs(c[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1].map((v, k) => v - c[2] * c[k]));
      const x = cross(up, c), o = c.map((v) => v * g.Ro);
      const block = plate(r.drawRectangle(TIE.w, TIE.d), o, x, c, -1, TIE.h + 1);
      const tunnel = plate(r.drawRectangle(TIE.tunnelW, TIE.d + 2), o, x, c, 0.2, TIE.tunnelH);
      body = body.fuse(block.cut(tunnel).cut(inside.clone()));
    }
  }
  if (dirs.length) {
    const before = r.measureVolume(body), reach = (g.a + 2) ** 2 * Math.PI * (p.thick + 2) * dirs.length;
    const placed = (proto) => dirs.map((u) => {
      const phi = Math.acos(Math.max(-1, Math.min(1, -u[2])));
      // 先に方位の分だけ逆に回すと、継ぎ目の向きがそろって計算が失敗しにくい
      const psi = Math.atan2(u[1], u[0]) * DEG;
      return proto.clone().rotate(-psi, [0, 0, 0], [0, 0, 1]).rotate(180 - phi * DEG, [0, 0, 0], [0, 1, 0]).rotate(psi, [0, 0, 0], [0, 0, 1]);
    });
    let done;
    // 失敗したときは、削り型の継ぎ目の向きを変えてやり直す
    for (const seam of [0, 180, 90, -90, 37]) {
      const proto = holeTool(sphereHole(p, g), seam);
      const tools = placed(proto);
      try {
        const cut = body.clone().cut(r.compoundShapes(tools));
        const after = r.measureVolume(cut);
        if (after > 0 && after < before && after > before - reach) { done = cut; break; }
      } catch (e) { console.warn(e); }
    }
    // まとめて削れない組み合わせは、時間はかかるが1個ずつ削る
    if (!done) {
      let cut = body.clone(), left = before;
      const one = reach / dirs.length;
      const sets = [0, 180, 90, -90, 37].map((seam) => placed(holeTool(sphereHole(p, g), seam)));
      for (let i = 0; cut && i < dirs.length; i++) {
        let next;
        for (const tools of sets) {
          try {
            const trial = cut.clone().cut(tools[i].clone());
            const now = r.measureVolume(trial);
            if (now > 0 && now < left && now > left - one * 1.5) { next = trial; left = now; break; }
          } catch (e) { console.warn(e); }
        }
        if (!next) console.warn(`hole ${i + 1} failed`);
        cut = next;
      }
      done = cut;
    }
    if (!done) throw new Error('穴の計算に失敗しました。壁の最小厚さや面取りの大きさを少し変えてください。');
    body = done;
  }
  if (p.stepNumbers) {
    const marks = [];
    for (const s of labels) {
      if (!s) continue;
      const n = s.c;
      const d = s.up[0] * n[0] + s.up[1] * n[1] + s.up[2] * n[2];
      const y = unit(s.up.map((v, k) => v - d * n[k]));
      const x = cross(y, n), o = n.map((v) => v * g.Ro);
      // 重なる線は平面上で1つにまとめてから立体にする
      const text = textStrokes(s.text)
        .map(([cx, cy, w, h]) => r.drawRectangle(w, h).translate(cx, cy))
        .reduce((a, b) => a.fuse(b));
      marks.push(plate(text, o, x, n, -NUM.depth, NUM.depth * 2));
    }
    if (marks.length) body = body.cut(r.compoundShapes(marks));
  }
  return body;
}

// STEPに入れる部品の一覧(分割するときは部品ごと + ピン)
export function buildStepParts(p, dirs) {
  const g = derive(p);
  let body = buildStepShape(p, dirs);
  if (p.split === 1) return [{ shape: body, name: 'AcousticArray' }];
  const plan = planSplit(p, dirs, g), { pins } = pinSpots(p, dirs, plan, g);
  for (const { c, n } of pins) body = body.cut(r.makeCylinder(PIN.hole / 2, PIN.depth * 2, along(c, n, -PIN.depth), n));
  const big = g.Ro * 4;
  let parts = [body];
  for (const { n, off } of plan.planes) {
    parts = parts.flatMap((shape) => [1, -1].map((sign) => {
      const half = plate(r.drawRectangle(big * 2, big * 2), n.map((v) => v * off), [n[1], -n[0], 0], n.map((v) => v * sign), 0, big);
      return shape.clone().intersect(half);
    }));
  }
  const out = parts.map((shape, i) => ({ shape, name: `part${i + 1}` }));
  pins.forEach((_, i) => out.push({ shape: r.makeCylinder(PIN.d / 2, PIN.length, [g.Ro + 20, i * (PIN.d + 3), PIN.d / 2], [1, 0, 0]), name: `pin${i + 1}` }));
  return out;
}

export const stepBlob = (shapes) => r.exportSTEP(Array.isArray(shapes) ? shapes : [{ shape: shapes, name: 'AcousticArray' }], { unit: 'MM', modelUnit: 'MM' });


