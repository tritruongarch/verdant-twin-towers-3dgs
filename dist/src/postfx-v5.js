/**
 * Phase 6 — Single-Pass PostFX Compositor (ACES Filmic + Bloom + Vignette + FXAA)
 * Clean toggle modes: 'full' (High), 'lite' (Medium: ACES + vignette + FXAA), 'off' (Low / Raw).
 */

import * as THREE from 'three';

const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const POST_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform vec2 uInvRes;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uVignette;
uniform float uFxaa;

varying vec2 vUv;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 sampleFxaa(vec2 uv) {
  vec3 rgbM = texture2D(tColor, uv).rgb;
  if (uFxaa < 0.5) return rgbM;
  vec3 rgbNW = texture2D(tColor, uv + vec2(-1.0, -1.0) * uInvRes).rgb;
  vec3 rgbNE = texture2D(tColor, uv + vec2( 1.0, -1.0) * uInvRes).rgb;
  vec3 rgbSW = texture2D(tColor, uv + vec2(-1.0,  1.0) * uInvRes).rgb;
  vec3 rgbSE = texture2D(tColor, uv + vec2( 1.0,  1.0) * uInvRes).rgb;

  float lM = luma(rgbM);
  float lNW = luma(rgbNW), lNE = luma(rgbNE), lSW = luma(rgbSW), lSE = luma(rgbSE);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));

  vec2 dir;
  dir.x = -((lNW + lNE) - (lSW + lSE));
  dir.y =  ((lNW + lSW) - (lNE + lSE));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  float rcpMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpMin, vec2(-6.0), vec2(6.0)) * uInvRes;

  vec3 rgbA = 0.5 * (texture2D(tColor, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tColor, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (texture2D(tColor, uv + dir * -0.5).rgb + texture2D(tColor, uv + dir * 0.5).rgb);
  float lB = luma(rgbB);
  return (lB < lMin || lB > lMax) ? rgbA : rgbB;
}

vec3 acesFilm(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 col = sampleFxaa(vUv);

  // Energy-conserving bright-pass halo bloom (8-tap radial)
  if (uBloomStrength > 0.001) {
    vec3 bloom = vec3(0.0);
    vec2 o1 = uInvRes * 3.5;
    vec2 o2 = uInvRes * 8.0;
    vec3 s;
    s = texture2D(tColor, vUv + vec2( o1.x,  0.0)).rgb; bloom += max(s - 0.92, 0.0);
    s = texture2D(tColor, vUv + vec2(-o1.x,  0.0)).rgb; bloom += max(s - 0.92, 0.0);
    s = texture2D(tColor, vUv + vec2( 0.0,  o1.y)).rgb; bloom += max(s - 0.92, 0.0);
    s = texture2D(tColor, vUv + vec2( 0.0, -o1.y)).rgb; bloom += max(s - 0.92, 0.0);
    s = texture2D(tColor, vUv + vec2( o2.x,  o2.y)).rgb; bloom += max(s - 0.92, 0.0) * 0.6;
    s = texture2D(tColor, vUv + vec2(-o2.x,  o2.y)).rgb; bloom += max(s - 0.92, 0.0) * 0.6;
    s = texture2D(tColor, vUv + vec2( o2.x, -o2.y)).rgb; bloom += max(s - 0.92, 0.0) * 0.6;
    s = texture2D(tColor, vUv + vec2(-o2.x, -o2.y)).rgb; bloom += max(s - 0.92, 0.0) * 0.6;
    col += (bloom / 6.4) * uBloomStrength;
  }

  col = acesFilm(col * uExposure);

  // Subtle optical vignette
  vec2 dc = vUv - 0.5;
  float vig = 1.0 - dot(dc, dc) * uVignette;
  col *= clamp(vig, 0.72, 1.0);

  // Linear -> Display sRGB
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createPostFxV5(renderer, width, height) {
  let rt = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false
  });

  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    uniforms: {
      tColor: { value: rt.texture },
      uInvRes: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
      uExposure: { value: 1.04 },
      uBloomStrength: { value: 0.24 },
      uVignette: { value: 0.28 },
      uFxaa: { value: 1.0 }
    },
    depthTest: false,
    depthWrite: false
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  postScene.add(quad);

  let mode = 'full';

  return {
    setMode(m) {
      mode = (m === 'full' || m === 'lite' || m === 'off') ? m : 'full';
      mat.uniforms.uBloomStrength.value = mode === 'full' ? 0.24 : 0.0;
      mat.uniforms.uFxaa.value = mode === 'off' ? 0.0 : 1.0;
      mat.uniforms.uVignette.value = mode === 'full' ? 0.28 : mode === 'lite' ? 0.16 : 0.0;
    },
    getMode: () => mode,
    setExposure(v) { mat.uniforms.uExposure.value = v; },
    resize(w, h) {
      const rw = Math.max(1, Math.round(w));
      const rh = Math.max(1, Math.round(h));
      rt.setSize(rw, rh);
      mat.uniforms.uInvRes.value.set(1 / rw, 1 / rh);
    },
    render(scene, camera) {
      if (mode === 'off') {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCam);
    },
    dispose() {
      rt.dispose();
      quad.geometry.dispose();
      mat.dispose();
    }
  };
}
