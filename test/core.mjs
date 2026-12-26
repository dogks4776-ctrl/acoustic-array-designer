import fs from 'fs';
import assert from 'assert/strict';
import Module from 'manifold-3d';
import init from 'replicad-opencascadejs';
import * as r from 'replicad';
import { DEFAULTS, derive, place, check, maxCount, minAngle, sanitize } from '../src/layout.js';
import { buildArray, buildCoupon, buildPosts, toSTL, labelSpots, tieSpots } from '../src/geometry.js';
import { planSplit, pinSpots, splitSolid, buildPins } from '../src/split.js';
import { baseSpec } from '../src/spec.js';
import { zip } from '../src/zip.js';
import { groupOf } from '../src/groups.js';
import { pdf } from '../src/pdf.js';
import { buildStepShape, stepBlob } from '../src/step.js';

fs.mkdirSync('dist', { recursive: true });
const M = await Module(); M.setup();
const oc = await init({ wasmBinary: fs.readFileSync('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
r.setOC(oc);

// 配置と干渉判定
for (const layout of ['rings', 'fibonacci', 'hex']) for (const Di of [80, 120, 200]) for (const depth of [Di / 2, Di / 4]) {
  const p = sanitize({ ...DEFAULTS, layout, Di, depth, count: 600 });
  const max = maxCount(p);
  const q = { ...p, count: max }, dirs = place(q);
  const c = check(q, dirs);
  assert.equal(dirs.length, max, `${layout} ${Di} count`);
  assert.ok(!c.errors.some((e) => e.includes('穴の干渉') || e.includes('ふち')), `${layout} ${Di} ${depth} ${c.errors}`);
  console.log('layout', layout, Di, depth, 'max', max, 'minWall', c.minWall.toFixed(2), c.errors.join('/'));
}
{ // わざと重ねる
  const p = sanitize({ ...DEFAULTS, layout: 'fibonacci', count: 300 });
  const dirs = place(p); assert.ok(minAngle(dirs) < derive(p).thetaMin);
  assert.ok(!check(p, dirs).ok);
}
assert.equal(sanitize({ d: 'abc', count: 1e9, layout: 'x' }).count, 600);

// 立体: 既定値と全部入り
const cases = {
  default: {}, extras: { base: true, posts: true }, through: { hole: 'through', count: 40, numbers: false },
  shallow: { depth: 30, layout: 'hex', base: true, posts: true }, full: { count: 143 },
};
for (const [name, over] of Object.entries(cases)) {
  const p = sanitize({ ...DEFAULTS, ...over });
  p.count = Math.min(p.count, maxCount(p));
  const dirs = place(p), g = derive(p), c = check(p, dirs);
  assert.ok(c.ok, name + c.errors);
  let t = performance.now();
  const { solid, spots } = buildArray(M, p, dirs, { seg: 64, sphereSeg: 256, numbers: true });
  const stlMs = performance.now() - t;
  assert.equal(solid.status(), 'NoError');
  const parts = solid.decompose().length;
  const bb = solid.boundingBox();
  const plain = buildArray(M, p, dirs, { seg: 64, sphereSeg: 256 }).solid;
  t = performance.now();
  const shape = buildStepShape(p, dirs);
  const blob = stepBlob(shape);
  const stepMs = performance.now() - t;
  const back = await r.importSTEP(blob);
  const vol = r.measureVolume(back);
  const solids = [...r.iterTopo(back.wrapped, 'solid')].length;
  const valid = new oc.BRepCheck_Analyzer(back.wrapped, true, false).IsValid?.() ?? 'n/a';
  console.log(name, 'holes', dirs.length, 'STL', stlMs.toFixed(0), 'ms parts', parts, 'labels', spots.filter(Boolean).length, '/', spots.length,
    '| STEP', stepMs.toFixed(0), 'ms solids', solids, 'valid', valid, '| vol mesh', plain.volume().toFixed(0), 'step', vol.toFixed(0),
    '| bbox', bb.min.map((v) => v.toFixed(1)), bb.max.map((v) => v.toFixed(1)));
  assert.equal(parts, 1, name + ' STL parts');
  assert.ok(Math.abs(vol - plain.volume()) / vol < 0.005, name + ' volume');
  if (!over.base && !over.posts) assert.ok(Math.abs(bb.max[0] - Math.sqrt(g.Ro ** 2 - g.zRim ** 2)) < 0.05, 'diameter');
  fs.writeFileSync(`dist/test_${name}.stl`, Buffer.from(toSTL(solid)));
}
assert.equal(buildCoupon(M, DEFAULTS).decompose().length, 1);
assert.equal(buildPosts(M, DEFAULTS).decompose().length, 4);
// 回帰: 小さいドームでも「最大数」はエラーにならない
for (const Di of [40, 50, 60]) for (const layout of ['rings', 'fibonacci', 'hex']) {
  const p = sanitize({ ...DEFAULTS, Di, thick: 3, pocket: 2, layout }); p.count = maxCount(p);
  assert.ok(check(p, place(p)).ok, `maxCount ${Di} ${layout} ${check(p, place(p)).errors}`);
}
// 回帰: 台座の柱の下に番号を彫らない
for (const count of [60, 143]) {
  const p = sanitize({ ...DEFAULTS, base: true, count }), g = derive(p), b = baseSpec(p, g);
  for (const s of labelSpots(p, g, place(p)).filter(Boolean)) {
    const r = Math.hypot(s.c[0], s.c[1]) * g.Ro;
    assert.ok(r >= b.rb || r <= b.rb - b.tube, 'label under stand ' + s.text);
  }
}
// 分割・ピン・輪
for (const layout of ['rings', 'fibonacci', 'hex']) for (const split of [2, 4]) for (const extras of [false, true]) for (const count of [60, 143]) {
  const p = sanitize({ ...DEFAULTS, layout, split, ties: true, base: extras, posts: extras, count });
  p.count = Math.min(p.count, maxCount(p));
  const dirs = place(p), g = derive(p), plan = planSplit(p, dirs, g), pins = pinSpots(p, dirs, plan, g);
  const { solid, ties } = buildArray(M, p, dirs, { seg: 32, sphereSeg: 96, numbers: true });
  assert.equal(solid.decompose().length, 1, 'ties must be attached');
  const list = splitSolid(M, solid, plan, pins.pins);
  const pieces = list.map((q) => q.solid.decompose().length);
  const sum = list.reduce((t, q) => t + q.solid.volume(), 0);
  assert.equal(list.length, split);
  assert.ok(list.every((q) => q.solid.status() === 'NoError' && q.solid.volume() > 100));
  assert.ok(pieces.every((n) => n === 1), 'detached piece ' + pieces);
  assert.equal(plan.crossed.length, 0, 'split plane crosses holes');
  // ピン穴で減る体積は穴の円柱分とほぼ同じ(スピーカー穴と重ならない)
  const lost = solid.volume() - sum, expect = pins.pins.length * Math.PI * 1.6 ** 2 * 10;
  assert.ok(Math.abs(lost - expect) <= expect * 0.03 + 1, `pin volume ${lost} ${expect}`);
  console.log('split', layout, split, extras ? 'extras' : 'plain', 'n', dirs.length, 'crossed', plan.crossed.length, 'pins', pins.pins.length, 'empty', pins.empty, 'ties', ties, 'pieces', pieces.join('/'));
  for (const q of list) q.solid.delete();
}
{ // 輪は穴にかからない
  const p = sanitize({ ...DEFAULTS, ties: true }), g = derive(p), dirs = place(p);
  for (const t of tieSpots(p, g, dirs, labelSpots(p, g, dirs))) for (const u of dirs) assert.ok(Math.acos(u[0]*t.c[0]+u[1]*t.c[1]+u[2]*t.c[2]) * g.Ro > 4.9 + p.wire / 2);
  assert.equal(buildPins(M, 4).decompose().length, 4);
  fs.writeFileSync('dist/t.zip', Buffer.from(await zip([{ name: 'a.stl', data: toSTL(buildPins(M, 2)) }, { name: 'b.txt', data: new TextEncoder().encode('x') }]).arrayBuffer()));
}
// 分割の面はどの穴も通らない。分割しないときは中央に穴がある
for (const layout of ['rings', 'fibonacci', 'hex']) for (const split of [2, 4]) for (const Di of [40, 80, 120, 200]) for (const count of [1, 7, 60, 143, 600]) {
  const p = sanitize({ ...DEFAULTS, layout, split, Di, depth: Di / 2, count });
  p.count = Math.min(p.count, Math.max(1, maxCount(p)));
  const dirs = place(p);
  assert.ok(check(p, dirs).ok, `${layout} ${split} ${Di} ${count} ${check(p, dirs).errors}`);
  assert.equal(dirs.length, p.count);
  assert.equal(planSplit(p, dirs).crossed.length, 0);
}
assert.ok(place(sanitize(DEFAULTS))[0][2] === -1);
// 色分け: 全部の穴にグループが付き、空のグループがない
for (const groupMode of ['height', 'azimuth', 'number']) for (const layout of ['rings', 'fibonacci', 'hex']) for (const groups of [2, 4, 8]) {
  const p = sanitize({ ...DEFAULTS, layout, groupMode, groups }), dirs = place(p), list = groupOf(p, dirs);
  assert.equal(list.length, dirs.length);
  assert.ok(list.every((g) => g >= 0 && g < groups));
  if (groupMode !== 'height' || layout !== 'rings') assert.equal(new Set(list).size, groups, `${groupMode} ${layout} ${groups}`);
}
{ const bytes = Buffer.from(await pdf([{ jpeg: new Uint8Array([1, 2, 3]), w: 1, h: 1 }]).arrayBuffer()).toString('latin1');
  const xref = Number(bytes.match(/startxref\n(\d+)/)[1]);
  assert.ok(bytes.startsWith('%PDF') && bytes.slice(xref, xref + 4) === 'xref'); }
console.log('ALL OK');
