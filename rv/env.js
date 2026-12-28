// 반사·주변광용 환경 (PMREM 으로 구워서 scene.environment 에 씀)
// 하늘 그대로 구우면 해 원반이 그늘 속까지 비춰서 그림자가 사라지고, 너무 파란 하늘빛이 그늘을 푸르게 물들여요.
// 그래서 해 원반은 빼고(해는 그림자 있는 방향광이 맡아요), 덜 파란 하늘 + 지평선의 건물 띠 + 땅으로
// "길 위에서 둘러본 주변"을 흉내 내요. 차 유리·도장에 건물 띠가 비쳐서 더 진짜 같아 보여요.
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)

const skyVS = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const skyFS = /* glsl */`
  uniform vec3 zen;
  uniform vec3 hor;
  uniform vec3 gnd;
  uniform vec3 glow;
  uniform vec3 sunDir;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.6)) : mix(hor, gnd, smoothstep(0.0, 0.1, -h));
    float s = max(dot(d, sunDir), 0.0);
    c += glow * (pow(s, 40.0) + pow(s, 5.0) * 0.06) * smoothstep(-0.05, 0.05, h);
    gl_FragColor = vec4(c, 1.0);
  }
`;

// 시간대별 복사휘도(선형). env 는 environmentIntensity 1 기준
const LOOK = {
  day: { zen: [0.2, 0.27, 0.42], hor: [0.5, 0.52, 0.55], gnd: [0.1, 0.095, 0.09], glow: [2.2, 2.0, 1.7], sun: 6.0, sunC: '#fff0dc', fill: 0.5, fillC: '#d4dde8' },
  sunset: { zen: [0.05, 0.065, 0.13], hor: [0.5, 0.3, 0.2], gnd: [0.05, 0.04, 0.035], glow: [2.0, 0.9, 0.35], sun: 3.0, sunC: '#ffb27a', fill: 0.35, fillC: '#c7a6a0' }
};

export function makeEnv() {
  const scene = new THREE.Scene();
  const U = {
    zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, gnd: { value: new THREE.Color() },
    glow: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(95, 48, 24), new THREE.ShaderMaterial({
    uniforms: U, vertexShader: skyVS, fragmentShader: skyFS, side: THREE.BackSide, depthWrite: false
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // 땅: 눈높이 아래 (그늘과 볕이 섞인 길 바닥 평균)
  const ground = new THREE.Mesh(new THREE.CircleGeometry(92, 48), new THREE.MeshLambertMaterial({ color: '#6f6b66' }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -1.6;
  scene.add(ground);

  // 둘레의 건물 띠: 벽돌·돌·회벽 색 상자들 (해 쪽 면은 밝고 반대쪽은 그늘)
  const cols = ['#8c5443', '#a39584', '#77706a', '#b9aa93', '#7a4436', '#958d86', '#c2b6a4', '#5f5a57'];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const mats = cols.map((c) => new THREE.MeshLambertMaterial({ color: c }));
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2 + rnd() * 0.08;
    const r = 26 + rnd() * 30;
    const w = 9 + rnd() * 14, hgt = 7 + rnd() * rnd() * 34;
    const m = new THREE.Mesh(box, mats[(rnd() * mats.length) | 0]);
    m.scale.set(w, hgt, 8 + rnd() * 6);
    m.position.set(Math.sin(a) * r, -1.6 + hgt / 2, Math.cos(a) * r);
    m.rotation.y = a;
    scene.add(m);
  }

  const sun = new THREE.DirectionalLight('#ffffff', 6);
  const fill = new THREE.HemisphereLight('#d4dde8', '#5c574f', 0.5);
  scene.add(sun, fill);

  return {
    scene,
    /** @param {string} k 시간대 @param {THREE.Vector3} sunDir */
    set(k, sunDir) {
      const L = LOOK[k] || LOOK.day;
      U.zen.value.setRGB(...L.zen); U.hor.value.setRGB(...L.hor); U.gnd.value.setRGB(...L.gnd);
      U.glow.value.setRGB(...L.glow); U.sunDir.value.copy(sunDir);
      sun.position.copy(sunDir).multiplyScalar(100); sun.intensity = L.sun; sun.color.set(L.sunC);
      fill.intensity = L.fill; fill.color.set(L.fillC);
    }
  };
}
