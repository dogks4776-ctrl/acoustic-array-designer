// 配置計算と幾何チェック(単位 mm / ラジアン)。球の中心が原点、ドームは下向きの椀。
import { chamferOf, STAND, tabSpec, PEG_HOLES } from './spec.js';
export const DEFAULTS = {
  d: 9.9, count: 60, Di: 120, depth: 60, thick: 7, pocket: 5, wire: 7,
  clearance: 0.4, wall: 1.2, bodyH: 7.1, layout: 'rings', hole: 'step',
  numbers: true, base: false, posts: false, gap: 20,
  quality: 'std', split: 1, pins: true, groupMode: 'none', groups: 4,
  ribs: true, fit: 0.1, chamfer: 0.4, stepNumbers: false,
  autoGap: true, standTabs: false, standH: 100, pegHole: 8.4,
};
export const LIMITS = {
  d: [3, 40], count: [1, 600], Di: [40, 300], depth: [8, 150], thick: [2, 20],
  pocket: [1, 18], wire: [1, 30], clearance: [0, 2], wall: [0.4, 10], bodyH: [1, 30], gap: [2, 300], groups: [2, 8], fit: [-0.2, 0.3], standH: [60, 200], chamfer: [0, 1.5],
};
export const QUALITY = { light: [32, 128], std: [64, 256], fine: [128, 384], ultra: [256, 640] }; // [穴の分割数, 球の分割数]
export const LAYOUTS = { rings: '同心円リング', fibonacci: 'らせん(フィボナッチ)', hex: '六角格子風', tinylev: 'TinyLev型(6・12・18個)' };
// 自動調整で、一番外の穴が来る角度(底の中心から)。研究の装置の開き角(約41〜50度)を目安にした値
export const AUTO_ANGLE = (41.2 * Math.PI) / 180;
export const TINYLEV = [6, 12, 18];

export function sanitize(input) {
  const p = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    const v = input?.[k];
    if (LIMITS[k]) {
      const n = Number(v);
      if (v !== '' && v != null && Number.isFinite(n)) p[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], n));
    } else if (k === 'pegHole') {
      if (PEG_HOLES.includes(Number(v))) p[k] = Number(v);
    } else if (typeof DEFAULTS[k] === 'boolean') {
      if (typeof v === 'boolean') p[k] = v;
    } else if (k === 'layout' && LAYOUTS[v]) p[k] = v;
    else if (k === 'hole' && (v === 'step' || v === 'through')) p[k] = v;
    else if (k === 'quality' && QUALITY[v]) p[k] = v;
    else if (k === 'groupMode' && ['none', 'height', 'azimuth', 'number'].includes(v)) p[k] = v;
    else if (k === 'split' && [1, 2, 4].includes(Number(v))) p[k] = Number(v);
  }
  p.count = p.layout === 'tinylev' ? 36 : Math.round(p.count);
  p.groups = Math.round(p.groups);
  return p;
}

export function derive(p) {
  const Ri = p.Di / 2, Ro = Ri + p.thick, a = (p.d + p.clearance) / 2;
  const alpha = Math.asin(Math.min(0.99, a / Ri));
  const thetaMin = 2 * alpha + p.wall / Ri;
  const H = Math.min(p.depth, Ri);
  const zRim = -(Ri - H);
  const c = (Ri - H + p.wall) / Ri;
  const phiMax = c >= 1 ? -1 : Math.acos(c) - alpha;
  const tIn = Ri + p.pocket - p.bodyH; // 本体の内側の端
  const protrude = p.hole === 'step' && p.bodyH > p.pocket && tIn > p.d / 2;
  const bodyTheta = protrude ? 2 * Math.asin(p.d / 2 / tIn) : 0;
  const spacing = Math.max(thetaMin, bodyTheta); // 配置で空ける角度
  return { Ri, Ro, a, alpha, thetaMin, bodyTheta, spacing, H, zRim, phiMax, split: p.split };
}

