// 화면 후처리: 주변광 가림(AO) → 빛번짐 → 노출 맞추기 → 필름 같은 색 보정
// 장면을 HDR(선형)로 그린 뒤, 사진기처럼 밝은 곳은 누르고 어두운 곳은 살려서 보여 줘요.
import * as THREE from 'three';
import { FullScreenQuad } from '../vendor/three/addons/postprocessing/Pass.js';
import { GTAOPass } from '../vendor/three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';

const quadVS = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// 밝기(로그)를 작은 화면에 적어 두면, 밉맵으로 "주변 평균"과 "화면 전체 평균"을 바로 꺼내 쓸 수 있어요
const lumFS = /* glsl */`
  uniform sampler2D tColor;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tColor, vUv).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor = vec4(log2(max(l, 1e-4)), 0.0, 0.0, 1.0);
  }
`;

// 노출은 눈처럼 천천히 적응해요 (1×1 칸 두 개를 번갈아 쓰기)
const adaptFS = /* glsl */`
  uniform sampler2D tLum;
  uniform sampler2D tPrev;
  uniform float rate;
  uniform float reset;
  varying vec2 vUv;
  void main() {
    float now = textureLod(tLum, vec2(0.5), 20.0).r;
    float prev = texture2D(tPrev, vec2(0.5)).r;
    gl_FragColor = vec4(mix(prev, now, reset > 0.5 ? 1.0 : rate), 0.0, 0.0, 1.0);
  }
`;

const gradeFS = /* glsl */`
  uniform sampler2D tColor;
  uniform sampler2D tLum;
  uniform sampler2D tAdapt;
  uniform float localLod;
  uniform float exposure;   // 시간대별 기본 노출
  uniform float key;        // 화면 평균이 맞춰질 밝기
  uniform float auto;       // 자동 노출 비율 (0~1)
  uniform float holds;      // 밝은 곳 누르기
  uniform float lifts;      // 어두운 곳 살리기
  uniform float white;      // 이 밝기부터 흰색
  uniform float contrast;
  uniform float pivot;
  uniform float saturation;
  uniform vec3 balance;     // 흰색 맞춤 (따뜻하게/차갑게)
  uniform float haze;       // 뿌연 기운 걷어내기
  uniform float vignette;
  uniform float grain;
  uniform float time;
  uniform vec2 res;
  varying vec2 vUv;

  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  vec3 shoulder(vec3 x) { // 확장 라인하르트: 하이라이트를 부드럽게 흰색으로
    float w2 = white * white;
    return x * (1.0 + x / w2) / (1.0 + x);
  }
  vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 7.13) * 43758.5453); }

  void main() {
    vec3 c = texture2D(tColor, vUv).rgb;
    float gLog = texture2D(tAdapt, vec2(0.5)).r;               // 화면 전체(적응된) 평균, log2
    float lLog = textureLod(tLum, vUv, localLod).r;              // 이 주변 평균, log2
    float ex = exposure * exp2(auto * (log2(key) - gLog));
    // 주변이 밝으면 노출을 조금 누르고, 어두우면 조금 올려요 (지역 톤 매핑)
    float n = lLog + log2(ex) - log2(key);
    float adj = n > 0.0 ? -n * holds : -n * lifts;
    c *= ex * exp2(clamp(adj, -2.2, 0.9)) * balance;
    // 먼 곳 뿌연 기운 살짝 걷기
    c = max(c - haze * vec3(0.82, 1.0, 1.12) * 0.05, 0.0) / (1.0 - haze * 0.05);
    // 필름 어깨 곡선: 채널별과 밝기 기준을 반반 섞어 색이 너무 바래거나 튀지 않게
    float L = luma(c);
    vec3 perCh = shoulder(c);
    vec3 byLum = c * (shoulder(vec3(L)).x / max(L, 1e-5));
    vec3 v = toSRGB(mix(perCh, byLum, 0.5));
    // S자 대비
    vec3 lo = pivot * pow(v / pivot, vec3(contrast));
    vec3 hi = 1.0 - (1.0 - pivot) * pow(max(1.0 - v, 0.0) / (1.0 - pivot), vec3(contrast));
    v = mix(lo, hi, step(pivot, v));
    v = mix(vec3(luma(v)), v, saturation);
    // 가장자리 살짝 어둡게 + 필름 입자 (띠 무늬도 없애 줌)
    vec2 d = (vUv - 0.5) * vec2(res.x / res.y, 1.0);
    v *= 1.0 - vignette * dot(d, d);
    v += (hash(vUv * res) - 0.5) * grain;
    gl_FragColor = vec4(clamp(v, 0.0, 1.0), 1.0);
  }
`;

