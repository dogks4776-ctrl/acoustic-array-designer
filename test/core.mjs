import fs from 'fs';
import assert from 'assert/strict';
import Module from 'manifold-3d';
import init from 'replicad-opencascadejs';
import * as r from 'replicad';
import { DEFAULTS, derive, place, check, maxCount, minAngle, sanitize } from '../src/layout.js';
import { buildArray, buildCoupon, buildStand, buildStandCoupon, buildPosts, toSTL, labelSpots } from '../src/geometry.js';
import { planSplit, pinSpots, splitSolid, buildPins, PIN } from '../src/split.js';
import { baseSpec, chamferOf, faceDistance, RIB, STAND, tabSpec } from '../src/spec.js';
import { zip } from '../src/zip.js';
import { groupOf } from '../src/groups.js';
import { pdf } from '../src/pdf.js';
import { buildStepShape, buildStepParts, stepBlob } from '../src/step.js';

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
for (const over of [{}, { ribs: false }, { hole: 'through' }, { chamfer: 0 }]) assert.equal(buildCoupon(M, sanitize(over)).decompose().length, 1, 'coupon');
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
// 分割・ピン
for (const layout of ['rings', 'fibonacci', 'hex']) for (const split of [2, 4]) for (const extras of [false, true]) for (const count of [60, 143]) {
  const p = sanitize({ ...DEFAULTS, layout, split, base: extras, posts: extras, count });
  p.count = Math.min(p.count, maxCount(p));
  const dirs = place(p), g = derive(p), plan = planSplit(p, dirs, g), pins = pinSpots(p, dirs, plan, g);
  const { solid } = buildArray(M, p, dirs, { seg: 32, sphereSeg: 96, numbers: true });
  assert.equal(solid.decompose().length, 1, 'must be one solid');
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
  console.log('split', layout, split, extras ? 'extras' : 'plain', 'n', dirs.length, 'crossed', plan.crossed.length, 'pins', pins.pins.length, 'empty', pins.empty, 'pieces', pieces.join('/'));
  for (const q of list) q.solid.delete();
}
{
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
// 突起・面取り・段の実寸を、出力する形から測る
const probe = (solid, at) => {
  const cube = M.Manifold.cube([0.04, 0.04, 0.04], true), put = cube.translate(at), hit = solid.intersect(put);
  const v = hit.volume(); cube.delete(); put.delete(); hit.delete();
  return v > 3e-5;
};
const probeStep = (shape, at) => {
  const box = r.makeBox(at.map((v) => v - 0.02), at.map((v) => v + 0.02));
  return r.measureVolume(shape.clone().intersect(box)) > 3e-5;
};
// 穴の座標系(軸方向 t、半径 rad、角度 deg)→ 全体の座標
const toWorld = (u, t, rad, deg) => {
  const phi = Math.PI - Math.acos(-u[2]), psi = Math.atan2(u[1], u[0]), th = (deg * Math.PI) / 180 - psi;
  const x = rad * Math.cos(th), y = rad * Math.sin(th), z = t;
  const x1 = x * Math.cos(phi) + z * Math.sin(phi), z1 = -x * Math.sin(phi) + z * Math.cos(phi);
  return [x1 * Math.cos(psi) - y * Math.sin(psi), x1 * Math.sin(psi) + y * Math.cos(psi), z1];
};
{
  const p = sanitize(DEFAULTS), g = derive(p), dirs = place(p);
  const { solid } = buildArray(M, p, dirs, { seg: 256, sphereSeg: 640 });
  const shape = buildStepShape(p, dirs);
  const holeAt = (t) => {
    const s = solid.slice(-t);
    const loop = s.toPolygons().find((q) => q.every(([x, y]) => Math.hypot(x, y) < g.a + 1));
    s.delete();
    const radii = loop.map(([x, y]) => Math.hypot(x, y));
    return [Math.min(...radii), Math.max(...radii)];
  };
  const [ribR, holeR] = holeAt(g.Ri + p.pocket - 1);
  const surface = Math.sqrt(g.Ri ** 2 - g.a ** 2), c = chamferOf(p);
  const mouth = holeAt(surface + 0.05)[1];
  console.log('rib inscribed d', (2 * ribR).toFixed(3), 'hole d', (2 * holeR).toFixed(3), 'chamfer', c.toFixed(2), 'mouth r', mouth.toFixed(3));
  assert.ok(Math.abs(2 * ribR - (p.d - p.fit)) < 0.02);
  assert.ok(Math.abs(2 * holeR - (p.d + p.clearance)) < 0.02);
  assert.ok(Math.abs(mouth - (g.a + c - 0.05)) < 0.02);
  // STLとSTEPで突起の向きがそろっているか、段の位置が正しいか
  const inRib = (g.a + (p.d - p.fit) / 2) / 2, ledge = g.Ri + p.pocket, ledgeR = (p.wire / 2 + (p.d - p.fit) / 2) / 2;
  for (const i of [0, 7, 23, 41, 59]) {
    const u = dirs[i];
    for (let k = 0; k < RIB.count; k++) {
      for (const [at, want, what] of [
        [toWorld(u, ledge - 1, inRib, k * 120), true, 'rib'], [toWorld(u, ledge - 1, inRib, k * 120 + 60), false, 'gap'],
      ]) {
        assert.equal(probe(solid, at), want, `STL ${what} hole ${i + 1}`);
        assert.equal(probeStep(shape, at), want, `STEP ${what} hole ${i + 1}`);
      }
    }
    assert.ok(probe(solid, toWorld(u, ledge + 0.05, ledgeR, 60)) && !probe(solid, toWorld(u, ledge - 0.05, ledgeR, 60)), 'ledge ' + i);
  }
  assert.ok(Math.abs(faceDistance(p, g) - (ledge - p.bodyH)) < 1e-9);
  assert.equal(faceDistance(sanitize({ hole: 'through' }), g), null);
}
// STEP: 分割・ピン・番号を含めても、部品の数と体積がSTLと合う
for (const over of [{ split: 2 }, { split: 4, stepNumbers: true, count: 30 }, { wall: 0.4, chamfer: 1.5, count: 100 }, { wall: 0.2, count: 143 }, { Di: 60, thick: 6, d: 9.9 }, { Di: 200, depth: 100, count: 100 }, { Di: 160, depth: 80, count: 60, ribs: false }, { Di: 300, depth: 150, count: 40 }, { Di: 200, depth: 100, count: 100, layout: 'hex' }]) {
  const p = sanitize({ ...DEFAULTS, ...over });
  p.count = Math.min(p.count, maxCount(p));
  const dirs = place(p), g = derive(p), plan = planSplit(p, dirs, g), pins = pinSpots(p, dirs, plan, g);
  const { solid } = buildArray(M, p, dirs, { seg: 64, sphereSeg: 256, numbers: p.stepNumbers });
  const list = p.split > 1 ? splitSolid(M, solid, plan, pins.pins) : [{ solid }];
  const mesh = list.reduce((t, q) => t + q.solid.volume(), 0) + pins.pins.length * Math.PI * 1.5 ** 2 * PIN.length;
  const parts = buildStepParts(p, dirs);
  const back = await r.importSTEP(stepBlob(parts));
  const solids = [...r.iterTopo(back.wrapped, 'solid')].length, vol = r.measureVolume(back);
  console.log('step parts', JSON.stringify(over), 'solids', solids, 'mesh', mesh.toFixed(0), 'step', vol.toFixed(0));
  assert.equal(solids, p.split + pins.pins.length);
  assert.ok(Math.abs(vol - mesh) / mesh < 0.002, 'step volume');
}
// 間隔の自動調整、6・12・18個の並び、土台と突起
{
  const far = (p) => Math.max(...place(p).map((u) => (Math.acos(Math.min(1, -u[2])) * 180) / Math.PI));
  for (const n of [2, 7, 24]) assert.ok(Math.abs(far(sanitize({ count: n })) - 41.2) < 0.5, 'auto spread');
  assert.ok(far(sanitize({ count: 7, autoGap: false })) < 30);
  assert.equal(far(sanitize({ count: 60 })), far(sanitize({ count: 60, autoGap: false })));
  const tiny = sanitize({ layout: 'tinylev' }), dirs = place(tiny);
  assert.equal(dirs.length, 36);
  assert.ok(check(tiny, dirs).ok, 'tinylev ok');
  const stand = buildStand(M), bb = stand.boundingBox();
  assert.equal(stand.decompose().length, 1);
  assert.ok(Math.abs(bb.max[0] - bb.min[0] - 2 * (STAND.pegR + STAND.arm / 2)) < 0.01 && Math.abs(bb.max[2] - 100 - STAND.pegH) < 0.01);
  for (const [Di, split] of [[50, 1], [80, 4], [120, 2], [160, 1], [160, 4]]) {
    const p = sanitize({ Di, depth: Di / 2, split, count: 20, standTabs: true, posts: true }), g = derive(p), list = place(p);
    assert.ok(check(p, list).ok, `stand check ${Di}`);
    const { solid } = buildArray(M, p, list, { seg: 32, sphereSeg: 128 }), t = tabSpec(p, g);
    assert.equal(solid.decompose().length, 1);
    // 土台に載せた位置で、重なりがないこと(円柱と穴の位置が合っていること)
    const put = solid.rotate([0, 0, -t.azimuths[0]]).translate([0, 0, p.standH + t.h - g.zRim]);
    assert.ok(put.intersect(stand).volume() < 0.01, `stand overlap ${Di}`);
    assert.ok(solid.volume() > buildArray(M, { ...p, standTabs: false }, list, { seg: 32, sphereSeg: 128 }).solid.volume());
    const shape = buildStepShape(p, list);
    assert.ok(Math.abs(r.measureVolume(shape) - solid.volume()) / solid.volume() < 0.004, `stand step ${Di}`);
  }
  assert.ok(!check(sanitize({ Di: 200, depth: 60, standTabs: true }), []).ok);
  // 高さと穴の直径を変えた場合
  for (const [standH, pegHole] of [[60, 8.2], [200, 8.8]]) {
    const p = sanitize({ standH, pegHole, standTabs: true }), g = derive(p), t = tabSpec(p, g);
    assert.equal(t.hole, pegHole);
    const { solid } = buildArray(M, p, place(p), { seg: 32, sphereSeg: 128 });
    const put = solid.rotate([0, 0, -t.azimuths[0]]).translate([0, 0, standH + t.h - g.zRim]);
    const overlap = put.intersect(buildStand(M, standH)).volume();
    // 低い土台(60 mm)はドームが底の板に当たるので、警告かエラーになる
    if (t.clearance > 0) assert.ok(overlap < 0.01, `stand overlap h${standH}`);
    else assert.ok(!check(p, place(p)).ok, 'low stand must be rejected');
  }
  assert.equal(sanitize({ pegHole: 7 }).pegHole, 8.4);
  const coupon = buildStandCoupon(M), c = coupon.boundingBox();
  assert.equal(coupon.decompose().length, 2);
  assert.ok(c.max[0] - c.min[0] < 80 && Math.abs(c.min[2]) < 0.01);
  const turned = buildStand(M).rotate([0, 0, 45]).boundingBox();
  console.log('stand footprint turned', (turned.max[0] - turned.min[0]).toFixed(1));
}
console.log('ALL OK');
