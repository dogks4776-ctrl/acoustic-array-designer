// 実験記録。入力された結果を残すだけで、浮く確率の計算や駆動制御はしない
export const RESULTS = { ok: '浮いた', unstable: '不安定', no: '浮かない' };
export const LAYOUTS = { rings: 'リング', fibonacci: 'らせん', hex: '六角', tinylev: 'TinyLev' };
const COLUMNS = [['id', '記録ID'], ['time', '日時'], ['count', '穴数'], ['layout', '配置方式'],
  ['Di', '内径mm'], ['depth', '深さmm'], ['d', 'スピーカー直径mm'], ['thick', '厚さmm'], ['result', '結果'], ['memo', 'メモ']];
const NUMBERS = ['count', 'Di', 'depth', 'd', 'thick'];
export const MEMO_MAX = 200;

const keyOf = (table, label) => Object.keys(table).find((k) => table[k] === label);
// 表計算ソフトが式とみなす書き出しは、先頭に ' を足して文字にする
const guard = (s) => (/^[=+\-@\t\r']/.test(s) ? `'${s}` : s);
const unguard = (s) => (/^'[=+\-@\t\r']/.test(s) ? s.slice(1) : s);
const cell = (s) => (/[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

export function toCSV(list) {
  const rows = list.map((r) => COLUMNS.map(([k]) => {
    if (k === 'layout') return LAYOUTS[r.layout];
    if (k === 'result') return RESULTS[r.result];
    return k === 'memo' ? guard(r.memo) : String(r[k]);
  }));
  return '\ufeff' + [COLUMNS.map((c) => c[1]), ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

function split(text) {
  const rows = [];
  let row = [], v = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') v += c;
      else if (text[i + 1] === '"') { v += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && v === '') quoted = true;
    else if (c === ',') { row.push(v); v = ''; }
    else if (c === '\n') { row.push(v); rows.push(row); row = []; v = ''; }
    else if (c !== '\r') v += c;
  }
  if (v !== '' || row.length) { row.push(v); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}

// 1件分を確かめる。使えないものは null
export function clean(r) {
  if (!r || typeof r.id !== 'string' || !r.id || !(r.layout in LAYOUTS) || !(r.result in RESULTS)) return null;
  const out = { id: r.id, time: String(r.time ?? ''), layout: r.layout, result: r.result, memo: String(r.memo ?? '').slice(0, MEMO_MAX) };
  for (const k of NUMBERS) {
    out[k] = r[k] === '' ? NaN : Number(r[k]);
    if (!Number.isFinite(out[k])) return null;
  }
  return out;
}

export function fromCSV(text) {
  const [head, ...rows] = split(text.replace(/^\ufeff/, ''));
  const at = COLUMNS.map(([, label]) => head?.indexOf(label) ?? -1);
  if (at.some((i) => i < 0)) throw new Error('このアプリで保存した記録のCSVではありません');
  const list = [];
  let bad = 0;
  for (const row of rows) {
    const r = Object.fromEntries(COLUMNS.map(([k], j) => [k, row[at[j]] ?? '']));
    r.layout = keyOf(LAYOUTS, r.layout);
    r.result = keyOf(RESULTS, r.result);
    r.memo = unguard(r.memo);
    const ok = clean(r);
    if (ok) list.push(ok); else bad++;
  }
  return { list, bad };
}

// 同じ記録IDは二重に入れない。新しい順に並べる
export function merge(current, added) {
  const ids = new Set(current.map((r) => r.id)), out = [...current];
  for (const r of added) if (!ids.has(r.id)) { ids.add(r.id); out.push(r); }
  return out.sort((a, b) => b.time.localeCompare(a.time));
}

// 穴数と配置方式の組ごとに、何回中何回浮いたか
export function summary(list) {
  const groups = new Map();
  for (const r of list) {
    const key = `${r.layout}|${r.count}`;
    const g = groups.get(key) ?? { layout: r.layout, count: r.count, total: 0, ok: 0, unstable: 0, sizes: new Set() };
    g.total++;
    if (r.result !== 'no') g[r.result]++;
    g.sizes.add([r.Di, r.depth, r.d, r.thick].join('/'));
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.count - b.count || a.layout.localeCompare(b.layout))
    .map(({ sizes, ...g }) => ({ ...g, mixed: sizes.size > 1 }));
}
