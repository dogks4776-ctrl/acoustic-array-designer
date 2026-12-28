import Module from 'manifold-3d';
import manifoldWasm from 'manifold-3d/manifold.wasm';
import stepWorkerCode from 'virtual:step-worker';
import { DEFAULTS, QUALITY, sanitize, derive, place, check, maxCount } from './layout.js';
import { buildArray, buildCoupon, buildPosts, buildStand, buildStandCoupon, labelSpots, toSTL } from './geometry.js';
import { planSplit, pinSpots, splitSolid, buildPins } from './split.js';
import { lugSpec, faceDistance, standZ, STAND } from './spec.js';
import { zip } from './zip.js';
import { createViewer } from './viewer.js';
import { groupOf, GROUP_COLORS, groupName } from './groups.js';
import { drawingPDF } from './drawing.js';
import { RESULTS, LAYOUTS, clean, toCSV, fromCSV, merge, summary } from './records.js';
import { HELP, highlightOf } from './help.js';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/replicad-opencascadejs@1.2.1/dist/replicad_single.wasm';
const KEY = 'acoustic-array-designer:v1';
const $ = (id) => document.getElementById(id);
const form = $('form');
let standHeight = 0, tips = [], holesKey = '';
let p = { ...DEFAULTS }, state, preview, M, viewer, timer, fineTimer, worker, busy = false, focused = null;

