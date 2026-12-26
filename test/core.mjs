import fs from 'fs';
import assert from 'assert/strict';
import Module from 'manifold-3d';
import init from 'replicad-opencascadejs';
import * as r from 'replicad';
import { DEFAULTS, derive, place, check, maxCount, minAngle, sanitize } from '../src/layout.js';
import { buildArray, buildCoupon, buildPosts, toSTL } from '../src/geometry.js';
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
console.log('ALL OK');
