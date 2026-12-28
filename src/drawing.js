// 図面(A4・200dpi)を canvas に描いて PDF にする
import { derive, LAYOUTS } from './layout.js';
import { chamferOf, faceDistance } from './spec.js';
import { buildArray } from './geometry.js';
import { groupOf, GROUP_COLORS, GROUP_MODES, groupName } from './groups.js';
import { pdf } from './pdf.js';

const MM = 200 / 25.4; // 紙の1 mmあたりの画素数
const PW = 1654, PH = 2339;
const FONT = 'system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif';
const DIM = '#b8430f';

function newPage(title, sub) {
  const c = document.createElement('canvas'); c.width = PW; c.height = PH;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, PW, PH);
  const text = (s, px, py, { size = 3.5, align = 'left', bold = false, color = '#111', back = false } = {}) => {
    x.font = `${bold ? '700 ' : ''}${size * MM}px ${FONT}`;
    x.textAlign = align; x.textBaseline = 'middle';
    if (back) {
      const w = x.measureText(s).width;
      const left = px * MM - (align === 'center' ? w / 2 : align === 'right' ? w : 0);
      x.fillStyle = '#fff'; x.fillRect(left - 4, (py - size * 0.6) * MM, w + 8, size * 1.2 * MM);
    }
    x.fillStyle = color; x.fillText(s, px * MM, py * MM);
  };
  const line = (x1, y1, x2, y2, { color = '#111', width = 0.25, dash = [] } = {}) => {
    x.strokeStyle = color; x.lineWidth = width * MM; x.setLineDash(dash.map((v) => v * MM));
    x.beginPath(); x.moveTo(x1 * MM, y1 * MM); x.lineTo(x2 * MM, y2 * MM); x.stroke(); x.setLineDash([]);
  };
  // 両端に矢印のある寸法線
  const dim = (x1, y1, x2, y2, label, dx = 0, dy = 0) => {
    line(x1, y1, x2, y2, { color: DIM, width: 0.2 });
    const a = Math.atan2(y2 - y1, x2 - x1);
    for (const [px, py, t] of [[x1, y1, a], [x2, y2, a + Math.PI]]) {
      x.fillStyle = DIM; x.beginPath(); x.moveTo(px * MM, py * MM);
      for (const k of [0.3, -0.3]) x.lineTo((px + 2.4 * Math.cos(t + k)) * MM, (py + 2.4 * Math.sin(t + k)) * MM);
      x.fill();
    }
    text(label, (x1 + x2) / 2 + dx, (y1 + y2) / 2 + dy, { size: 3.2, align: 'center', color: DIM, back: true });
  };
  text(title, 12, 14, { size: 6, bold: true });
  text(sub, 12, 22, { size: 3.2, color: '#444' });
  line(12, 26, 198, 26, { width: 0.4 });
  return { c, x, text, line, dim };
}

// 紙の上の多角形(mm座標)を塗る
function polys(x, list, map, { fill, stroke = '#111', width = 0.25 } = {}) {
  x.beginPath();
  for (const poly of list) {
    poly.forEach((v, i) => { const [px, py] = map(v); x[i ? 'lineTo' : 'moveTo'](px * MM, py * MM); });
    x.closePath();
  }
  if (fill) { x.fillStyle = fill; x.fill('evenodd'); }
  x.strokeStyle = stroke; x.lineWidth = width * MM; x.stroke();
}

const SCALES = [[2, '2:1'], [1.5, '1.5:1'], [1, '1:1(原寸)'], [2 / 3, '1:1.5'], [0.5, '1:2'], [0.4, '1:2.5'], [1 / 3, '1:3'], [0.25, '1:4'], [0.2, '1:5'], [0.125, '1:8']];
const fitScale = (w, h, maxW, maxH, top = 1) => SCALES.find(([k]) => k <= top && w * k <= maxW && h * k <= maxH) ?? SCALES.at(-1);

