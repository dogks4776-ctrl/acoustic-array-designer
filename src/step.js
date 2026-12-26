// OpenCascade(replicad)によるSTEP生成。番号の刻印は含めない
import * as r from 'replicad';
import { derive } from './layout.js';
import { holeSpans, baseSpec, lugSpec } from './spec.js';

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
  for (const group of holeSpans(p, g)) {
    const tools = dirs.flatMap((u) => group.map((s) =>
      r.makeCylinder(s.r, s.to - s.from, u.map((c) => c * s.from), u)));
    if (tools.length) body = body.cut(r.compoundShapes(tools));
  }
  return body;
}

export const stepBlob = (shape) => r.exportSTEP([{ shape, name: 'AcousticArray' }], { unit: 'MM', modelUnit: 'MM' });
