/** The Backrooms mode's monsters, one at a time: http://localhost:5173/monsters.html?k=hollow&view=face */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { entityModel } from '../creatures/Entities';
import type { EntityKind } from '../world/Depths';

const q = new URLSearchParams(location.search);
const kind = (q.get('k') ?? 'hollow') as EntityKind;
const view = q.get('view') ?? 'full';
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14120e);
scene.fog = new THREE.FogExp2(0x14120e, 0.04);
scene.add(new THREE.HemisphereLight(0xfff2d0, 0x2a2010, 1.2));
const key = new THREE.SpotLight(0xfff0c8, 80, 30, 0.7, 0.5, 1.5);
key.position.set(2, 6, 5);
key.castShadow = true;
scene.add(key);
const rim = new THREE.PointLight(0x8aa0ff, 8, 10);
rim.position.set(-2, 2.5, -2);
scene.add(rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 48), new THREE.MeshStandardMaterial({ color: 0x5a4e34, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const m = entityModel(kind);
scene.add(m.root);
const H = m.height;
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.01, 200);
const controls = new OrbitControls(camera, renderer.domElement);
const headY = kind === 'crawler' ? 0.8 : kind === 'runner' ? 1.25 : kind === 'specimen' ? 2.1 : kind === 'monitor' ? 2.9 : kind === 'drowned' ? 2.0 : H * 0.96;
const headZ = kind === 'runner' ? 1.1 : kind === 'crawler' ? 0.7 : kind === 'drowned' ? 0.5 : 0;
if (view === 'face') { controls.target.set(0, headY, headZ); camera.position.set(0.35, headY + 0.05, headZ + (kind === 'tall' ? 3 : 1.2)); }
else { controls.target.set(0, H * 0.5, 0); camera.position.set(H * 0.55, H * 0.6, H * 1.15 + 1.5); }
controls.update();
key.target.position.set(0, H * 0.5, 0);
scene.add(key.target);
document.getElementById('l')!.textContent = `${kind} · ${view}`;
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  m.animate(clock.getElapsedTime());
  renderer.render(scene, camera);
});