export const dirOf = (phi, psi) => [Math.sin(phi) * Math.cos(psi), Math.sin(phi) * Math.sin(psi), -Math.cos(phi)];
export const angle = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])));

// 1つのリングに置ける個数
function ringCap(th, phi) {
  const x = (Math.cos(th) - Math.cos(phi) ** 2) / Math.sin(phi) ** 2;
  return x <= -1 ? 2 : Math.max(1, Math.floor((2 * Math.PI) / Math.acos(Math.min(1, x)) - 1e-9));
}

// 分割の面(y=0、4分割ではx=0も)から穴が離れているか
export function clearOfPlanes(g, u) {
  if (g.split === 1) return true;
  const min = Math.sin(g.thetaMin / 2) - 1e-9;
  return Math.abs(u[1]) >= min && (g.split === 2 || Math.abs(u[0]) >= min);
}

function rings(g, limit) {
  const { spacing: th, phiMax, split } = g;
  const out = [];
  if (phiMax < 0) return out;
  if (split === 1) {
    out.push(dirOf(0, 0));
    for (let k = 1; k * th <= phiMax + 1e-12 && out.length < limit; k++) {
      const phi = k * th;
      const n = Math.min(ringCap(th, phi), limit - out.length); // 最後の段は均等に広げる
      for (let i = 0; i < n; i++) out.push(dirOf(phi, (2 * Math.PI * i) / n + (k % 2 ? 0 : Math.PI / n)));
    }
    return out;
  }
  // 分割するとき: 中央の穴は置かず、各区画に同じ数ずつ、切る面を避けて並べる
  const first = Math.asin(Math.min(1, Math.sin(th / 2) * Math.SQRT2));
  const width = (2 * Math.PI) / split;
  for (let phi = first; phi <= phiMax + 1e-12 && out.length < limit; phi += th) {
    const full = Math.max(split, Math.floor(ringCap(th, phi) / split) * split);
    const n = Math.min(full, limit - out.length);
    for (let j = 0; j < split; j++) {
      const q = Math.floor(n / split) + (j < n % split ? 1 : 0);
      for (let i = 0; i < q; i++) out.push(dirOf(phi, width * (j + (i + 0.5) / q)));
    }
  }
  return out;
}

// 6・12・18個の3重リング。分割の面をなるべく避ける向きに回す
// リング内の隣どうしも最小の壁厚を守れる間隔まで、少しずつ広げる
function tinylev(g) {
  let out = [];
  for (let pitch = g.spacing; pitch < g.spacing * 1.5; pitch += 0.002) {
    out = tinylevAt(g, pitch);
    if (minAngle(out) >= g.spacing - 1e-9) break;
  }
  return out;
}

function tinylevAt(g, pitch) {
  const out = [];
  TINYLEV.forEach((n, k) => {
    const phi = (k + 1) * pitch;
    if (phi > g.phiMax + 1e-12) return;
    let ring;
    for (let turn = 0; turn < 24; turn++) {
      const base = (2 * Math.PI * turn) / (n * 24) + (k === 1 ? Math.PI / n : 0);
      const list = Array.from({ length: n }, (_, i) => dirOf(phi, base + (2 * Math.PI * i) / n));
      ring ??= list;
      if (list.every((u) => clearOfPlanes(g, u))) { ring = list; break; }
    }
    out.push(...ring);
  });
  return out;
}

// 穴が少ないとき、外側が目安の角度に来るまで間隔を広げる。入りきらないときは詰めたまま
export function autoSpacing(p, g = derive(p)) {
  if (!p.autoGap || (p.layout !== 'rings' && p.layout !== 'hex') || p.count < 2 || g.phiMax < 0) return g.spacing;
  const make = p.layout === 'rings' ? rings : hex;
  const limit = Math.min(AUTO_ANGLE, g.phiMax);
  const fits = (s) => {
    const list = make({ ...g, spacing: s }, p.count);
    return list.length === p.count && list.every((u) => Math.acos(Math.min(1, -u[2])) <= limit + 1e-9);
  };
  if (!fits(g.spacing)) return g.spacing;
  for (let s = limit * 2; s > g.spacing; s -= 0.004) if (fits(s)) return s;
  return g.spacing;
}

