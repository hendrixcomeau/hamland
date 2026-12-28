import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeAcorn, makeFootWeaponMesh, makeHarness } from '../combat/FootWeapons';
import { BallModel } from '../combat/BallModel';
import { FOOT_IDS } from '../combat/weapons';
import { Explosions } from '../vfx/Explosions';
import { Particles } from '../game/Particles';
import type { World } from '../world/World';

/** Dev turntable for weapon models: /weapons-preview.html (?ball=1 for the Battle Ball). */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2f36);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
sun.position.set(2, 4, 3);
sun.castShadow = true;
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.01, 50);
const controls = new OrbitControls(camera, renderer.domElement);
const params = new URLSearchParams(location.search);
const items: THREE.Object3D[] = [];
let vfx: Explosions | null = null;
let particles: Particles | null = null;
if (params.get('vfx')) {
  particles = new Particles(scene);
  vfx = new Explosions(scene, { groundAt: () => 0 } as unknown as World, particles);
  scene.background = new THREE.Color(0x8fb4d8);
  camera.position.set(0, 1.6, 6);
  controls.target.set(0, 1, 0);
  const t = Number(params.get('t') ?? 'NaN');
  const kind = params.get('vfx');
  const fire = () => {
    if (kind === 'shatter') vfx!.shatter(new THREE.Vector3(0, 0.3, 0), 'wood', 1);
    else if (kind === 'burst') vfx!.burst(new THREE.Vector3(0, 0.4, 0), new THREE.Color(0xffb020), 1.5);
    else vfx!.explosion(new THREE.Vector3(0, 0.3, 0), 2.6);
  };
  fire();
  if (Number.isFinite(t)) {
    for (let i = 0; i < Math.round(t * 60); i++) { vfx.update(1 / 60, camera); particles.update(1 / 60, camera, innerHeight, 1); }
    vfx.update = () => {};
    particles.update = () => {};
  } else setInterval(fire, 3500);
} else if (params.get('ball')) {
  const b = new BallModel();
  b.update(0.016, { center: new THREE.Vector3(0, 0.6, 0), roll: new THREE.Quaternion(), aimYaw: 0.5, aimPitch: [0.1, 0.1], heat: 0, deploy: 1 });
  scene.add(b.root);
  camera.position.set(1.8, 1.2, 2.2);
  controls.target.set(0, 0.6, 0);
} else {
  FOOT_IDS.forEach((id, i) => {
    const g = new THREE.Group();
    g.add(makeFootWeaponMesh(id));
    g.position.set((i - 2) * 0.42, 0, 0);
    scene.add(g);
    items.push(g);
  });
  const h = makeHarness();
  h.position.set(0, 0, 0.45);
  scene.add(h);
  const a = makeAcorn();
  a.position.set(0, 0.1, -0.35);
  a.scale.setScalar(2);
  scene.add(a);
  camera.position.set(0.9, 0.7, 1.5);
  controls.target.set(0, 0.06, 0);
}
const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const yaw = Number(params.get('rot') ?? 'NaN');
renderer.setAnimationLoop((t) => {
  for (const it of items) it.rotation.y = Number.isFinite(yaw) ? yaw : t / 2500;
  vfx?.update(1 / 60, camera);
  particles?.update(1 / 60, camera, innerHeight, 1);
  controls.update();
  renderer.render(scene, camera);
});
(window as unknown as { cam: THREE.Camera; ctl: OrbitControls }).cam = camera;
(window as unknown as { ctl: OrbitControls }).ctl = controls;
