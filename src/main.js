import Module from 'manifold-3d';
import manifoldWasm from 'manifold-3d/manifold.wasm';
import stepWorkerCode from 'virtual:step-worker';
import { DEFAULTS, sanitize, derive, place, check, maxCount } from './layout.js';
import { buildArray, buildCoupon, buildPosts, labelSpots, toSTL } from './geometry.js';
import { createViewer } from './viewer.js';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/replicad-opencascadejs@1.2.1/dist/replicad_single.wasm';
const KEY = 'acoustic-array-designer:v1';
const $ = (id) => document.getElementById(id);
const form = $('form');
let p = { ...DEFAULTS }, state, preview, M, viewer, timer, worker, busy = false;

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
}

function section() {
  if (!preview) return;
  const on = $('cut').checked, { g } = state;
  const y = (Number($('cutPos').value) / 100) * g.Ro;
  $('cutOut').textContent = Math.abs(y) < 0.05 ? '中央' : `${y.toFixed(1)} mm`;
  $('cutPos').disabled = !on;
  if (on) {
    const cut = preview.trimByPlane([0, 1, 0], y);
    viewer.setSolid(cut); cut.delete();
  } else viewer.setSolid(preview);
  viewer.showMarks(!on);
}

function update(reframe = false) {
  const g = derive(p), dirs = place(p, g), result = check(p, dirs, g);
  const max = maxCount(p, g);
  state = { g, dirs, result };
  $('status').textContent = result.ok ? '干渉なし' : '要修正';
  $('status').className = result.ok ? 'ok' : 'ng';
  $('nHoles').textContent = `${dirs.length} 個`;
  $('nMax').textContent = `${max} 個`;
  $('minWall').textContent = Number.isFinite(result.minWall) ? `${result.minWall.toFixed(2)} mm` : '—';
  $('holeD').textContent = `${(p.d + p.clearance).toFixed(2)} mm`;
  const outD = 2 * Math.sqrt(g.Ro ** 2 - g.zRim ** 2);
  $('gapHint').textContent = `2つの球の中心が重なる長さは ${(2 * (g.Ri - g.H)).toFixed(0)} mm です(深さが半径と同じなら0)。`;
  $('messages').replaceChildren(...[...result.errors.map((t) => ['err', t]), ...result.warnings.map((t) => ['', t])]
    .map(([c, t]) => Object.assign(document.createElement('li'), { className: c, textContent: t })));
  // 段が作れない等の寸法エラー時は、直前のプレビューを残す
  const buildable = !(p.hole === 'step' && (p.thick - p.pocket < 0.8 - 1e-9 || p.wire > p.d + p.clearance - 0.8 + 1e-9));
  if (buildable) {
    try {
      // 重なった穴があってもプレビューは作る
      const built = buildArray(M, p, dirs, { seg: 24, sphereSeg: 96, numbers: false }).solid;
      preview?.delete(); preview = built;
      const bb = preview.boundingBox();
      $('size').textContent = `${outD.toFixed(1)} / ${(bb.max[2] - bb.min[2]).toFixed(1)} mm`;
      viewer.setMarks([...result.bad].map((i) => dirs[i]), g.a * 0.92, g.Ri - 2, g.Ro + 2);
      section();
      if (reframe) viewer.frame(Math.hypot(outD / 2, (bb.max[2] - bb.min[2]) / 2) * 0.95, (bb.max[2] + bb.min[2]) / 2);
    } catch (e) {
      console.error(e);
      result.ok = false;
      $('status').textContent = 'プレビューを作れません'; $('status').className = 'ng';
    }
  }
  setButtons();
  store();
}

function apply(next, reframe) { p = next; fill(); toggles(); update(reframe); }

async function busyRun(label, fn) {
  busy = true; setButtons();
  $('status').textContent = label; $('status').className = '';
  await new Promise((r) => setTimeout(r, 30));
  try { await fn(); busy = false; update(); }
  catch (e) {
    busy = false; update();
    $('status').textContent = `出力に失敗しました: ${e.message}`; $('status').className = 'ng';
  }
}