function fibonacciAll(g, n) {
  if (g.phiMax < 0) return [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  const span = 1 - Math.cos(g.phiMax);
  return Array.from({ length: n }, (_, i) =>
    dirOf(Math.acos(1 - (span * (i + 0.5)) / n), golden * i));
}

// 間隔が足りる、らせんの点数の上限
function fibonacciLimit(g) {
  const upper = Math.ceil((1 - Math.cos(g.phiMax + g.spacing / 2)) / (1 - Math.cos(g.spacing / 2))) + 2;
  for (let n = upper; n > 1; n--) if (minAngle(fibonacciAll(g, n)) >= g.spacing - 1e-9) return n;
  return 1;
}

function fibonacci(g, n) {
  if (g.split === 1 || g.phiMax < 0) return fibonacciAll(g, n);
  // 少し多めの点を作り、切る面にかかる点を除く
  const limit = fibonacciLimit(g);
  let fallback = [];
  for (let m = n; m <= n * 2 + 40; m++) {
    const list = fibonacciAll(g, m).filter((u) => clearOfPlanes(g, u));
    if (list.length < n) continue;
    const out = list.slice(0, n);
    if (m > limit) return fallback.length ? fallback : out;
    if (minAngle(out) >= g.spacing - 1e-9) return out;
    fallback = out;
  }
  return fallback;
}

function hexAt(g, limit, ox, oy) {
  const { spacing: s, phiMax } = g;
  const cand = [];
  const m = Math.ceil(phiMax / s) * 2 + 2;
  for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
    const x = s * (i + j / 2 + ox), y = s * (j + oy) * Math.sqrt(3) / 2;
    const r = Math.hypot(x, y);
    if (r <= phiMax + 1e-12) cand.push({ r, psi: Math.atan2(y, x) });
  }
  cand.sort((p, q) => p.r - q.r || p.psi - q.psi);
  const out = [];
  for (const c of cand) {
    if (out.length >= limit) break;
    const u = dirOf(c.r, c.psi);
    if (clearOfPlanes(g, u) && out.every((v) => angle(u, v) >= s - 1e-9)) out.push(u);
  }
  return out;
}

// 分割するときは格子を半間隔ずらして、たくさん置ける方を使う
function hexOffset(g) {
  if (g.split === 1) return [0, 0];
  let best, count = -1;
  for (const o of [[0, 0.5], [0.5, 1], [0.25, 0.5], [0.5, 0.5], [0, 1], [0.5, 0]]) {
    const n = hexAt(g, 1e9, ...o).length;
    if (n > count) { count = n; best = o; }
  }
  return best;
}

function hex(g, limit) {
  if (g.phiMax < 0) return [];
  return hexAt(g, limit, ...hexOffset(g));
}

export function minAngle(dirs) {
  let best = -2;
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
    const a = dirs[i], b = dirs[j];
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (d > best) best = d;
  }
  return best === -2 ? Math.PI : Math.acos(Math.min(1, best));
}

export function maxCount(p, g = derive(p)) {
  if (g.phiMax < 0) return 0;
  if (p.layout === 'rings') return rings(g, 1e9).length;
  if (p.layout === 'hex') return hex(g, 1e9).length;
  if (p.layout === 'tinylev') return tinylev(g).length;
  // らせんは個数で全体の配置が変わるので、干渉しない最大の数を上から探す
  return fibonacciAll(g, fibonacciLimit(g)).filter((u) => clearOfPlanes(g, u)).length;
}

export function place(p, g = derive(p)) {
  if (p.layout === 'tinylev') return tinylev(g);
  const wide = { ...g, spacing: autoSpacing(p, g) };
  if (p.layout === 'rings') return rings(wide, p.count);
  if (p.layout === 'hex') return hex(wide, p.count);
  return fibonacci(g, p.count);
}