function load() { try { return sanitize(JSON.parse(localStorage.getItem(KEY))); } catch { return { ...DEFAULTS }; } }
function store() { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* 保存できない環境では無視 */ } }
function fill() {
  for (const [k, v] of Object.entries(p)) {
    const el = form.elements.namedItem(k);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
  }
}
function read() {
  const raw = {};
  for (const k of Object.keys(DEFAULTS)) {
    const el = form.elements.namedItem(k);
    if (el) raw[k] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return sanitize({ ...p, ...raw });
}
function toggles() {
  for (const e of document.querySelectorAll('.stepOnly')) e.hidden = p.hole !== 'step';
  for (const e of document.querySelectorAll('.postOnly')) e.hidden = !p.posts;
  for (const e of document.querySelectorAll('.splitOnly')) e.hidden = p.split === 1;
  for (const e of document.querySelectorAll('.groupOnly')) e.hidden = p.groupMode === 'none';
  for (const e of document.querySelectorAll('.ribOnly')) e.hidden = !p.ribs;
  for (const e of document.querySelectorAll('.numOnly')) e.hidden = !p.numbers;
  form.elements.namedItem('count').disabled = p.layout === 'tinylev';
  for (const b of document.querySelectorAll('[data-layout]')) b.setAttribute('aria-pressed', String(b.dataset.layout === p.layout));
  for (const b of document.querySelectorAll('.stepper')) b.disabled = p.layout === 'tinylev';
  markDetail();
}

function download(data, name, type = 'model/stl') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const fileBase = () => `array_D${p.Di}_${state.dirs.length}holes`;

function setButtons() {
  $('stl').disabled = !state.result.ok || busy;
  $('step').disabled = !state.result.ok || busy;
  $('csv').disabled = !state.dirs.length;
  $('pdf').disabled = !state.result.ok || busy;
}

// 左右の引き出し。右側は「くわしい情報」と「実験記録」のどちらか。狭い画面では左右も片方だけ開く
function setDrawer(id, open) {
  $(id).hidden = !open;
  if (open) {
    for (const other of ['detail', 'report', 'log']) {
      if (other !== id && (innerWidth < 900 || (id !== 'detail' && other !== 'detail'))) $(other).hidden = true;
    }
  }
  const left = !$('detail').hidden;
  document.querySelector('main').classList.toggle('openLeft', left);
  document.querySelector('main').classList.toggle('openRight', !$('report').hidden || !$('log').hidden);
  $('more').setAttribute('aria-expanded', String(left));
  $('status').setAttribute('aria-expanded', String(!$('report').hidden));
  $('logBtn').setAttribute('aria-expanded', String(!$('log').hidden));
  markDetail();
  if (!left && focused) explain('');
}
// 右上の「表示」「メニュー」
function setPop(id) {
  for (const [pop, btn] of [['section', 'viewBtn'], ['menu', 'menuBtn']]) {
    $(pop).hidden = pop !== id;
    $(btn).setAttribute('aria-expanded', String(pop === id));
  }
}

// 詳細設定の開閉(次に開いたときも覚えておく)
function showDetail(open) {
  setDrawer('detail', open);
  try { localStorage.setItem(`${KEY}:more`, open ? '1' : ''); } catch { /* 保存できない環境では無視 */ }
}
// 隠れている設定が初期値と違うときは、ボタンに出して気づけるようにする
function markDetail() {
  const open = !$('detail').hidden;
  const changed = [...$('detail').querySelectorAll('[name]')].some((el) => p[el.name] !== DEFAULTS[el.name]);
  $('more').textContent = open ? '詳細設定を閉じる' : `詳細設定${changed ? '(変更あり)' : ''}`;
}

// 元に戻す: 入力を確定するたびに、直前の設定を残す
const history = [];
let last = '';
function record() {
  const now = JSON.stringify(p);
  if (now === last) return;
  if (last) history.push(last);
  if (history.length > 50) history.shift();
  last = now;
  $('undo').disabled = !history.length;
}
function undo() {
  const prev = history.pop();
  if (!prev) return;
  last = prev;
  $('undo').disabled = !history.length;
  apply(sanitize(JSON.parse(prev)), true);
}

// 選んでいる欄の説明と3D上の強調
function explain(name) {
  focused = HELP[name] ? name : null;
  $('help').textContent = focused ? HELP[focused] : '欄を選ぶと、ここに説明が出て、3D上の場所が黄色になります。';
  highlight();
}
function highlight() {
  if (!viewer || !state) return;
  // 分割表示では部品がずれるので、切る面以外の強調は出さない
  const apart = p.split > 1 && !['split', 'pins'].includes(focused);
  const off = !focused || apart || $('cut').checked || $('assembly').checked;
  viewer.highlight(off ? {} : highlightOf(focused, p, state.dirs, state.result), Math.max(0.35, state.g.Ro * 0.008));
}

// 色分けの表示と凡例
function paintGroups() {
  const { g, dirs, plan } = state, list = groupOf(p, dirs);
  // 分割表示では、部品と同じだけ円板もずらす
  const apart = !$('cut').checked && !$('assembly').checked && p.split > 1;
  const shift = (u) => apart ? plan.planes.reduce((t, { n, off }) => {
    const side = Math.sign(n[0] * u[0] * g.Ri + n[1] * u[1] * g.Ri - off) * 6;
    return t.map((v, k) => v + n[k] * side);
  }, [0, 0, 0]) : undefined;
  viewer.setGroups(list ? dirs.map((u, i) => ({ u, g: list[i], shift: shift(u) })) : [], g.a * 0.82, g.Ri - 0.4,
    GROUP_COLORS.map((color, i) => ({ color, name: groupName(i) })));
  const count = [];
  for (const i of list ?? []) count[i] = (count[i] ?? 0) + 1;
  $('legend').replaceChildren(...count.map((n, i) => {
    const li = document.createElement('li');
    li.append(Object.assign(document.createElement('i'), { textContent: groupName(i) }), `${n}個`);
    li.firstChild.style.background = GROUP_COLORS[i];
    return li;
  }));
}

// 問題をボタン1つで直す
function fixList() {
  const { g, dirs, result } = state, out = [];
  const add = (text, change) => out.push({ text, change });
  if (g.phiMax < 0) add('深さを半球にする', { depth: p.Di / 2 });
  else {
    const max = maxCount(p, g);
    if (max && (p.count > max || (result.bad.size && p.count !== max))) add(`穴数を最大の${max}個にする`, { count: max });
  }
  if (p.standTabs && !result.ok && result.errors.some((t) => t.includes('土台'))) add('土台用の突起を外す', { standTabs: false });
  if (p.hole === 'step') {
    if (p.thick - p.pocket < 0.8 - 1e-9) add(`厚さを${p.pocket + 2} mmにする`, { thick: p.pocket + 2 });
    if (p.wire > p.d + p.clearance - 0.8 + 1e-9) { const w = Math.floor((p.d + p.clearance - 1.5) * 2) / 2; add(`端子用の穴径を${w} mmにする`, { wire: w }); }
  }
  $('fixes').replaceChildren(...out.map(({ text, change }) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: `直す: ${text}` });
    b.addEventListener('click', () => apply(sanitize({ ...p, ...change }), 'depth' in change));
    return b;
  }));
}