function scaleBar(page, k) {
  const len = 50 * k;
  page.line(12, 282, 12 + len, 282, { width: 0.6 });
  for (const px of [12, 12 + len]) page.line(px, 280, px, 284, { width: 0.4 });
  page.text('50 mm', 14 + len, 282, { size: 3 });
  page.text('印刷は「実際のサイズ(100%)」で。上の線を定規で測ると縮尺を確認できます。', 12, 289, { size: 2.8, color: '#555' });
}

export function drawPages(M, p, dirs, info, tips = []) {
  const g = derive(p), N = dirs.length;
  const { solid } = buildArray(M, p, dirs, { seg: 48, sphereSeg: 128, numbers: false });
  const group = groupOf(p, dirs);

  const bb = solid.boundingBox();
  const extent = Math.max(bb.max[0], -bb.min[0], bb.max[1], -bb.min[1]);
  const height = bb.max[2] - bb.min[2];
  const stamp = `内径 ${p.Di} mm ・ 深さ ${g.H} mm ・ 厚さ ${p.thick} mm ・ 穴 ${N} 個(直径 ${(p.d + p.clearance).toFixed(2)} mm)`;
  const rimIn = Math.sqrt(g.Ri ** 2 - g.zRim ** 2), rimOut = Math.sqrt(g.Ro ** 2 - g.zRim ** 2);
  const pages = [];
  // 内側の面の穴の縁の点
  const holeEdge = (u, r, dist) => {
    const a = Math.abs(u[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1];
    let e1 = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]];
    const l = Math.hypot(...e1); e1 = e1.map((v) => v / l);
    const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]];
    const d = Math.sqrt(dist * dist - r * r);
    return Array.from({ length: 36 }, (_, i) => {
      const t = (i / 36) * 2 * Math.PI;
      return [0, 1, 2].map((k) => u[k] * d + r * (Math.cos(t) * e1[k] + Math.sin(t) * e2[k]));
    });
  };

  // 1ページ目: 真上から見た図
  {
    const [k, name] = fitScale(2 * extent, 2 * extent, 176, 236);
    const page = newPage('三面図 1/2 真上から', `${stamp} ・ 縮尺 ${name}`);
    const cx = 105, cy = 150, map = ([x, y]) => [cx + x * k, cy - y * k];
    const section = solid.project();
    polys(page.x, section.toPolygons(), map, { fill: '#eef1f5' });
    section.delete();
    polys(page.x, [0, 1].map((j) => Array.from({ length: 180 }, (_, i) => {
      const r = j ? rimIn : rimOut, t = (i / 180) * 2 * Math.PI;
      return [r * Math.cos(t), r * Math.sin(t)];
    })), map);
    polys(page.x, dirs.map((u) => holeEdge(u, g.a, g.Ri)), map, { stroke: '#333', width: 0.18 });
    page.line(cx - extent * k - 4, cy, cx + extent * k + 4, cy, { dash: [6, 1.5, 1, 1.5], width: 0.15, color: '#777' });
    page.line(cx, cy - extent * k - 4, cx, cy + extent * k + 4, { dash: [6, 1.5, 1, 1.5], width: 0.15, color: '#777' });
    const yb = cy + extent * k + 8;
    for (const [r, label, off] of [[rimIn, `開口の内径 ${(2 * rimIn).toFixed(1)}`, 0], [rimOut, `開口の外径 ${(2 * rimOut).toFixed(1)}`, 9]]) {
      for (const s of [-1, 1]) page.line(cx + s * r * k, cy, cx + s * r * k, yb + off + 2, { color: DIM, width: 0.12 });
      page.dim(cx - r * k, yb + off, cx + r * k, yb + off, label);
    }
    scaleBar(page, k);
    pages.push(page);
  }

  // 2ページ目: 正面図と断面図
  {
    const [k, name] = fitScale(2 * extent, height, 156, 104);
    const page = newPage('三面図 2/2 正面と断面', `${stamp} ・ 縮尺 ${name}`);
    const cx = 100;
    for (const [title, y0, cut] of [['正面図(外から見た形)', 34, false], ['断面図(中心を通る面 y = 0)', 158, true]]) {
      page.text(title, 12, y0, { size: 4, bold: true });
      const top = y0 + 14, map = ([x, y]) => [cx + x * k, top + (bb.max[2] - y) * k];
      const turnedSolid = solid.rotate([-90, 0, 0]); // (x, y, z) → (x, z, -y)
      const shape = cut ? turnedSolid.slice(0) : turnedSolid.project();
      // 正面図は外形だけを残す(反時計回りの輪郭)。奥まで抜けて見える隙間は描かない
      const area = (q) => q.reduce((t, a, i) => { const b = q[(i + 1) % q.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0);
      const list = shape.toPolygons();
      polys(page.x, cut ? list : list.filter((q) => area(q) > 0), map, { fill: cut ? '#c9d2de' : '#eef1f5' });
      if (!cut) {
        // 手前側の穴の口
        const r = p.hole === 'step' ? p.wire / 2 : g.a;
        const near = dirs.filter((u) => u[1] < -0.05).map((u) => holeEdge(u, r, g.Ro).map((v) => [v[0], v[2]]));
        if (near.length) polys(page.x, near, map, { stroke: '#444', width: 0.18 });
      }
      shape.delete(); turnedSolid.delete();
      page.line(cx, top - 6, cx, top + height * k + 4, { dash: [6, 1.5, 1, 1.5], width: 0.15, color: '#777' });
      const [, yRim] = map([0, g.zRim]), [, yIn] = map([0, -g.Ri]), [, yLow] = map([0, bb.min[2]]);
      const right = cx + extent * k + 8;
      if (cut) {
        page.dim(cx - rimIn * k, top - 5, cx + rimIn * k, top - 5, `内径(開口) ${(2 * rimIn).toFixed(1)}`);
        page.line(cx, yIn, right, yIn, { color: DIM, width: 0.12 });
        page.line(cx + rimOut * k, yRim, right, yRim, { color: DIM, width: 0.12 });
        page.dim(right, yRim, right, yIn, `深さ ${g.H}`, 8);
        page.dim(cx - rimOut * k, yRim - 1.5, cx - rimIn * k, yRim - 1.5, `厚さ ${p.thick}`, -10);
        page.text(`球の内半径 ${g.Ri} ・ 外半径 ${g.Ro}${p.hole === 'step' ? ` ・ 段の深さ ${p.pocket} ・ 端子用の穴径 ${p.wire}` : ''}`, cx, yLow + 9, { size: 3.2, align: 'center' });
      } else {
        for (const y of [yRim, yLow]) page.line(cx, y, right, y, { color: DIM, width: 0.12 });
        page.dim(right, yRim, right, yLow, `高さ ${(g.zRim - bb.min[2]).toFixed(1)}`, 10);
        page.dim(cx - extent * k, yLow + 7, cx + extent * k, yLow + 7, `全幅 ${(2 * extent).toFixed(1)}`);
      }
    }
    scaleBar(page, k);
    pages.push(page);
  }
  solid.delete();

  // 穴番号の配置図(内面を平らに広げた図)
  {
    const reach = g.Ri * Math.max(g.phiMax, 0.1) + g.a + 2;
    const [k, name] = fitScale(2 * reach, 2 * reach, 180, 220, 2);
    const page = newPage('穴番号の配置図', `内側からのぞいた向き(X右・Y上)。中心からの距離は内面に沿った長さ ・ 縮尺 ${name}`);
    const cx = 105, cy = 146;
    for (let r = 1; r <= 3; r++) {
      page.x.strokeStyle = '#ccc'; page.x.lineWidth = 0.15 * MM; page.x.beginPath();
      page.x.arc(cx * MM, cy * MM, ((reach * k * r) / 3) * MM, 0, 7); page.x.stroke();
    }
    page.line(cx, cy, cx + reach * k + 4, cy, { color: '#999', width: 0.15 });
    page.text('X', cx + reach * k + 7, cy, { size: 3.5 });
    page.line(cx, cy, cx, cy - reach * k - 4, { color: '#999', width: 0.15 });
    page.text('Y', cx, cy - reach * k - 7, { size: 3.5, align: 'center' });
    dirs.forEach((u, i) => {
      const phi = Math.acos(Math.max(-1, Math.min(1, -u[2]))), psi = Math.atan2(u[1], u[0]);
      const px = cx + g.Ri * phi * Math.cos(psi) * k, py = cy - g.Ri * phi * Math.sin(psi) * k;
      const x = page.x;
      x.beginPath(); x.arc(px * MM, py * MM, g.a * k * MM, 0, 7);
      x.fillStyle = group ? GROUP_COLORS[group[i]] : '#fff'; x.globalAlpha = 0.25; x.fill(); x.globalAlpha = 1;
      x.strokeStyle = group ? GROUP_COLORS[group[i]] : '#222'; x.lineWidth = 0.35 * MM; x.stroke();
      const size = Math.min(4, g.a * k * 0.75);
      page.text(String(i + 1), px, group ? py - size * 0.35 : py, { size, align: 'center', bold: true });
      if (group) page.text(groupName(group[i]), px, py + size * 0.65, { size: size * 0.8, align: 'center' });
    });
    if (group) legend(page, group, 270);
    scaleBar(page, k);
    pages.push(page);
  }

  // 設定値のまとめ
  {
    const page = newPage('設定値のまとめ', stamp);
    const rows = [
      ['半球の内径', `${p.Di} mm`], ['ドームの深さ', `${g.H} mm`], ['厚さ', `${p.thick} mm`], ['スピーカー直径', `${p.d} mm`],
      ['クリアランス(直径差)', `${p.clearance} mm`], ['穴の形', p.hole === 'step' ? `段付き(深さ ${p.pocket} mm、端子用 ${p.wire} mm)` : '貫通穴'],
      ['スピーカー高さ', `${p.bodyH} mm`],
      ['穴の中の突起', p.ribs ? `3本(締め代 ${p.fit} mm)` : 'なし'], ['穴の入口の面取り', chamferOf(p) ? `${chamferOf(p).toFixed(2)} mm(45度)` : 'なし'],
      ['球の中心から発音面まで', faceDistance(p, g) === null ? '決まらない(貫通穴)' : `${faceDistance(p, g).toFixed(3)} mm`], ['最小壁厚(指定)', `${p.wall} mm`], ['配置方式', LAYOUTS[p.layout]], ['穴数', `${N} 個`],
      ['分割', p.split === 1 ? 'しない' : `${p.split}分割(ピン ${p.pins ? 'あり' : 'なし'})`],
      ['台座 / 対向用の耳', `${p.base ? 'あり' : 'なし'} / ${p.posts ? `あり(支柱 ${p.gap} mm)` : 'なし'}`], ['色分け', GROUP_MODES[p.groupMode]],
      ['土台にはめる突起', p.standTabs ? `あり(穴径${p.pegHole} mm・土台の高さ${p.standH} mm)` : 'なし'], ['間隔の自動調整', p.autoGap ? 'オン' : 'オフ'],
      ...info,
    ];
    rows.forEach(([a, b], i) => {
      const y = 36 + i * 9;
      page.text(a, 14, y, { size: 3.8, color: '#444' });
      page.text(b, 80, y, { size: 3.8 });
      page.line(12, y + 4.5, 198, y + 4.5, { color: '#ddd', width: 0.15 });
    });
    if (group) legend(page, group, 46 + rows.length * 9);
    page.text('この図面は形状の確認用です。印刷後の寸法は、プリンターと材料で変わります。', 12, 289, { size: 2.8, color: '#555' });
    pages.push(page);
  }

  if (tips.length) {
    const page = newPage('印刷の向き', stamp);
    let y = 38;
    for (const tip of tips) {
      // 1行48文字で折り返す
      for (const line of tip.match(/.{1,48}/g)) { page.text(line, 14, y, { size: 3.6 }); y += 7; }
      y += 4;
    }
    page.text('サポートの要否は見込みです。スライサーの表示で確認してください。', 12, 289, { size: 2.8, color: '#555' });
    pages.push(page);
  }

  // 穴の一覧表
  const PER = 46, total = Math.ceil(N / PER);
  for (let n = 0; n < total; n++) {
    const page = newPage(`穴の一覧表 ${n + 1}/${total}`, '角度の単位は度、座標は内側の面の穴の中心(mm、原点は球の中心)');
    const cols = [[22, '番号'], [42, 'グループ'], [70, '底からの角度'], [98, '方位角'], [130, 'X'], [160, 'Y'], [190, 'Z']];
    for (const [x, t] of cols) page.text(t, x, 33, { size: 3.3, bold: true, align: 'right' });
    page.line(12, 37, 198, 37, { width: 0.3 });
    dirs.slice(n * PER, (n + 1) * PER).forEach((u, j) => {
      const i = n * PER + j, y = 42 + j * 5.3;
      if (j % 2) { page.x.fillStyle = '#f2f4f7'; page.x.fillRect(12 * MM, (y - 2.65) * MM, 186 * MM, 5.3 * MM); }
      const values = [i + 1, group ? groupName(group[i]) : '—',
        (Math.acos(Math.min(1, -u[2])) * 180 / Math.PI).toFixed(2),
        ((Math.atan2(u[1], u[0]) * 180 / Math.PI + 360) % 360).toFixed(2),
        ...u.map((c) => (c * g.Ri).toFixed(2))];
      values.forEach((v, c) => page.text(String(v), cols[c][0], y, { size: 3.2, align: 'right' }));
    });
    pages.push(page);
  }
  // 発音面の座標表(段付き穴だけ)
  const face = faceDistance(p, g);
  for (let n = 0; face !== null && n < total; n++) {
    const page = newPage(`発音面の座標表 ${n + 1}/${total}`, '発音面の中心(mm、原点は球の中心)と、音が出る向き(単位ベクトル)。設計上の値で、実物の測定値ではありません');
    const cols = [[22, '番号'], [52, 'X'], [82, 'Y'], [112, 'Z'], [138, '向きX'], [164, '向きY'], [190, '向きZ']];
    for (const [x, t] of cols) page.text(t, x, 33, { size: 3.3, bold: true, align: 'right' });
    page.line(12, 37, 198, 37, { width: 0.3 });
    dirs.slice(n * PER, (n + 1) * PER).forEach((u, j) => {
      const i = n * PER + j, y = 42 + j * 5.3;
      if (j % 2) { page.x.fillStyle = '#f2f4f7'; page.x.fillRect(12 * MM, (y - 2.65) * MM, 186 * MM, 5.3 * MM); }
      const values = [i + 1, ...u.map((c) => (c * face).toFixed(3)), ...u.map((c) => (-c).toFixed(5))].map((v) => String(v).replace(/^-(0\.0+)$/, '$1'));
      values.forEach((v, c) => page.text(String(v), cols[c][0], y, { size: 3.2, align: 'right' }));
    });
    pages.push(page);
  }
  return pages.map((q) => q.c);

  function legend(page, groups, y) {
    const count = [];
    for (const i of groups) count[i] = (count[i] ?? 0) + 1;
    count.forEach((n, i) => {
      const x = 12 + (i % 4) * 46, yy = y + Math.floor(i / 4) * 6;
      page.x.fillStyle = GROUP_COLORS[i]; page.x.fillRect(x * MM, (yy - 2) * MM, 4 * MM, 4 * MM);
      page.text(`グループ${groupName(i)}: ${n}個`, x + 6, yy, { size: 3.2 });
    });
  }
}

export async function drawingPDF(M, p, dirs, info, tips = []) {
  const pages = [];
  for (const c of drawPages(M, p, dirs, info, tips)) {
    const blob = await new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('図面の画像を作れません'))), 'image/jpeg', 0.92));
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height });
    c.width = c.height = 0; // iPadのメモリを空ける
  }
  return pdf(pages);
}
