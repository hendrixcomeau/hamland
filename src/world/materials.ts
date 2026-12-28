import * as THREE from 'three';
import { groundTextures } from '../render/textures';

/** Uniforms shared by animated world materials (updated once per frame by World). */
export const worldUniforms = {
  uTime: { value: 0 },
  uPlayer: { value: new THREE.Vector3() },
  uGrassFade: { value: new THREE.Vector2(26, 40) }, // start/end distance where grass shrinks away
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
};

let terrainMat: THREE.MeshStandardMaterial | null = null;

/**
 * Terrain: blends grass-soil / dirt / sand by per-vertex weights and rock by slope,
 * sampling each texture at two scales to hide tiling, with blended normal maps.
 */
export function terrainMaterial(): THREE.MeshStandardMaterial {
  if (terrainMat) return terrainMat;
  const t = groundTextures();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      tGrass: { value: t.grass }, tGrassN: { value: t.grassN },
      tDirt: { value: t.dirt }, tDirtN: { value: t.dirtN },
      tSand: { value: t.sand }, tSandN: { value: t.sandN },
      tRock: { value: t.rock }, tRockN: { value: t.rockN },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 splat;
        attribute float occl;
        varying float vOccl;
        varying vec3 vSplat;
        varying vec3 vWPos;
        varying vec3 vWNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSplat = splat;
        vOccl = occl;
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vWNormal = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tGrass, tGrassN, tDirt, tDirtN, tSand, tSandN, tRock, tRockN;
        varying vec3 vSplat;
        varying float vOccl;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        vec4 terrainW() {
          float rock = smoothstep(0.8, 0.55, normalize(vWNormal).y);
          vec4 w = vec4(vSplat * (1.0 - rock), rock);
          return w / max(1e-4, w.x + w.y + w.z + w.w);
        }
        vec3 tri(sampler2D tex, float scale) {
          vec2 uv = vWPos.xz / scale;
          return mix(texture2D(tex, uv).rgb, texture2D(tex, uv * 0.23 + 0.31).rgb, 0.35);
        }`)
      .replace('#include <map_fragment>', `
        vec4 tw = terrainW();
        vec3 albedo = tri(tGrass, 5.0) * tw.x + tri(tDirt, 4.0) * tw.y + tri(tSand, 3.0) * tw.z + tri(tRock, 6.0) * tw.w;
        float macro = texture2D(tGrass, vWPos.xz / 97.0).g;
        diffuseColor.rgb *= albedo * mix(0.8, 1.2, macro) * mix(1.0, 0.55, vOccl);
        {
          // The Shadowlands: ashen, violet-grey ground
          float sh = smoothstep(29990.0, 30010.0, vWPos.z);
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(0.62, 0.48, 0.78), sh);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 nT = (texture2D(tGrassN, vWPos.xz / 5.0).xyz * 2.0 - 1.0) * tw.x
                  + (texture2D(tDirtN, vWPos.xz / 4.0).xyz * 2.0 - 1.0) * tw.y
                  + (texture2D(tSandN, vWPos.xz / 3.0).xyz * 2.0 - 1.0) * tw.z
                  + (texture2D(tRockN, vWPos.xz / 6.0).xyz * 2.0 - 1.0) * tw.w;
          vec3 N = normalize(vWNormal);
          vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
          vec3 B = cross(N, T);
          vec3 nW = normalize(T * nT.x * 0.55 + B * -nT.y * 0.55 + N * nT.z);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`);
  };
  mat.customProgramCacheKey = () => 'terrain-v3';
  terrainMat = mat;
  return mat;
}

let grassMat: THREE.MeshStandardMaterial | null = null;
let bladeGeo: THREE.BufferGeometry | null = null;

/** A single tapered, slightly curved blade (height 1, width 1 — scaled per instance). */
export function grassBladeGeometry(): THREE.BufferGeometry {
  if (bladeGeo) return bladeGeo;
  // Three vertices per row (left edge, midrib, right edge): the folded midrib gives
  // each blade two facets that catch light differently, so it reads as a solid leaf.
  const segs = 5;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s < segs; s++) {
    const t = s / segs;
    const w = 0.5 * (1 - Math.pow(t, 1.3));
    const z = t * t * 0.38;
    const fold = w * 0.45;
    const shade = 0.3 + 0.7 * t;
    pos.push(-w, t, z, 0, t, z - fold, w, t, z);
    col.push(shade, shade, shade, shade * 1.08, shade * 1.08, shade * 1.08, shade, shade, shade);
  }
  pos.push(0, 1, 0.38);
  col.push(1, 1, 1);
  for (let s = 0; s < segs - 1; s++) {
    const a = s * 3, b = a + 3;
    idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
  const tip = segs * 3, l = (segs - 1) * 3;
  idx.push(l, tip, l + 1, l + 1, tip, l + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Soften: bias normals upward so blades blend with the ground in bulk
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) {
    const v = new THREE.Vector3(n.getX(i), Math.abs(n.getY(i)) + 0.45, n.getZ(i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  bladeGeo = g;
  return g;
}

/** Instanced grass: wind sway, bends away from the hamster, shrinks into the ground with distance. */
export function grassMaterial(): THREE.MeshStandardMaterial {
  if (grassMat) return grassMat;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, envMapIntensity: 0.35 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, worldUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform vec3 uPlayer;
        uniform vec2 uGrassFade;
        varying vec3 vGrassW;
        varying float vGrassH;`)
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          vec3 root = instanceMatrix[3].xyz;
          float bladeH = length(instanceMatrix[1].xyz);
          float dist = distance(root.xz, cameraPosition.xz);
          float fade = 1.0 - smoothstep(uGrassFade.x, uGrassFade.y, dist);
          mvPosition.y *= fade;
          mvPosition = instanceMatrix * mvPosition;
          float hf = position.y;
          float gust = sin(uTime * 0.6 + root.x * 0.05) * 0.5 + 0.5;
          float sway = sin(uTime * 1.9 + root.x * 0.37 + root.z * 0.23) * 0.6 + sin(uTime * 3.3 + root.z * 0.71) * 0.25;
          mvPosition.xz += vec2(0.9, 0.4) * (sway + gust * 0.8) * hf * hf * bladeH * 0.18;
          vec2 d = root.xz - uPlayer.xz;
          float pd = length(d);
          float push = (1.0 - smoothstep(0.15, 1.0, pd)) * step(abs(root.y - uPlayer.y), 1.5);
          mvPosition.xz += (d / max(pd, 1e-3)) * push * hf * bladeH * 0.85;
          mvPosition.y -= push * hf * hf * bladeH * 0.55;
        #endif
        vGrassW = mvPosition.xyz;
        vGrassH = position.y;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uPlayer;
        varying vec3 vGrassW;
        varying float vGrassH;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        {
          // See-through grass: blades between the camera and the hamster (and right in
          // front of the lens) dissolve with a screen-space dither so they never block the view.
          vec3 ca = cameraPosition;
          vec3 cb = uPlayer + vec3(0.0, 0.22, 0.0);
          vec3 ab = cb - ca;
          float t = clamp(dot(vGrassW - ca, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
          float dl = distance(vGrassW, ca + ab * t);
          float onRay = (1.0 - smoothstep(0.3, 0.85, dl)) * (1.0 - smoothstep(0.85, 1.0, t));
          float nearCam = 1.0 - smoothstep(0.7, 1.6, distance(vGrassW, ca));
          float hide = max(onRay * 0.9, nearCam);
          float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (hide > dither) discard;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // Shadowlands grass: withered, purple-black
          float sh = smoothstep(29990.0, 30010.0, vGrassW.z);
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(0.7, 0.4, 0.95), sh);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // Light shining through the blade when looking toward the sun
          vec3 viewDir = normalize(vGrassW - cameraPosition);
          float back = pow(max(dot(viewDir, uSunDir), 0.0), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * (0.03 + back * 0.6 * vGrassH) * uSunColor * vec3(0.9, 1.1, 0.55);
        }`);
  };
  mat.customProgramCacheKey = () => 'grass-v4';
  grassMat = mat;
  return mat;
}
