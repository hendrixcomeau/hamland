/** Model turntable for iterating on the hamster's look: http://localhost:5173/preview.html
 *  Params: ?cheeks=1  ?act=eat|groom|dig|alert|sleep|glide|drink  ?held=seed|strawberry|cricket|dandelion  ?preset=panda  ?acc=scarf */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import '../creatures/Creatures';
import { makeButterfly, makeCricket, makeLadybug, makeRat } from '../creatures/models';
import { DEFAULT_APPEARANCE, PRESETS, type Accessory } from '../game/Appearance';
import { HamsterModel, IDLE_STATE, type Activity } from '../game/HamsterModel';
import type { HeldKind } from '../game/Items';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a3f44);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;

const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.01, 50);
camera.position.set(0.75, 0.45, 0.9);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.17, 0.05);
controls.update();

const sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
sun.position.set(1, 2, 1.5);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1 });
scene.add(sun);

const floor = new THREE.Mesh(new THREE.CircleGeometry(2, 48), new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const params = new URLSearchParams(location.search);
const preset = PRESETS[params.get('preset') ?? 'golden'] ?? PRESETS.golden;
const hamster = new HamsterModel({ ...DEFAULT_APPEARANCE, ...preset.look, accessories: params.get('acc') ? [params.get('acc') as Accessory] : [] });
scene.add(hamster.root);
// ?creature=rat|cricket|ladybug|butterfly — show a creature next to the hamster for scale
const creature = params.get('creature');
if (creature) {
  const c = creature === 'rat' ? makeRat().root : creature === 'cricket' ? makeCricket().root : creature === 'ladybug' ? makeLadybug(7).root : makeButterfly('monarch').root;
  c.position.set(creature === 'rat' ? -0.75 : -0.35, creature === 'butterfly' ? 0.25 : 0, 0.15);
  c.rotation.y = 0.9;
  scene.add(c);
  camera.position.set(0.4, 0.55, 1.5);
  controls.target.set(-0.3, 0.15, 0.1);
  controls.update();
}
if (params.has('rot')) hamster.root.rotation.y = Number(params.get('rot'));

const timer = new THREE.Timer();
renderer.setAnimationLoop((t) => {
  timer.update(t);
  const dt = Math.min(0.05, timer.getDelta());
  hamster.update(dt, {
    ...IDLE_STATE,
    cheekFill: Number(params.get('cheeks') ?? 0),
    activity: (params.get('act') as Activity) ?? 'idle',
    held: (params.get('held') as HeldKind) ?? null,
    eatProgress: 0.2,
  });
  renderer.render(scene, camera);
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
(window as unknown as { h: HamsterModel }).h = hamster;