async function main() {
  M = await Module({ wasmBinary: manifoldWasm });
  M.setup();
  viewer = createViewer($('view'));
  apply(load(), true);

  const onEdit = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const old = p; p = read(); toggles();
      update(['Di', 'depth', 'base', 'posts'].some((k) => old[k] !== p[k]));
    }, 250);
  };
  form.addEventListener('input', onEdit);
  // 入力を終えたら、範囲外の値を実際に使う値へ戻す
  form.addEventListener('change', () => { clearTimeout(timer); const old = p; apply(read(), old.Di !== p.Di); });
  form.addEventListener('submit', (e) => e.preventDefault());
  $('cut').addEventListener('change', () => { section(); if ($('cut').checked) view('side'); });
  $('cutPos').addEventListener('input', section);
  const view = (kind) => {
    const bb = preview.boundingBox();
    const outR = Math.sqrt(state.g.Ro ** 2 - state.g.zRim ** 2);
    viewer.frame(Math.hypot(outR, (bb.max[2] - bb.min[2]) / 2) * 0.95, (bb.max[2] + bb.min[2]) / 2, kind);
  };
  for (const k of ['side', 'top', 'iso']) $(k).addEventListener('click', () => view(k));
  $('reset').addEventListener('click', () => apply({ ...DEFAULTS }, true));
  $('saveJson').addEventListener('click', () => download(JSON.stringify(p, null, 2), 'array-settings.json', 'application/json'));
  $('loadJson').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== 'object' || !('Di' in data)) throw new Error('設定ファイルではありません');
      apply(sanitize(data), true);
    } catch (err) {
      $('status').textContent = `読み込めません: ${err.message}`; $('status').className = 'ng';
    }
    e.target.value = '';
  });
  $('stl').addEventListener('click', () => busyRun('STLを作成中…', () => {
    const { solid } = buildArray(M, p, state.dirs, { seg: 64, sphereSeg: 256, numbers: true });
    download(toSTL(solid), `${fileBase()}.stl`);
    solid.delete();
  }));
  $('couponBtn').addEventListener('click', () => {
    if (p.hole === 'step' && (p.thick - p.pocket < 0.8 || p.wire > p.d + p.clearance - 0.8)) return;
    const s = buildCoupon(M, p); download(toSTL(s), 'fit-test-coupon.stl'); s.delete();
  });
  $('postsBtn').addEventListener('click', () => { const s = buildPosts(M, p); download(toSTL(s), `posts_${p.gap}mm_x4.stl`); s.delete(); });
  $('csv').addEventListener('click', () => {
    const { g, dirs } = state;
    const spots = p.numbers ? labelSpots(p, g, dirs) : [];
    const rows = dirs.map((u, i) => [i + 1,
      (Math.acos(Math.min(1, -u[2])) * 180 / Math.PI).toFixed(2),
      ((Math.atan2(u[1], u[0]) * 180 / Math.PI + 360) % 360).toFixed(2),
      ...u.map((c) => (c * g.Ri).toFixed(3)),
      p.numbers ? (spots[i] ? '有' : '無') : '無']);
    const head = ['番号', '底からの角度(度)', '方位角(度)', 'X_内面(mm)', 'Y_内面(mm)', 'Z_内面(mm)', '刻印'];
    download('\ufeff' + [head, ...rows].map((r) => r.join(',')).join('\r\n'), `${fileBase()}.csv`, 'text/csv');
  });
  $('step').addEventListener('click', () => busyRun('STEPを準備中…', () => new Promise((resolve, reject) => {
    worker ??= new Worker(URL.createObjectURL(new Blob([stepWorkerCode], { type: 'text/javascript' })));
    const fail = (msg) => { worker.terminate(); worker = undefined; reject(new Error(msg)); };
    worker.onerror = (e) => fail(e.message || 'CADエンジンを起動できません');
    worker.onmessage = ({ data }) => {
      if (data.progress) $('status').textContent = data.progress;
      else if (data.error) fail(data.error);
      else { download(data.blob, `${fileBase()}.step`); resolve(); }
    };
    worker.postMessage({ p, dirs: state.dirs, wasmUrl: WASM_URL });
  })));
}
main().catch((e) => {
  console.error(e);
  $('status').textContent = `起動できません: ${e.message}`; $('status').className = 'ng';
});
