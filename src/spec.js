// STL(manifold)とSTEP(OpenCascade)で共通に使う寸法の定義
export const NUM = { h: 3, w: 1.7, pitch: 2.3, stroke: 0.5, depth: 0.6 };

export function holeSpans(p, g) {
  const t0 = Math.sqrt(g.Ri * g.Ri - g.a * g.a) - 1;
  const end = g.Ro + (p.base || p.posts ? 60 : 2);
  if (p.hole === 'through') return [[{ r: g.a, from: t0, to: end }]];
  return [
    [{ r: g.a, from: t0, to: g.Ri + p.pocket }],
    [{ r: p.wire / 2, from: g.Ri + p.pocket - 0.05, to: end }],
  ];
}

export function baseSpec(p, g) {
  const rb = Math.min(0.55 * g.Ro, g.Ro - 4);
  const z0 = -(g.Ro + 15);
  return { rb, z0, tube: 4, flange: 12, flangeH: 4, top: Math.min(g.zRim, -0.5 * g.Ro) };
}

export function lugSpec(p, g) {
  const h = 5;
  const zb = g.zRim - h;
  const rTop = Math.sqrt(g.Ro ** 2 - g.zRim ** 2);
  const rIn = Math.sqrt(Math.max(0, g.Ro ** 2 - zb ** 2)) - 1.5;
  return { h, zb, width: 14, r0: rIn, r1: rTop + 13, rHole: rTop + 7, hole: 4.5, azimuths: [45, 135, 225, 315] };
}
