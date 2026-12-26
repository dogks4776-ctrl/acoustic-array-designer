import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function createViewer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 'ontouchstart' in window ? 1.5 : 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.6));
  const light = new THREE.DirectionalLight(0xffffff, 1.4);
  light.position.set(1, -1, 2);
  camera.add(light); scene.add(camera);
  const material = new THREE.MeshStandardMaterial({ color: 0x8fa6c4, roughness: 0.65, metalness: 0.05, flatShading: true });
  const badMat = new THREE.MeshBasicMaterial({ color: 0xe53935, transparent: true, opacity: 0.75 });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  const marks = new THREE.Group();
  const parts = new THREE.Group(); // 分割表示
  const extra = new THREE.Group(); // 組立表示(2枚目と支柱)
  const dims = new THREE.Group(); // 寸法線
  scene.add(mesh, marks, parts, extra, dims);
  const ghost = material.clone(); ghost.color.set(0xb9a48f);
  const postMat = material.clone(); postMat.color.set(0x6d7480);
  const toGeometry = (solid) => {
    const { vertProperties: v, triVerts: t, numProp: n } = solid.getMesh();
    const pos = new Float32Array(t.length * 3);
    for (let i = 0; i < t.length; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = v[t[i] * n + k];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  };
  const empty = (group) => {
    group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); });
    group.clear();
  };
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
    camera.aspect = w / h; camera.updateProjectionMatrix(); render();
  }).observe(canvas);
  let radius = 80, center = new THREE.Vector3();
  return {
    setSolid(solid) {
      empty(parts);
      mesh.visible = true;
      mesh.geometry.dispose();
      mesh.geometry = toGeometry(solid);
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
    frame(r, cz, kind = 'iso') {
      radius = r; center.set(0, 0, cz);
      const dir = { iso: [0.55, -1, 0.95], top: [0, -0.001, 1], side: [0, -1, 0.001] }[kind];
      const dist = radius / Math.sin((camera.fov * Math.PI) / 360) * 1.05 / Math.min(1, camera.aspect || 1);
      camera.position.set(...dir).normalize().multiplyScalar(dist).add(center);
      controls.target.copy(center); controls.update(); render();
    },
  };
}