const LOOKS = {
  // 낮 거리: 그늘을 살리고 하늘을 눌러서 사진처럼
  day: { exposure: 1.0, key: 0.28, auto: 0.55, holds: 0.4, lifts: 0.15, white: 4.0, contrast: 1.3, pivot: 0.42, saturation: 1.05, balance: [1.02, 1.0, 0.97], haze: 0.3, bloom: [0.02, 0.7, 0.0] },
  sunset: { exposure: 1.0, key: 0.26, auto: 0.5, holds: 0.36, lifts: 0.28, white: 3.2, contrast: 1.2, pivot: 0.42, saturation: 1.08, balance: [1.04, 1.0, 0.94], haze: 0.05, bloom: [0.08, 0.7, 0.3] },
  night: { exposure: 1.0, key: 0.16, auto: 0.45, holds: 0.4, lifts: 0.22, white: 3.0, contrast: 1.16, pivot: 0.4, saturation: 1.04, balance: [1.0, 1.0, 1.02], haze: 0.0, bloom: [0.3, 0.5, 0.6] }
};

function hdrTarget(w, h, opt = {}) {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, depthBuffer: false, ...opt });
}

export class Post {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Scene} scene
   * @param {THREE.PerspectiveCamera} camera
   * @param {{msaa:number, ao:number}} q ao: 0 끔, 1 반 해상도, 2 원래 해상도
   */
  constructor(renderer, scene, camera, q) {
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.q = q;
    this.size = new THREE.Vector2(1, 1);
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.rtScene = hdrTarget(1, 1, { depthBuffer: true, depthTexture: depth, samples: q.msaa || 0 });
    this.rtA = hdrTarget(1, 1);
    this.rtLum = hdrTarget(1, 1, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.rtAdapt = [hdrTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), hdrTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })];
    this.flip = 0; this.reset = true;

    if (q.ao) {
      this.gtao = new GTAOPass(scene, camera, 1, 1, { depthTexture: depth }, {
        radius: 1.6, distanceExponent: 1.6, thickness: 2.5, scale: 1.25, samples: 12, distanceFallOff: 0.6, screenSpaceRadius: false
      }, { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      this.gtao.blendIntensity = 1.0;
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.55, 2.0);

    this.lumQuad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tColor: { value: null } }, vertexShader: quadVS, fragmentShader: lumFS, depthTest: false, depthWrite: false }));
    this.adaptQuad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tLum: { value: this.rtLum.texture }, tPrev: { value: null }, rate: { value: 0.05 }, reset: { value: 1 } }, vertexShader: quadVS, fragmentShader: adaptFS, depthTest: false, depthWrite: false }));
    const U = {
      tColor: { value: null }, tLum: { value: this.rtLum.texture }, tAdapt: { value: null }, localLod: { value: 3.5 },
      exposure: { value: 1 }, key: { value: 0.3 }, auto: { value: 0.5 }, holds: { value: 0.3 }, lifts: { value: 0.3 }, white: { value: 4 },
      contrast: { value: 1.2 }, pivot: { value: 0.42 }, saturation: { value: 1.05 }, balance: { value: new THREE.Vector3(1, 1, 1) }, haze: { value: 0 },
      vignette: { value: 0.22 }, grain: { value: 0.018 }, time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }
    };
    this.grade = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: U, vertexShader: quadVS, fragmentShader: gradeFS, depthTest: false, depthWrite: false }));
    this.U = U;
    this.setLook('day');
  }

  setLook(k) {
    const L = LOOKS[k] || LOOKS.day, U = this.U;
    for (const n of ['exposure', 'key', 'auto', 'holds', 'lifts', 'white', 'contrast', 'pivot', 'saturation', 'haze']) U[n].value = L[n];
    U.balance.value.set(...L.balance);
    const [strength, radius, threshold] = L.bloom;
    this.bloom.strength = strength; this.bloom.radius = radius; this.bloom.threshold = threshold;
    this.reset = true;
  }

  setSize(w, h, ratio) {
    const W = Math.max(1, Math.round(w * ratio)), H = Math.max(1, Math.round(h * ratio));
    this.size.set(W, H);
    this.rtScene.setSize(W, H);
    this.rtA.setSize(W, H);
    this.rtLum.setSize(Math.max(1, W >> 2), Math.max(1, H >> 2));
    if (this.gtao) {
      const s = this.q.ao === 2 ? 1 : 0.5;
      this.gtao.setSize(Math.max(1, Math.round(W * s)), Math.max(1, Math.round(H * s)));
    }
    this.bloom.setSize(W, H);
    this.U.res.value.set(W, H);
    // 화면 크기에 맞춰 "주변" 크기를 비슷하게 (약 화면 높이의 1/12)
    this.U.localLod.value = Math.max(1, Math.log2(Math.max(1, (H >> 2) / 12)));
  }

  // 후처리 셰이더를 미리 (멈추지 않게, 여러 개를 동시에) 만들어 둬요.
  // 대부분 렌더 타깃에 그리고, 마지막 색 보정만 화면에 그려서 그 조건대로 나눠 만들어요
  precompile() {
    const r = this.renderer;
    const mats = new Set();
    const grab = (o) => {
      if (!o) return;
      for (const v of Object.values(o)) {
        if (v && v.isMaterial) mats.add(v);
        else if (Array.isArray(v)) for (const x of v) if (x && x.isMaterial) mats.add(x);
      }
    };
    grab(this.gtao); grab(this.bloom);
    mats.add(this.lumQuad.material); mats.add(this.adaptQuad.material);
    mats.delete(this.grade.material);
    for (const m of [...mats]) if (!m.isShaderMaterial) mats.delete(m); // 장면 물체에 씌우는 재질(법선 등)은 빼요
    // FullScreenQuad 와 같은 모양(위치·uv 만, 법선 없음)이어야 같은 셰이더가 돼요
    const geo = new THREE.BufferGeometry(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
    const off = new THREE.Scene(), on = new THREE.Scene();
    for (const m of mats) off.add(new THREE.Mesh(geo, m));
    on.add(new THREE.Mesh(geo, this.grade.material));
    const prev = r.getRenderTarget();
    let p1, p2;
    try {
      r.setRenderTarget(this.rtA); p1 = r.compileAsync(off, cam);
      r.setRenderTarget(null); p2 = r.compileAsync(on, cam);
    } finally { r.setRenderTarget(prev); }
    return Promise.all([p1, p2]).finally(() => geo.dispose());
  }

  render(dt = 0.016) {
    const { renderer, scene, camera } = this;
    const auto = renderer.autoClear;
    // 1) 장면을 HDR로
    renderer.setRenderTarget(this.rtScene);
    renderer.clear();
    renderer.render(scene, camera);
    let cur = this.rtScene;
    // 2) 주변광 가림
    if (this.gtao) {
      this.gtao.render(renderer, this.rtA, this.rtScene);
      cur = this.rtA;
    } else {
      cur = this.rtScene;
    }
    // 3) 빛번짐 (그 자리에 더해짐)
    if (this.bloom.strength > 0.01) this.bloom.render(renderer, null, cur, dt, false);
    // 4) 밝기 지도 + 노출 적응
    this.lumQuad.material.uniforms.tColor.value = cur.texture;
    renderer.setRenderTarget(this.rtLum); this.lumQuad.render(renderer);
    const prev = this.rtAdapt[this.flip], next = this.rtAdapt[1 - this.flip];
    const am = this.adaptQuad.material.uniforms;
    am.tPrev.value = prev.texture; am.rate.value = 1 - Math.exp(-dt * 2.2); am.reset.value = this.reset ? 1 : 0;
    renderer.setRenderTarget(next); this.adaptQuad.render(renderer);
    this.flip = 1 - this.flip; this.reset = false;
    // 5) 색 보정해서 화면으로
    const U = this.U;
    U.tColor.value = cur.texture; U.tAdapt.value = next.texture; U.time.value = (U.time.value + dt) % 100;
    renderer.setRenderTarget(null);
    this.grade.render(renderer);
    renderer.autoClear = auto;
  }

  dispose() {
    for (const t of [this.rtScene, this.rtA, this.rtLum, ...this.rtAdapt]) t.dispose();
    if (this.gtao) this.gtao.dispose();
    this.bloom.dispose();
    this.lumQuad.dispose(); this.adaptQuad.dispose(); this.grade.dispose();
  }
}
