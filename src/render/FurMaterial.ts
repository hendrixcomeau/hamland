import * as THREE from 'three';

/**
 * Shell-texture fur. A mesh is drawn N times, each shell pushed further along
 * the normal; a 3D strand hash discards fragments so shells form tapered hairs.
 *
 * Coat color is computed in the shader from a per-vertex `coat` attribute
 * (x = white/belly mask, y = saddle mask, z = face mask) plus uniforms, so a
 * single cached geometry can wear any color/pattern without rebuilding.
 */
export interface FurUniforms {
  uFur: { value: THREE.Color };
  uBelly: { value: THREE.Color };
  uPatch: { value: THREE.Color };
  /** 0 solid, 1 banded, 2 pied, 3 dorsal stripe, 4 agouti */
  uPattern: { value: number };
  uFurScale: { value: number };
  uDensity: { value: number };
  uGlow: { value: number };
  uGlowColor: { value: THREE.Color };
}

export const PATTERN_INDEX = { solid: 0, banded: 1, pied: 2, stripe: 3, agouti: 4 } as const;

export function createFurUniforms(): FurUniforms {
  return {
    uFur: { value: new THREE.Color(0xc9853f) },
    uBelly: { value: new THREE.Color(0xf4e9d8) },
    uPatch: { value: new THREE.Color(0x8a5428) },
    uPattern: { value: 0 },
    uFurScale: { value: 1 },
    uDensity: { value: 190 },
    uGlow: { value: 0 },
    uGlowColor: { value: new THREE.Color(0.25, 1.0, 0.8) },
  };
}

export function makeFurMaterial(shell: number, u: FurUniforms): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.9,
    sheen: 0.6,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0xffe2bc),
    alphaToCoverage: shell > 0,
  });
  const uShell = { value: shell };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uShell });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float furLen;
        attribute vec3 coat;
        uniform float uShell;
        uniform float uFurScale;
        varying vec3 vFurP;
        varying vec3 vCoat;
        varying float vFurH;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFurP = position;
        vCoat = coat;
        vFurH = uShell;
        float fl = furLen * uFurScale * uShell;
        transformed += normal * fl;
        float droop = 0.45 + (uFurScale - 1.0) * 0.6;
        transformed.y -= fl * uShell * droop;
        transformed.z -= fl * uShell * 0.35;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uShell, uDensity, uPattern, uGlow;
        uniform vec3 uFur, uBelly, uPatch, uGlowColor;
        varying vec3 vFurP;
        varying vec3 vCoat;
        varying float vFurH;
        float furHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float vnoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(furHash(i), furHash(i + vec3(1,0,0)), f.x), mix(furHash(i + vec3(0,1,0)), furHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(furHash(i + vec3(0,0,1)), furHash(i + vec3(1,0,1)), f.x), mix(furHash(i + vec3(0,1,1)), furHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 base = mix(uFur, mix(uFur, uPatch, 0.65), vCoat.y);
          float white = vCoat.x;
          if (uPattern > 0.5 && uPattern < 1.5) {
            float band = 1.0 - smoothstep(0.055, 0.085, abs(vFurP.z + 0.04));
            white = max(white, band * (1.0 - vCoat.z));
          } else if (uPattern > 1.5 && uPattern < 2.5) {
            // Panda/pied: dark head cap, a saddle over the back, plus a few random spots
            float n = vnoise(vFurP * 6.0 + 3.1) * 0.75 + vnoise(vFurP * 17.0) * 0.25;
            float cap = smoothstep(0.26, 0.32, vFurP.y) * smoothstep(0.1, 0.16, vFurP.z);
            float saddle = smoothstep(0.22, 0.3, vFurP.y + n * 0.06) * (1.0 - smoothstep(0.02, 0.1, abs(vFurP.z + 0.1) - 0.06));
            base = mix(base, uPatch, max(max(cap, saddle), smoothstep(0.58, 0.63, n)));
          } else if (uPattern > 2.5 && uPattern < 3.5) {
            float stripe = (1.0 - smoothstep(0.012, 0.03, abs(vFurP.x))) * smoothstep(0.26, 0.33, vFurP.y) * step(vFurP.z, 0.2);
            base = mix(base, uPatch, stripe);
          }
          vec3 coatCol = mix(base, uBelly, white);
          if (uPattern > 3.5) coatCol = mix(coatCol, uPatch * 0.55, smoothstep(0.55, 1.0, vFurH) * (1.0 - white));
          diffuseColor.rgb *= coatCol;

          vec3 q = vFurP * uDensity;
          vec3 cell = floor(q);
          float r1 = furHash(cell);
          float r2 = furHash(cell + 17.0);
          vec3 f = fract(q) - 0.5 + (vec3(r1, r2, furHash(cell + 31.0)) - 0.5) * 0.35;
          float strandH = mix(0.55, 1.0, r1);
          if (vFurH > 0.0) {
            if (vFurH > strandH) discard;
            float rad = 0.66 * (1.0 - vFurH / strandH) + 0.06;
            float a = 1.0 - smoothstep(rad - 0.14, rad, length(f));
            if (a < 0.02) discard;
            diffuseColor.a = a;
          }
          diffuseColor.rgb *= mix(0.4, 1.0, pow(vFurH, 0.7)) * mix(0.86, 1.12, r2);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uGlowColor * uGlow * (0.4 + 0.6 * vFurH);`);
  };
  mat.customProgramCacheKey = () => 'fur-shell-v3';
  return mat;
}
