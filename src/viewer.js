import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function createViewer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 'ontouchstart' in window ? 1.5 : 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.6));
  const light = new THREE.DirectionalLight(0xffffff, 1.4);
  light.position.set(1, -1, 2);
  camera.add(light); scene.add(camera);
  const material = new THREE.MeshStandardMaterial({ color: 0x8fa6c4, roughness: 0.65, metalness: 0.05 });
  const badMat = new THREE.MeshBasicMaterial({ color: 0xe53935, transparent: true, opacity: 0.75 });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  const marks = new THREE.Group();
  const parts = new THREE.Group(); // 分割表示
  const extra = new THREE.Group(); // 組立表示(2枚目と支柱)
  const dims = new THREE.Group(); // 寸法線
  const groups = new THREE.Group(); // 色分けの円板
  const hl = new THREE.Group(); // 選んでいる項目の強調
  const stand = new THREE.Mesh(new THREE.BufferGeometry(), material.clone()); // 土台の表示
  stand.material.color.set(0xd98b3a); stand.visible = false;
  scene.add(mesh, marks, parts, extra, dims, groups, hl, stand);
  const ghost = material.clone(); ghost.color.set(0xb9a48f);
  const postMat = material.clone(); postMat.color.set(0x6d7480);
  const toGeometry = (solid) => {
    const { vertProperties: v, triVerts: t, numProp: n } = solid.getMesh();
    const pos = new Float32Array(t.length * 3);
    for (let i = 0; i < t.length; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = v[t[i] * n + k];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // 丸い面はなめらかに、35度より鋭い角はくっきり見せる
    return toCreasedNormals(geo, (35 * Math.PI) / 180);
  };
  const empty = (group) => {
    group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); });
    group.clear();
  };
  function disc(text, color) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = color; x.beginPath(); x.arc(64, 64, 64, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.font = 'bold 76px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, 64, 69);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function label(text, at, size) {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    x.font = 'bold 40px system-ui,sans-serif';
    c.width = Math.ceil(x.measureText(text).width) + 24; c.height = 60;
    x.font = 'bold 40px system-ui,sans-serif';
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#111'; x.textBaseline = 'middle'; x.fillText(text, 12, 32);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    s.scale.set((size * c.width) / 60, size, 1); s.position.set(...at); s.renderOrder = 11;
    return s;
  }
  let queued = false;
  const render = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); });
  };
  controls.addEventListener('change', render);
  new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    // 幅が狭くなったら(引き出しを開いたとき等)カメラを引いて、左右が切れないようにする
    const k = Math.min(1, camera.aspect) / Math.min(1, w / h);
    camera.position.sub(controls.target).multiplyScalar(k).add(controls.target);
    camera.aspect = w / h; camera.updateProjectionMatrix(); controls.update(); render();
  }).observe(canvas);
  // 時間に沿った動き。step(0〜1)を呼び、終わったら done
  const tween = (ms, step, done) => {
    let start, stopped = false;
    const tick = (now) => {
      if (stopped) return;
      start ??= now;
      const t = Math.min(1, (now - start) / ms);
      step(t); renderer.render(scene, camera);
      if (t < 1) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
    return () => { stopped = true; done(); };
  };
  let stopGrow, stopFlash;
  let radius = 80, center = new THREE.Vector3();
  return {
    // ドームを下から順に作り上げる。ms が 0 なら全部隠すだけ
    grow(z0, z1, Ro, ms) {
      stopGrow?.(); stopGrow = undefined;
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), z0 - 0.1);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 128), new THREE.MeshBasicMaterial({ color: 0x4fc3ff, transparent: true }));
      material.clippingPlanes = [plane]; material.side = THREE.DoubleSide; material.needsUpdate = true;
      const done = () => {
        material.clippingPlanes = null; material.side = THREE.FrontSide; material.needsUpdate = true;
        scene.remove(ring); ring.geometry.dispose(); ring.material.dispose();
        render();
      };
      if (!ms) { stopGrow = done; render(); return; }
      scene.add(ring);
      stopGrow = tween(ms, (t) => {
        const z = z0 + (z1 - z0) * (1 - (1 - t) ** 2); // 最後はゆっくり
        plane.constant = z;
        const r = Math.sqrt(Math.max(0, Ro * Ro - z * z));
        ring.visible = r > 1; ring.scale.set(r, r, r); ring.position.z = z;
      }, done);
    },
    // 穴の場所を一瞬光らせる
    flash(dirs, rad, dist) {
      stopFlash?.();
      const group = new THREE.Group(), geo = new THREE.CircleGeometry(rad, 24);
      const mat = new THREE.MeshBasicMaterial({ color: 0x4fc3ff, transparent: true, side: THREE.DoubleSide, depthWrite: false });
      for (const u of dirs) {
        const m = new THREE.Mesh(geo, mat), dir = new THREE.Vector3(...u);
        m.position.copy(dir).multiplyScalar(dist);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().negate());
        group.add(m);
      }
      scene.add(group);
      stopFlash = tween(700, (t) => { mat.opacity = 0.95 * (1 - t) ** 1.5; }, () => { scene.remove(group); geo.dispose(); mat.dispose(); render(); });
    },
    setSolid(solid) {
      empty(parts);
      mesh.visible = true;
      mesh.geometry.dispose();
      mesh.geometry = toGeometry(solid);
      render();
    },
    // solid を渡したときだけ形を作り直す。z が null なら隠す
    setStand(solid, z, turn) {
      if (solid) { stand.geometry.dispose(); stand.geometry = toGeometry(solid); }
      stand.visible = z !== null;
      if (z !== null) { stand.position.z = z; stand.rotation.z = turn; }
      render();
    },
    // 分割した部品を少し離して表示する
    setParts(list, gap) {
      empty(parts);
      mesh.visible = false;
      for (const { solid, shift } of list) {
        const m = new THREE.Mesh(toGeometry(solid), material);
        m.position.set(...shift).multiplyScalar(gap);
        parts.add(m);
      }
      render();
    },
    // 同じ形を上下反転して向かい合わせに置く
    setAssembly(on, mid, posts) {
      for (const o of extra.children) if (o.geometry !== mesh.geometry) o.geometry.dispose();
      extra.clear();
      if (on) {
        const twin = new THREE.Mesh(mesh.geometry, ghost);
        twin.scale.z = -1; twin.position.z = 2 * mid;
        extra.add(twin);
        for (const { x, y, z0, z1 } of posts) {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, z1 - z0, 24), postMat);
          rod.rotation.x = Math.PI / 2; rod.position.set(x, y, (z0 + z1) / 2);
          extra.add(rod);
        }
      }
      render();
    },
    setDimensions(lines, size) {
      empty(dims);
      for (const { from, to, text } of lines) {
        const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
        const arrow = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0xe0541e, depthTest: false }));
        arrow.renderOrder = 10;
        const dir = b.clone().sub(a).normalize();
        for (const [at, sign] of [[a, 1], [b, -1]]) {
          const head = new THREE.Mesh(new THREE.ConeGeometry(size * 0.18, size * 0.55, 10), new THREE.MeshBasicMaterial({ color: 0xe0541e, depthTest: false }));
          head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().multiplyScalar(-sign));
          head.position.copy(at).addScaledVector(dir, sign * size * 0.27); head.renderOrder = 10;
          dims.add(head);
        }
        dims.add(arrow, label(text, a.clone().add(b).multiplyScalar(0.5).toArray(), size));
      }
      render();
    },
    setMarks(list, rad, from, to) {
      for (const m of marks.children) m.geometry.dispose();
      marks.clear();
      for (const u of list) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, to - from, 20), badMat);
        const dir = new THREE.Vector3(...u);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        m.position.copy(dir).multiplyScalar((from + to) / 2);
        marks.add(m);
      }
      render();
    },
    showMarks(v) { marks.visible = v; render(); },
    // 穴の内側の口に、グループの色と記号の円板を置く。list: [{u, g}]
    setGroups(list, rad, dist, styles) {
      empty(groups);
      const mats = styles.map(({ name, color }) => new THREE.MeshBasicMaterial({ map: disc(name, color), transparent: true, side: THREE.DoubleSide }));
      const geo = new THREE.CircleGeometry(rad, 24);
      for (const { u, g, shift } of list) {
        const m = new THREE.Mesh(geo, mats[g]);
        const dir = new THREE.Vector3(...u);
        m.position.copy(dir).multiplyScalar(dist);
        if (shift) m.position.add(new THREE.Vector3(...shift));
        // 文字の上がふち側を向くようにする
        const n = dir.clone().negate();
        let up = new THREE.Vector3(0, 0, 1).addScaledVector(n, -n.z);
        if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
        up.normalize();
        m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(n), up, n));
        groups.add(m);
      }
      render();
    },
    // 選んでいる寸法を太い線・輪・面で強調する
    highlight({ lines = [], rings = [], planes = [] } = {}, thick = 0.8) {
      empty(hl);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffb000, depthTest: false, transparent: true, opacity: 0.95 });
      const add = (m) => { m.renderOrder = 9; hl.add(m); };
      for (const [from, to] of lines) {
        const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), d = b.clone().sub(a);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(thick, thick, d.length(), 10), mat);
        rod.position.copy(a).addScaledVector(d, 0.5);
        rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
        add(rod);
        for (const p of [a, b]) { const ball = new THREE.Mesh(new THREE.SphereGeometry(thick * 2, 12, 8), mat); ball.position.copy(p); add(ball); }
      }
      for (const { at, normal, r } of rings) {
        const m = new THREE.Mesh(new THREE.TorusGeometry(r, thick * 0.6, 6, 32), mat);
        m.position.set(...at);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...normal).normalize());
        add(m);
      }
      for (const { normal, size, z } of planes) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color: 0xffb000, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...normal));
        m.position.set(0, 0, z);
        add(m);
      }
      render();
    },
    showGroups(v) { groups.visible = v; render(); },
    frame(r, cz, kind = 'iso') {
      radius = r; center.set(0, 0, cz);
      const dir = { iso: [0.55, -1, 0.95], top: [0, -0.001, 1], side: [0, -1, 0.001] }[kind];
      const dist = radius / Math.sin((camera.fov * Math.PI) / 360) * 1.05 / Math.min(1, camera.aspect || 1);
      camera.position.set(...dir).normalize().multiplyScalar(dist).add(center);
      controls.target.copy(center); controls.update(); render();
    },
  };
}
