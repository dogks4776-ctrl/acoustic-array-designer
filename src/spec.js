// STL(manifold)とSTEP(OpenCascade)で共通に使う寸法の定義
export const NUM = { h: 3, w: 1.7, pitch: 2.3, stroke: 0.5, depth: 0.6 };

export const RIB = { count: 3, width: 1, lead: 0.8 };

// 削り型を球の内側へ突き出す長さ
function mouthExt(surface, a, c) {
  const R2 = surface * surface + a * a;
  let ext = 0.1;
  for (let i = 0; i < 3; i++) ext = surface - Math.sqrt(R2 - (a + c + (c ? ext : 0)) ** 2) + 0.05;
  return ext;
}

// 面取りの大きさ。となりの穴との壁が0.4 mmは残り、削り型どうしが重ならない範囲にする
export function chamferOf(p) {
  let c = Math.min(p.chamfer, (p.wall - 0.4) / 2, (p.hole === 'step' ? p.pocket : p.thick) - 1);
  const a = (p.d + p.clearance) / 2, Ri = p.Di / 2;
  const surface = Math.sqrt(Math.max(0, Ri * Ri - a * a));
  const half = Math.asin(Math.min(1, a / Ri)) + p.wall / (2 * Ri);
  // 小さいドームは穴の間が内側ほど狭くなるので、実際の距離で確かめる
  while (c >= 0.05) {
    const ext = mouthExt(surface, a, c);
    if (a + c + ext <= (surface - ext) * Math.tan(half) - 0.02) return c;
    c -= 0.05;
  }
  return 0;
}

// 穴を削り出す形。軸方向の距離 t と半径 r で表す(STL・STEP・試験片で共通)
// surface: 穴の口の位置、ledge: 段の位置、end: 削り終わり
export function holeShape(p, a, surface, ledge, end) {
  const c = chamferOf(p);
  // 球の内側へ少しだけ突き出して削る。長くするととなりの削り型と重なってSTEPの計算が壊れる
  const ext = surface > 0 ? mouthExt(surface, a, c) : 0.1;
  const mouth = c ? [[0, surface - ext], [a + c + ext, surface - ext], [a, surface + c]] : [[0, surface - ext], [a, surface - ext]];
  const profile = p.hole === 'through'
    ? [...mouth, [a, end], [0, end]]
    : [...mouth, [a, ledge], [p.wire / 2, ledge], [p.wire / 2, end], [0, end]];
  // 突起(圧入の筋): 内側の端の直径が「スピーカー直径 − 締め代」
  let rib = null;
  const inner = (p.d - p.fit) / 2;
  const from = surface + c + 0.5;
  const to = p.hole === 'through' ? surface + Math.min(p.pocket, p.thick) : ledge + (p.wire / 2 < inner - 0.1 ? 0.05 : 0);
  if (p.ribs && inner < a - 0.02 && to - from >= 1.5) {
    rib = [[a + 0.3, from], [a + 0.3, to], [inner, to], [inner, from + RIB.lead], [a, from]];
  }
  return { profile, rib };
}

// 球の中の穴の形
export function sphereHole(p, g) {
  const surface = Math.sqrt(g.Ri * g.Ri - g.a * g.a);
  return holeShape(p, g.a, surface, g.Ri + p.pocket, g.Ro + (p.base || p.posts ? 60 : 2));
}

// 発音面(スピーカー先端)の中心の、球の中心からの距離。段がない穴は決まらない
export const faceDistance = (p, g) => (p.hole === 'step' ? g.Ri + p.pocket - p.bodyH : null);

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

// 使い回す土台(床が z=0)。ドームの大きさに関係なく同じ形
export const STAND = { pegR: 97, pegD: 8, pegH: 10, arm: 14, base: 10, gusset: 20, maxRim: 88 };

// ドーム側の突起。土台の円柱に上からはめる
export const PEG_HOLES = [8.2, 8.4, 8.6, 8.8];
// 土台の底(z=0)を、ドームの座標のどこに置くか
export const standZ = (p, g) => tabSpec(p, g).zb - p.standH;

export function tabSpec(p, g) {
  const h = 6, zb = g.zRim - h;
  const r0 = Math.sqrt(Math.max(0, g.Ro ** 2 - zb ** 2)) - 1.5;
  // ドームの一番下と、土台の底の板とのすき間
  const clearance = p.standH + h - (g.Ro + g.zRim) - STAND.base;
  // 対向用の耳(45度ごと)と4分割の面(0・90度)を避けた向き
  return { h, zb, hole: p.pegHole, width: 16, r0, clearance, azimuths: [22.5, 112.5, 202.5, 292.5] };
}