const invalidStep = () => p.hole === 'step' && (p.thick - p.pocket < 0.8 - 1e-9 || p.wire > p.d + p.clearance - 0.8 + 1e-9);
const say = (text, cls = '') => { $('status').textContent = text; $('status').className = cls; };

// 表示の切り替え(断面 → 分割 → そのまま)と、組立表示・寸法線
function section() {
  if (!preview) return;
  const on = $('cut').checked, { g, plan, pins } = state;
  const y = (Number($('cutPos').value) / 100) * g.Ro;
  $('cutOut').textContent = Math.abs(y) < 0.05 ? '中央' : `${y.toFixed(1)} mm`;
  $('cutPos').disabled = !on;
  const assembly = $('assembly').checked;
  if (on) {
    const cut = preview.trimByPlane([0, 1, 0], y);
    viewer.setSolid(cut); cut.delete();
  } else if (p.split > 1 && !assembly) {
    const list = splitSolid(M, preview, plan, pins.pins);
    viewer.setParts(list, 6);
    list.forEach((x) => x.solid.delete());
  } else viewer.setSolid(preview);
  viewer.showMarks(!on);
  showStand();
  paintGroups();
  viewer.showGroups(!on);
  const l = lugSpec(p, g);
  viewer.setAssembly(assembly, g.zRim + p.gap / 2, p.posts ? l.azimuths.map((az) => ({
    x: l.rHole * Math.cos(az * Math.PI / 180), y: l.rHole * Math.sin(az * Math.PI / 180), z0: g.zRim, z1: g.zRim + p.gap })) : []);
  const rimIn = Math.sqrt(g.Ri ** 2 - g.zRim ** 2), rimOut = Math.sqrt(g.Ro ** 2 - g.zRim ** 2);
  viewer.setDimensions($('dims').checked && !assembly ? [
    { from: [-rimIn, 0, g.zRim + 10], to: [rimIn, 0, g.zRim + 10], text: `開口 ${(2 * rimIn).toFixed(1)}(球の内径 ${p.Di})` },
    { from: [0, 0, g.zRim], to: [0, 0, -g.Ri], text: `深さ ${g.H}` },
    { from: [rimIn, 0, g.zRim], to: [rimOut, 0, g.zRim], text: `厚さ ${p.thick}` },
  ] : [], g.Ro * 0.085);
  highlight();
}

// 土台はドームを切ったり分けたりしていないときに表示する
const standShown = () => p.standTabs && $('standView').checked && !$('cut').checked && (p.split === 1 || $('assembly').checked);
function showStand() {
  $('standViewLabel').hidden = !p.standTabs;
  if (!standShown()) return viewer.setStand(null, null);
  let solid = null;
  if (standHeight !== p.standH) { solid = buildStand(M, p.standH, 48); standHeight = p.standH; }
  // 突起(22.5度)の向きに円柱を合わせる
  viewer.setStand(solid, standZ(p, state.g), Math.PI / 8);
  solid?.delete();
}

function sizeOf(solid) {
  const bb = solid.boundingBox();
  return bb.max.map((v, k) => v - bb.min[k]);
}

// 右の欄と図面PDFに出す、置き方の案内
function printTips(solid) {
  const out = [];
  if (p.split > 1) out.push('分割した部品は、置き方とサポートをスライサーで確認してください。');
  else if (p.base) out.push('ドーム: 台座を下にして置きます。外側の丸い面の下にサポートが必要になる見込みです。');
  else out.push(`ドーム: ふちを下にして伏せて置きます。${p.standTabs ? '突起が造形台に平らに付きます。' : ''}内側にサポートが必要になる見込みです。`);
  if (p.standTabs) {
    if (p.split === 1) {
      const turned = solid.rotate([0, 0, 22.5]), [x, y] = sizeOf(turned);
      turned.delete();
      out.push(`ドームを22.5度回して突起を斜めに向けると、造形台は約 ${Math.ceil(Math.max(x, y))} mm角で足ります。`);
    }
    const side = Math.ceil((2 * STAND.pegR + STAND.arm * 2) * Math.SQRT1_2);
    out.push(`土台: STLは45度回した向きで出ます。約 ${side} mm角、高さ ${p.standH + STAND.pegH} mmで、立てたまま印刷します。サポートは要らない見込みです。`);
  }
  return out;
}