export function check(p, dirs, g = derive(p)) {
  const errors = [], warnings = [];
  const bad = new Set();
  if (p.depth > g.Ri) warnings.push(`ドームの深さは内半径 ${g.Ri} mm が上限です。${g.Ri} mm として扱います。`);
  if (p.hole === 'step') {
    if (p.thick - p.pocket < 0.8 - 1e-9) errors.push('段の厚さ(厚さ − 穴の深さ)が0.8 mm未満です。厚さを増やすか穴を浅くしてください。');
    if (p.wire > p.d + p.clearance - 0.8 + 1e-9) errors.push('端子用の穴が大きすぎて段が残りません(穴径より0.8 mm以上小さくしてください)。');
  }
  if (g.phiMax < 0) errors.push('ドームが浅すぎて、穴を1個も置けません。');
  let holePairs = 0, bodyPairs = 0, minWall = Infinity;
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
    const th = angle(dirs[i], dirs[j]);
    const w = g.Ri * (th - 2 * g.alpha);
    if (w < minWall) minWall = w;
    if (th < g.thetaMin - 1e-9) { holePairs++; bad.add(i); bad.add(j); }
    else if (th < g.bodyTheta - 1e-9) { bodyPairs++; bad.add(i); bad.add(j); }
  }
  if (holePairs) errors.push(`穴の干渉・壁厚不足: ${holePairs}組`);
  if (bodyPairs) errors.push(`スピーカー本体どうしの接触: ${bodyPairs}組`);
  let rim = 0;
  dirs.forEach((u, i) => {
    if (Math.acos(Math.max(-1, Math.min(1, -u[2]))) > g.phiMax + 1e-9) { rim++; bad.add(i); }
  });
  if (rim) errors.push(`ふちにかかる穴: ${rim}個`);
  if (p.count > dirs.length && g.phiMax >= 0) warnings.push(`この配置に置けるのは${dirs.length}個までです(指定 ${p.count}個)。`);
  if (p.hole === 'step' && p.bodyH > p.pocket) warnings.push(`スピーカーは内側の面から約${(p.bodyH - p.pocket).toFixed(1)} mm出ます。`);
  const chamfer = chamferOf(p);
  if (p.chamfer > chamfer + 1e-9) warnings.push(`壁が薄くならないように、面取りは${chamfer.toFixed(2)} mmにしています。`);
  if (p.ribs && (p.d - p.fit) / 2 >= (p.d + p.clearance) / 2 - 0.02) warnings.push('クリアランスと締め代がどちらもほぼ0のため、突起は付きません。');
  if (autoSpacing(p, g) > g.spacing + 0.005) warnings.push('穴が少ないので、間隔を自動で広げています。');
  if (p.layout === 'tinylev' && dirs.length < 36) errors.push('6・12・18個の並びが入りきりません。内径か深さを大きくしてください。');
  if (p.standTabs) {
    if (Math.sqrt(g.Ro ** 2 - g.zRim ** 2) > STAND.maxRim) errors.push('ドームが大きすぎて土台に載りません(内径160 mmまで)。');
    const gap = tabSpec(p, g).clearance;
    if (gap > 0 && gap < 20) warnings.push(`土台の底まで約${gap.toFixed(0)} mmしかありません。配線が通るか確認してください。`);
    if (gap <= 0) errors.push('土台の底にドームが当たります。土台を高くするか、深さを浅くしてください。');
    if (p.base) warnings.push('台座と土台用の突起は、両方は使いません。土台を使うときは台座を外してください。');
  }
  if (p.split > 1) warnings.push(p.layout === 'rings' ? '分割の面を避けるため、底の中央の穴を置かない配置にしています。' : '分割の面を避けるため、切る面の近くには穴を置いていません。');
  if (p.hole === 'through') warnings.push('貫通穴では奥行き方向の止まりがないため、本体どうしの接触は調べません。');
  return { errors, warnings, bad, minWall, ok: errors.length === 0 };
}
