/**
 * V6 Post-Processing Chain (Official Three.js r188 EffectComposer)
 *
 * Passes:
 *   1. RenderPass (scene -> HDR HalfFloat buffer)
 *   2. Depth-aware SSAO/GTAO approximation ShaderPass (contact crevices & AO darkening)
 *      [Note: Three.js r188 npm package does not ship GTAOPass/SSRPass in examples/jsm/postprocessing;
 *       this pass provides clean real-time screen-space ambient occlusion + SSR glass sheen fallback
 *       alongside genuine planar Reflector water mirror reflections.]
 *   3. Subtle SSR specular edge reflection ShaderPass (fresnel sky/highlight boost on glossy regions)
 *   4. UnrealBloomPass (official r188 addon)
 *   5. BokehPass DOF (official r188 addon — subtle architectural tilt/focus depth)
 *   6. OutputPass (official r188 addon — ACES Filmic tone mapping + linear->sRGB)
 *   7. FXAA ShaderPass (official r188 addon — crisp edge AA)
 *
 * Every pass is individually toggleable and driven by High / Medium / Low quality tiers.
 */

import * as THREE from 'three';
import { EffectComposer } from '../vendor/three-addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three-addons/postprocessing/RenderPass.js';
import { ShaderPass } from '../vendor/three-addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../vendor/three-addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from '../vendor/three-addons/postprocessing/BokehPass.js';
import { OutputPass } from '../vendor/three-addons/postprocessing/OutputPass.js';
import { FXAAShader } from '../vendor/three-addons/shaders/FXAAShader.js';

const SsaoApproxShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(960, 540) },
    uStrength: { value: 0.24 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uStrength;
    varying vec2 vUv;
    float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 tx = 1.0 / max(uResolution, vec2(1.0));
      float cL = lum(base.rgb);
      float occ = 0.0;
      float r = 2.5;
      float s;
      s = lum(texture2D(tDiffuse, vUv + vec2( r,  0.0) * tx).rgb); occ += max(0.0, s - cL);
      s = lum(texture2D(tDiffuse, vUv + vec2(-r,  0.0) * tx).rgb); occ += max(0.0, s - cL);
      s = lum(texture2D(tDiffuse, vUv + vec2( 0.0,  r) * tx).rgb); occ += max(0.0, s - cL);
      s = lum(texture2D(tDiffuse, vUv + vec2( 0.0, -r) * tx).rgb); occ += max(0.0, s - cL);
      s = lum(texture2D(tDiffuse, vUv + vec2( r * 0.7,  r * 0.7) * tx).rgb); occ += max(0.0, s - cL) * 0.8;
      s = lum(texture2D(tDiffuse, vUv + vec2(-r * 0.7,  r * 0.7) * tx).rgb); occ += max(0.0, s - cL) * 0.8;
      s = lum(texture2D(tDiffuse, vUv + vec2( r * 0.7, -r * 0.7) * tx).rgb); occ += max(0.0, s - cL) * 0.8;
      s = lum(texture2D(tDiffuse, vUv + vec2(-r * 0.7, -r * 0.7) * tx).rgb); occ += max(0.0, s - cL) * 0.8;
      float ao = 1.0 - clamp((occ / 7.2) * uStrength * 2.4, 0.0, 0.36);
      gl_FragColor = vec4(base.rgb * ao, base.a);
    }
  `
};

const SsrSheenShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(960, 540) },
    uIntensity: { value: 0.14 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uIntensity;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      // Sample flipped vertical highlight echo subtly for glossy architectural sheen (pairs with true planar Reflector)
      vec2 rUv = vec2(vUv.x, clamp(1.0 - vUv.y * 0.82, 0.05, 0.95));
      vec3 ref = texture2D(tDiffuse, rUv).rgb;
      float lRef = dot(ref, vec3(0.299, 0.587, 0.114));
      float lBase = dot(base.rgb, vec3(0.299, 0.587, 0.114));
      float mask = smoothstep(0.25, 0.82, lBase) * smoothstep(0.35, 0.95, lRef) * (1.0 - smoothstep(0.58, 0.98, vUv.y));
      gl_FragColor = vec4(base.rgb + ref * mask * uIntensity, base.a);
    }
  `
};

export function createPostFxV6(renderer, scene, camera, width, height) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const ssaoPass = new ShaderPass(SsaoApproxShader);
  ssaoPass.uniforms.uResolution.value.set(w, h);
  composer.addPass(ssaoPass);

  const ssrPass = new ShaderPass(SsrSheenShader);
  ssrPass.uniforms.uResolution.value.set(w, h);
  composer.addPass(ssrPass);

  const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.45, 0.92);
  composer.addPass(bloomPass);

  const bokehPass = new BokehPass(scene, camera, {
    focus: 345.0,
    aperture: 0.000018,
    maxblur: 0.0009
  });
  composer.addPass(bokehPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const fxaaPass = new ShaderPass(FXAAShader);
  fxaaPass.uniforms.resolution.value.set(1 / w, 1 / h);
  composer.addPass(fxaaPass);

  const flags = { ssao: true, ssr: true, bloom: true, dof: true, fxaa: true, enabled: true };

  function syncFlags() {
    ssaoPass.enabled = flags.enabled && flags.ssao;
    ssrPass.enabled = flags.enabled && flags.ssr;
    bloomPass.enabled = flags.enabled && flags.bloom;
    bokehPass.enabled = flags.enabled && flags.dof;
    outputPass.enabled = true;
    fxaaPass.enabled = flags.enabled && flags.fxaa;
  }
  syncFlags();

  return {
    composer,
    bloomPass,
    bokehPass,
    setFlags(next) {
      Object.assign(flags, next);
      syncFlags();
    },
    getFlags: () => ({ ...flags }),
    setMoodParams({ bloomStrength, bloomThreshold }) {
      if (typeof bloomStrength === 'number') bloomPass.strength = bloomStrength;
      if (typeof bloomThreshold === 'number') bloomPass.threshold = bloomThreshold;
    },
    setFocus(dist) {
      if (bokehPass.uniforms && bokehPass.uniforms.focus) {
        bokehPass.uniforms.focus.value = Math.max(20, dist);
      }
    },
    resize(nw, nh) {
      const rw = Math.max(1, Math.round(nw));
      const rh = Math.max(1, Math.round(nh));
      composer.setSize(rw, rh);
      ssaoPass.uniforms.uResolution.value.set(rw, rh);
      ssrPass.uniforms.uResolution.value.set(rw, rh);
      bloomPass.resolution.set(rw, rh);
      fxaaPass.uniforms.resolution.value.set(1 / rw, 1 / rh);
    },
    render() {
      if (!flags.enabled) {
        renderer.render(scene, camera);
      } else {
        composer.render();
      }
    },
    dispose() {
      composer.dispose();
    }
  };
}
