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
  scene.add(mesh, marks);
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
      const { vertProperties: v, triVerts: t, numProp: n } = solid.getMesh();
      const pos = new Float32Array(t.length * 3);
      for (let i = 0; i < t.length; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = v[t[i] * n + k];
      mesh.geometry.dispose();
      mesh.geometry = new THREE.BufferGeometry();
      mesh.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      mesh.geometry.computeVertexNormals();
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