function update(reframe = false) {
  const g = derive(p), dirs = place(p, g), result = check(p, dirs, g);
  const plan = planSplit(p, dirs, g), pins = pinSpots(p, dirs, plan, g);
  state = { g, dirs, result, plan, pins };
  const notes = [];
  if (plan.crossed.length) notes.push(`分割の面が ${plan.crossed.length}個の穴を通ります(番号 ${plan.crossed.slice(0, 8).map((i) => i + 1).join(', ')}${plan.crossed.length > 8 ? ' ほか' : ''})。`);
  if (pins.thin) notes.push('厚さが5.2 mm未満のため、ピンの穴は開けません。');
  else if (pins.empty) notes.push(`ピンを置けない合わせ目が${pins.empty}か所あります。`);
  if (p.numbers && dirs.length) {
    const miss = labelSpots(p, g, dirs).filter((x) => !x).length;
    if (miss) notes.push(`番号を彫る場所がない穴が${miss}個あります(対応表CSVで確認できます)。`);
  }
  $('nHoles').textContent = `${dirs.length} 個`;
  $('nMax').textContent = `${maxCount(p, g)} 個`;
  $('minWall').textContent = Number.isFinite(result.minWall) ? `${result.minWall.toFixed(2)} mm` : '—';
  $('holeD').textContent = `${(p.d + p.clearance).toFixed(2)} mm`;
  const outD = 2 * Math.sqrt(g.Ro ** 2 - g.zRim ** 2);
  const same = 2 * (g.Ri - g.H);
  $('gapHint').textContent = same >= 2
    ? `支柱の長さは2枚のふちの間隔です。2つの球の中心を一致させるには ${same.toFixed(0)} mm にします。`
    : '支柱の長さは2枚のふちの間隔です。今の深さ(半球)では、球の中心を一致させると間隔が0になり支柱は使えません。深さを浅くすると使えます。';
  // 段が作れない等の寸法エラー時は、直前のプレビューを残す
  if (!invalidStep()) {
    try {
      // 重なった穴があってもプレビューは作る
      const built = buildArray(M, p, dirs, { seg: 24, sphereSeg: 96, numbers: false });
      preview?.delete(); preview = built.solid;
      const [x, y, z] = sizeOf(preview);
      $('size').textContent = `${outD.toFixed(1)} / ${z.toFixed(1)} mm`;
      const volume = preview.volume() / 1000;
      $('volume').textContent = `${volume.toFixed(0)} cm³`;
      $('weight').textContent = `約 ${(volume * 1.24).toFixed(0)} g`;
      let bed = [x, y, z];
      if (p.split > 1) {
        const list = splitSolid(M, preview, plan, pins.pins);
        bed = list.map((q) => sizeOf(q.solid)).reduce((a, b) => a.map((v, k) => Math.max(v, b[k])));
        list.forEach((q) => q.solid.delete());
      }
      $('bed').textContent = bed.map((v) => Math.ceil(v)).join(' × ') + ' mm';
      tips = printTips(preview);
      $('tips').replaceChildren(...tips.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
      viewer.setMarks([...result.bad].map((i) => dirs[i]), g.a * 0.92, g.Ri - 2, g.Ro + 2);
      section();
      if (reframe) frame('iso');
      // 穴の数や配置を変えたら、穴の場所を光らせる
      const key = `${p.layout}|${dirs.length}`;
      if (holesKey && key !== holesKey && !calm() && !$('cut').checked && p.split === 1) viewer.flash(dirs, g.a * 1.15, g.Ri - 0.6);
      holesKey = key;
      refine();
    } catch (e) {
      console.error(e);
      result.ok = false;
      notes.push('プレビューを作れません。寸法を見直してください。');
    }
  }
  logNow();
  say(result.ok ? '干渉なし' : '要修正', result.ok ? 'ok' : 'ng');
  $('messages').replaceChildren(...[...result.errors.map((t) => ['err', t]), ...[...result.warnings, ...notes].map((t) => ['', t])]
    .map(([c, t]) => Object.assign(document.createElement('li'), { className: c, textContent: t })));
  fixList();
  setButtons();
  store();
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// 起動したとき、ドームを下から順に作り上げる
function intro() {
  if (calm() || !preview) return;
  viewer.grow(preview.boundingBox().min[2], preview.boundingBox().max[2], state.g.Ro, 0); // 最初は隠す
  setTimeout(() => {
    clearTimeout(fineTimer);
    fine(); // 途中で止まらないように、先に細かい形を作る
    frame('iso');
    const bb = preview.boundingBox();
    viewer.grow(bb.min[2], bb.max[2], state.g.Ro, 4000);
  }, 120);
}

// 操作が止まったら、画面の形だけを細かく作り直す
function refine() {
  clearTimeout(fineTimer);
  fineTimer = setTimeout(fine, 700);
}
function fine() {
  if (busy || invalidStep()) return;
  try {
    const seg = state.dirs.length > 200 ? 48 : 64;
    const built = buildArray(M, p, state.dirs, { seg, sphereSeg: 192, numbers: false });
    preview?.delete(); preview = built.solid;
    section();
  } catch (e) { console.error(e); /* 作れないときは粗い形のまま */ }
}

function frame(kind) {
  const { g } = state;
  const bb = preview.boundingBox();
  const outR = Math.sqrt(g.Ro ** 2 - g.zRim ** 2) + (p.posts ? 13 : 0);
  const reach = p.standTabs ? Math.max(outR, STAND.pegR + 8) : outR;
  let lo = standShown() ? Math.min(bb.min[2], standZ(p, g)) : bb.min[2], hi = bb.max[2];
  if ($('assembly').checked) hi = 2 * (g.zRim + p.gap / 2) - lo;
  viewer.frame(Math.hypot(reach, (hi - lo) / 2) * 0.95, (hi + lo) / 2, kind);
}

function apply(next, reframe) { p = next; record(); fill(); toggles(); update(reframe); }

async function busyRun(label, fn) {
  busy = true; setButtons(); say(label);
  await new Promise((r) => setTimeout(r, 30));
  try {
    const name = await fn();
    busy = false; setButtons();
    say(`保存しました: ${name}`, 'ok');
  } catch (e) {
    busy = false; setButtons();
    say(`出力に失敗しました: ${e.message}`, 'ng');
  }
}

function save(data, name, type) { download(data, name, type); return name; }

function exportSTL() {
  const [seg, sphereSeg] = QUALITY[p.quality];
  const { solid } = buildArray(M, p, state.dirs, { seg, sphereSeg, numbers: true });
  try {
    if (p.split === 1) return save(toSTL(solid), `${fileBase()}.stl`);
    const list = splitSolid(M, solid, state.plan, state.pins.pins);
    const files = list.map((q, i) => { const data = toSTL(q.solid); q.solid.delete(); return { name: `${fileBase()}_part${i + 1}.stl`, data }; });
    if (state.pins.pins.length) {
      const rods = buildPins(M, state.pins.pins.length);
      files.push({ name: `pins_x${state.pins.pins.length}.stl`, data: toSTL(rods) });
      rods.delete();
    }
    return save(zip(files), `${fileBase()}_split${p.split}.zip`);
  } finally { solid.delete(); }
}

// 設定の比較
const SLOTS = `${KEY}:slots`;
let slots = [];
function renderSlots() {
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  // 右の欄は幅が狭いので、表ではなく1件ずつ縦に並べる
  $('slots').replaceChildren(...slots.map((slot, i) => {
    const li = document.createElement('li');
    li.append(el('b', slot.name),
      el('span', `内径${slot.p.Di}・深さ${slot.p.depth}・${slot.info.holes}穴`),
      el('span', `壁 ${slot.info.wall}・${slot.info.weight}`));
    for (const [text, run] of [['開く', () => apply(sanitize(slot.p), true)], ['削除', () => { slots.splice(i, 1); keepSlots(); }]]) {
      const btn = el('button', text); btn.type = 'button'; btn.addEventListener('click', run); li.append(btn);
    }
    return li;
  }));
}
function keepSlots() {
  try { localStorage.setItem(SLOTS, JSON.stringify(slots)); } catch { /* 保存できない環境では画面内だけで保持 */ }
  renderSlots();
}
function loadSlots() {
  try {
    const data = JSON.parse(localStorage.getItem(SLOTS));
    if (Array.isArray(data)) slots = data.filter((x) => x && x.p && x.info);
  } catch { slots = []; }
  renderSlots();
}

// 実験記録
const LOG = `${KEY}:records`;
let records = [], picked = '';
function logNow() {
  $('logNow').textContent = `今の設定: 穴数 ${state.dirs.length}個 / ${LAYOUTS[p.layout]} / 内径 ${p.Di} mm`;
}
function logSay(text, cls = '') { $('logSay').textContent = text; $('logSay').className = cls; }
function keepRecords(done) {
  try { localStorage.setItem(LOG, JSON.stringify(records)); logSay(done); }
  catch { logSay('この端末に保存できません。閉じる前にCSVで保存してください。', 'ng'); }
  renderLog();
}
function loadRecords() {
  try {
    const data = JSON.parse(localStorage.getItem(LOG));
    if (Array.isArray(data)) records = data.map(clean).filter(Boolean);
  } catch { records = []; }
  renderLog();
}
function renderLog() {
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const none = () => el('li', 'まだ記録がありません。');
  const sum = summary(records).map((g) => {
    const li = document.createElement('li');
    li.append(el('b', `${g.count}個(${LAYOUTS[g.layout]})`), el('span', `${g.total}回中${g.ok}回浮いた${g.unstable ? `(不安定 ${g.unstable}回)` : ''}`));
    if (g.mixed) li.append(el('span', '※寸法の違う記録が混ざっています。'));
    return li;
  });
  const list = records.map((r) => {
    const li = document.createElement('li');
    li.append(el('b', `${RESULTS[r.result]} — ${r.count}個(${LAYOUTS[r.layout]})`),
      el('span', `${r.time.slice(0, 16)} / 内径${r.Di}・深さ${r.depth}`));
    if (r.memo) li.append(el('span', r.memo));
    // 押し間違いを防ぐため、2回押して削除する
    const del = el('button', '削除'); del.type = 'button';
    del.addEventListener('click', () => {
      if (del.dataset.sure) { records = records.filter((x) => x.id !== r.id); keepRecords('削除しました'); }
      else { del.dataset.sure = '1'; del.textContent = 'もう一度押すと削除'; setTimeout(() => { delete del.dataset.sure; del.textContent = '削除'; }, 4000); }
    });
    li.append(del);
    return li;
  });
  $('logSum').replaceChildren(...(sum.length ? sum : [none()]));
  $('logList').replaceChildren(...(list.length ? list : [none()]));
  $('logSave').disabled = !records.length;
}
function pick(result) {
  picked = result;
  for (const b of document.querySelectorAll('[data-result]')) b.setAttribute('aria-pressed', String(b.dataset.result === result));
  $('logAdd').disabled = !result;
}
const two = (n) => String(n).padStart(2, '0');
function stamp(t = new Date()) {
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}:${two(t.getSeconds())}`;
}
function addRecord() {
  const time = stamp();
  records = merge(records, [{ id: `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, time,
    count: state.dirs.length, layout: p.layout, Di: p.Di, depth: p.depth, d: p.d, thick: p.thick, result: picked, memo: $('logMemo').value.trim() }]);
  $('logMemo').value = '';
  pick('');
  keepRecords('記録しました');
}
async function importRecords(file) {
  try {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error('文字の形式が違います。「CSV UTF-8」で保存してください'); }
    const { list, bad } = fromCSV(text), before = records.length;
    records = merge(records, list);
    keepRecords(`${records.length - before}件を読み込みました${list.length - (records.length - before) ? `(登録済み ${list.length - (records.length - before)}件は除外)` : ''}${bad ? `。読めない行が${bad}件ありました` : ''}`);
  } catch (e) {
    logSay(`読み込めません: ${e.message}`, 'ng');
  }
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('theme').textContent = theme === 'dark' ? '明るくする' : '暗くする';
}
function initialTheme() {
  try { const t = localStorage.getItem(`${KEY}:theme`); if (t === 'dark' || t === 'light') return t; } catch { /* 無視 */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

async function main() {
  setTheme(initialTheme());
  M = await Module({ wasmBinary: manifoldWasm });
  M.setup();
  viewer = createViewer($('view'));
  apply(load(), true);
  let open = false;
  try { open = !!localStorage.getItem(`${KEY}:more`); } catch { /* 無視 */ }
  showDetail(open);
  $('more').addEventListener('click', () => showDetail($('detail').hidden));
  $('undo').addEventListener('click', undo);
  form.addEventListener('focusin', (e) => { if (e.target.name && $('detail').contains(e.target)) explain(e.target.name); });
  // iPadのSafariはチェック欄にフォーカスが移らないので、操作でも説明を出す
  form.addEventListener('change', (e) => { if (e.target.name && $('detail').contains(e.target)) explain(e.target.name); });

  const onEdit = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const old = p; p = read(); toggles();
      update(['Di', 'depth', 'base', 'posts', 'standTabs', 'standH'].some((k) => old[k] !== p[k]));
    }, 250);
  };
  form.addEventListener('input', onEdit);
  // 入力を終えたら、範囲外の値を実際に使う値へ戻す
  form.addEventListener('change', () => { clearTimeout(timer); const next = read(); apply(next, ['Di', 'depth', 'standTabs', 'standH'].some((k) => next[k] !== JSON.parse(last)[k])); });
  form.addEventListener('submit', (e) => e.preventDefault());
  // 穴数の − ＋ ボタン(入力して確定したときと同じ扱いにする)
  for (const b of document.querySelectorAll('.stepper')) {
    b.addEventListener('click', () => {
      const el = form.elements.namedItem('count');
      el.value = Math.max(1, Math.round(Number(el.value) || 0) + Number(b.dataset.step));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  // 配置方式のボタン(隠した選択欄に反映して、入力と同じ扱いにする)
  for (const b of document.querySelectorAll('[data-layout]')) {
    b.addEventListener('click', () => {
      const el = form.elements.namedItem('layout');
      el.value = b.dataset.layout;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  $('status').addEventListener('click', () => setDrawer('report', $('report').hidden));
  for (const b of document.querySelectorAll('[data-close]')) {
    b.addEventListener('click', () => (b.dataset.close === 'detail' ? showDetail(false) : setDrawer(b.dataset.close, false)));
  }
  $('logBtn').addEventListener('click', () => { setPop(''); setDrawer('log', $('log').hidden); });
  for (const b of document.querySelectorAll('[data-result]')) b.addEventListener('click', () => { pick(b.dataset.result); logSay(''); });
  $('logAdd').addEventListener('click', addRecord);
  $('logSave').addEventListener('click', () => logSay(`保存しました: ${save(toCSV(records), 'experiment-records.csv', 'text/csv;charset=utf-8')}`));
  $('logLoad').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) await importRecords(file);
    e.target.value = '';
  });
  loadRecords();
  $('viewBtn').addEventListener('click', () => setPop($('section').hidden ? 'section' : ''));
  $('menuBtn').addEventListener('click', () => setPop($('menu').hidden ? 'menu' : ''));
  $('view').addEventListener('pointerdown', () => setPop(''));
  $('menu').addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') setPop(''); });
  $('loadJson').addEventListener('change', () => setPop(''));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') setPop(''); });
  // 下の帯の高さに合わせて、3Dの表示範囲を決める
  const fit = () => document.querySelector('main').style.setProperty('--barh', `${$('bar').offsetHeight + 16}px`);
  new ResizeObserver(fit).observe($('bar'));
  fit();
  intro();
  $('cut').addEventListener('change', () => { section(); if ($('cut').checked) frame('side'); });
  $('cutPos').addEventListener('input', section);
  $('dims').addEventListener('change', section);
  $('standView').addEventListener('change', () => { section(); frame('iso'); });
  $('assembly').addEventListener('change', () => { section(); frame('iso'); });
  $('theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem(`${KEY}:theme`, next); } catch { /* 保存できない環境では無視 */ }
  });
  for (const k of ['side', 'top', 'iso']) $(k).addEventListener('click', () => frame(k));
  $('slotSave').addEventListener('click', () => {
    const name = $('slotName').value.trim() || `案${slots.length + 1}`;
    slots.push({ name, p: { ...p }, info: { holes: state.dirs.length, wall: $('minWall').textContent, weight: $('weight').textContent } });
    $('slotName').value = '';
    keepSlots();
  });
  loadSlots();
  $('reset').addEventListener('click', () => apply({ ...DEFAULTS }, true));
  $('saveJson').addEventListener('click', () => say(`保存しました: ${save(JSON.stringify(p, null, 2), 'array-settings.json', 'application/json')}`, 'ok'));
  $('loadJson').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== 'object' || !('Di' in data)) throw new Error('設定ファイルではありません');
      apply(sanitize(data), true);
    } catch (err) {
      say(`読み込めません: ${err.message}`, 'ng');
    }
    e.target.value = '';
  });
  $('stl').addEventListener('click', () => busyRun('STLを作成中…', exportSTL));
  $('couponBtn').addEventListener('click', () => {
    if (invalidStep()) return say('試験片を作れません: 段の厚さか端子用の穴径を直してください。', 'ng');
    const s = buildCoupon(M, p); say(`保存しました: ${save(toSTL(s), 'fit-test-coupon.stl')}`, 'ok'); s.delete();
  });
  $('standBtn').addEventListener('click', () => {
    // 45度回すと、小さめの造形台にも入る
    const s = buildStand(M, p.standH), turned = s.rotate([0, 0, 45]);
    say(`保存しました: ${save(toSTL(turned), `stand_h${p.standH}.stl`)}`, 'ok');
    turned.delete(); s.delete();
  });
  $('standCoupon').addEventListener('click', () => { const s = buildStandCoupon(M); say(`保存しました: ${save(toSTL(s), 'stand-test-coupon.stl')}`, 'ok'); s.delete(); });
  $('postsBtn').addEventListener('click', () => { const s = buildPosts(M, p); say(`保存しました: ${save(toSTL(s), `posts_${p.gap}mm_x4.stl`)}`, 'ok'); s.delete(); });
  $('pdf').addEventListener('click', () => busyRun('図面を作成中…', async () => {
    const info = [['最小の壁(内側)', $('minWall').textContent], ['外径 / 高さ', $('size').textContent], ['体積', $('volume').textContent], ['重さ(PLA・中まで詰めた場合)', $('weight').textContent], ['必要な造形サイズ', $('bed').textContent]];
    return save(await drawingPDF(M, p, state.dirs, info, tips), `${fileBase()}_drawing.pdf`);
  }));
  $('csv').addEventListener('click', () => {
    const { g, dirs } = state;
    const groups = groupOf(p, dirs);
    const spots = p.numbers ? labelSpots(p, g, dirs) : [];
    const rows = dirs.map((u, i) => [i + 1,
      (Math.acos(Math.min(1, -u[2])) * 180 / Math.PI).toFixed(2),
      ((Math.atan2(u[1], u[0]) * 180 / Math.PI + 360) % 360).toFixed(2),
      ...u.map((c) => (c * g.Ri).toFixed(3)),
      p.numbers ? (spots[i] ? '有' : '無') : '無', groups ? groupName(groups[i]) : '']);
    const face = faceDistance(p, g);
    // 発音面の中心と、音が出る向き(球の中心向きの単位ベクトル)
    const fix = (v) => (v + 0).toFixed(6).replace(/^-(0\.0+)$/, '$1');
    rows.forEach((row, i) => {
      const u = dirs[i];
      row.push(...(face === null ? ['', '', ''] : u.map((c) => fix(c * face))), ...u.map((c) => fix(-c)));
    });
    const head = ['番号', '底からの角度(度)', '方位角(度)', 'X_内面(mm)', 'Y_内面(mm)', 'Z_内面(mm)', '刻印', 'グループ',
      'X_発音面(mm)', 'Y_発音面(mm)', 'Z_発音面(mm)', '向きX', '向きY', '向きZ'];
    say(`保存しました: ${save('\ufeff' + [head, ...rows].map((r) => r.join(',')).join('\r\n'), `${fileBase()}.csv`, 'text/csv')}`, 'ok');
  });
  $('step').addEventListener('click', () => busyRun('STEPを準備中…', () => new Promise((resolve, reject) => {
    worker ??= new Worker(URL.createObjectURL(new Blob([stepWorkerCode], { type: 'text/javascript' })));
    const fail = (msg) => { worker.terminate(); worker = undefined; reject(new Error(msg)); };
    worker.onerror = (e) => fail(e.message || 'CADエンジンを起動できません');
    worker.onmessage = ({ data }) => {
      if (data.progress) $('status').textContent = data.progress;
      else if (data.error) fail(data.error);
      else resolve(save(data.blob, `${fileBase()}.step`));
    };
    worker.postMessage({ p, dirs: state.dirs, wasmUrl: WASM_URL });
  })));
}
main().catch((e) => {
  console.error(e);
  $('status').textContent = `起動できません: ${e.message}`; $('status').className = 'ng';
});
