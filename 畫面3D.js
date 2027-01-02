/* 天際戰機：3D 畫面（乙房）
   介面：init(canvas,onProgress)、render(G,dt)、resize(w,h)、stats()
   所有看得到的物件與特效都用 模型/ 的 Tripo 模型；程式只負責移動、縮放、旋轉、透明度、發光、光影、天空底色與霧、海面起伏。 */
import * as THREE from './three/three.module.js';
import { MeshoptDecoder } from './three/jsm/libs/meshopt_decoder.module.js';

const BASE = new URL('./', import.meta.url);

/* ───────── 模型設定表（機頭原始方向；統一轉成「機頭 +Z、上方 +Y」） ─────────
   nose：模型原始機頭方向；fit：用哪個軸量大小（z＝機身長、x＝翼展、y＝高、xz＝水平最大、max＝最大邊）；size：3D 單位；
   anchor：center＝盒中心、base＝底部貼 0、maxZ＝+Z 端貼 0（尾焰寬端接噴嘴） */
const MODEL = {
  F16:   { nose: '+X', fit: 'z', size: 3.2, kind: 'jet' },
  F22:   { nose: '+X', fit: 'z', size: 3.2, kind: 'jet' },
  F35:   { nose: '+Z', fit: 'z', size: 3.2, kind: 'jet' },
  Su35:  { nose: '+X', fit: 'z', size: 3.2, kind: 'jet' },
  無人機: { nose: '+X', fit: 'x', size: 2.6, kind: 'jet' },
  Tu95:  { nose: '+Z', fit: 'x', size: 6.5, kind: 'jet' },
  驅逐艦: { nose: '+X', fit: 'z', size: 9, kind: 'ship', anchor: 'base' },
  首領:  { nose: '-X', fit: 'x', size: 12, kind: 'jet' },
  隱形轟炸機: { nose: '+X', fit: 'x', size: 11, kind: 'jet' },
  巨型戰艦: { nose: '+X', fit: 'z', size: 17, kind: 'ship', anchor: 'base' },
  陸上戰艦: { nose: '+X', fit: 'z', size: 15, kind: 'ship', anchor: 'base' },
  空天戰機: { nose: '+Z', fit: 'z', size: 10, kind: 'jet' },
  飛彈車: { nose: '+X', fit: 'z', size: 5, kind: 'ship', anchor: 'base' },
  岩山:  { nose: '+Z', fit: 'xz', size: 18, kind: 'land', anchor: 'base' },
  雪峰:  { nose: '+Z', fit: 'xz', size: 22, kind: 'land', anchor: 'base' },
  Su57:  { nose: '+X', fit: 'z', size: 3.5, kind: 'jet' },
  飛彈快艇: { nose: '+Z', fit: 'z', size: 5, kind: 'ship', anchor: 'base' },
  僚機:  { nose: '+X', fit: 'z', size: 1.9, kind: 'jet' },
  巡弋飛彈: { nose: '-Z', fit: 'z', size: 1.9, kind: 'item', level: 1 },
  反艦飛彈: { nose: '-Z', fit: 'z', size: 2.4, kind: 'item', level: 1 },
  極音速飛彈: { nose: '+X', fit: 'z', size: 2.2, kind: 'item' },
  響尾蛇飛彈: { nose: '+Z', fit: 'z', size: 1.1, kind: 'item' },
  JSM飛彈: { nose: '+Z', fit: 'z', size: 1.6, kind: 'item' },
  護盾:  { nose: '+Z', fit: 'max', size: 1.3, kind: 'item' },
  小島:  { nose: '+Z', fit: 'xz', size: 16, kind: 'land', anchor: 'base' },
  基地島: { nose: '+Z', fit: 'xz', size: 19, kind: 'land', anchor: 'base' },
  雲:    { nose: '+Z', fit: 'xz', size: 1, kind: 'fx' },
  海面:  { nose: '+Z', fit: 'xz', size: 1, kind: 'sea' },
  強化:  { nose: '+Z', fit: 'max', size: 1.2, kind: 'item' },
  維修:  { nose: '+Z', fit: 'max', size: 1.2, kind: 'item' },
  炸彈:  { nose: '+Z', fit: 'z', size: 1.3, kind: 'item' },
  飛彈:  { nose: '+Z', fit: 'z', size: 1.1, kind: 'item' },
  敵飛彈: { nose: '+Z', fit: 'z', size: 1.0, kind: 'fx' },
  曳光彈: { nose: '-Z', fit: 'z', size: 0.7, kind: 'fx' },
  砲彈:  { nose: '+Z', fit: 'max', size: 1, kind: 'fx' },
  火球:  { nose: '+Z', fit: 'max', size: 1, kind: 'fx' },
  黑煙:  { nose: '+Z', fit: 'max', size: 1, kind: 'fx' },
  殘骸:  { nose: '+Z', fit: 'max', size: 1, kind: 'item' },
  水花:  { nose: '+Z', fit: 'y', size: 1, kind: 'fx', anchor: 'base' },
  尾焰:  { nose: '+Z', fit: 'z', size: 1, kind: 'fx', anchor: 'maxZ' },
  螺旋槳: { nose: '+X', fit: 'y', size: 0.82, kind: 'fx' } /* 交接寫 1.2，但內外引擎只相距 0.88，1.2 會讓槳盤互相重疊；依實機比例（槳徑 5.6 m／翼展 50 m）取 0.82 */
};
const WHITE = [1, 1, 1];
const JET_FILE = { f16: 'F16', f22: 'F22', f35: 'F35', su35: 'PSu35', su57: 'PSu57', spaceplane: 'P空天' };
/* 新座機：沿用敵機／首領模型，複製一份縮成玩家尺寸（機身長約 3.2～3.6），另建批次，塗裝與夕陽翼緣只作用在玩家 */
const PLAYER_ALT = [['PSu35', 'Su35', 1], ['PSu57', 'Su57', 3.3 / 3.5], ['P空天', '空天戰機', 3.6 / 10]];
const PLAYER_BATCH = ['F16', 'F22', 'F35', 'PSu35', 'PSu57', 'P空天'];
const ENEMY_FILE = { drone: '無人機', interceptor: 'Su35', gunship: 'Tu95', warship: '驅逐艦', boss: '首領', felon: 'Su57', boat: '飛彈快艇' };
const BOSS_FILE = { bomber: '隱形轟炸機', battleship: '巨型戰艦', carrier: '首領', crawler: '陸上戰艦', spaceplane: '空天戰機' };
const MSL_FILE = { aim9x: '響尾蛇飛彈', aim120: 'missile', jsm: 'JSM飛彈' };
/* 噴嘴（正規化後座標，機頭 +Z）：x、y 為絕對值；z 以機尾 minZ 為準往前 inset */
const NOZZLE = {
  F16: [[0, 0.02, 0.12, 0.34]], F35: [[0, -0.17, 0.45, 0.34]], /* F-35 垂尾伸出噴口後方，噴口實測在 z≈-1.18、y≈-0.17 */
  F22: [[-0.24, 0.0, 0.12, 0.3], [0.24, 0.0, 0.12, 0.3]],
  Su35: [[-0.36, 0.0, 0.1, 0.3], [0.36, 0.0, 0.1, 0.3]],
  Su57: [[-0.36, 0.0, 0.1, 0.3], [0.36, 0.0, 0.1, 0.3]], 僚機: [[0, 0.02, 0.1, 0.2]],
  空天戰機: [[-1.6, -0.5, 0.3, 0.45], [-0.7, -0.48, 0.3, 0.45], [0, -0.43, 0.27, 0.4], [0.7, -0.48, 0.3, 0.45], [1.6, -0.5, 0.3, 0.45]], /* 量模型後端輪廓：五具噴口 x＝0、±0.7、±1.6，出口距機尾約 0.3 */
  隱形轟炸機: [[-1.5, 0.15, 1.6, 0.5], [1.5, 0.15, 1.6, 0.5]],
  首領: [[-3.2, 0.1, 0.6, 0.55], [-1.1, 0.1, 0.35, 0.55], [1.1, 0.1, 0.35, 0.55], [3.2, 0.1, 0.6, 0.55]]
};
/* Tu95 四具螺旋槳軸心（x，y，z；實測引擎短艙前端尖頭，槳盤放在尖頭後 0.12） */
const PROPS = [[-1.7, -0.41, 1.5], [-0.82, -0.44, 1.76], [0.82, -0.44, 1.76], [1.7, -0.41, 1.5]];

/* ───────── 三關時段 ───────── */
const STAGES = [
  { zen: 0x2a4f86, mid: 0x7fa2c0, hor: 0xd6e4ea, fog: 0xc6d6e0, sun: [-0.42, 0.5, -0.76], sky: [-0.2, 0.55], sunCol: 0xfff2de, sunI: 3.4, hemiS: 0x9db4c8, hemiG: 0x8e9aa6, hemiI: 0.55,
    sea: 0x2a5470, cloud: 0xf4f7fb, cloudSh: 0x8d9fb8, back: 0.15, glint: [0.35, 1.0], glare: 0.22, exp: 1.0, fogN: 70, fogF: 190, storm: 0 },
  { zen: 0x27335a, mid: 0x9c7c8c, hor: 0xf7bd86, fog: 0xe2a98a, sun: [0.08, 0.13, -0.99], sky: [0.12, 0.3], sunCol: 0xffb45e, sunI: 3.2, hemiS: 0x8e86a0, hemiG: 0x6b5a58, hemiI: 0.5,
    sea: 0x3c5878, cloud: 0xffbe74, cloudSh: 0x5c5a98, back: 0.4, glint: [1.7, 3.0], glare: 0.36, exp: 1.0, fogN: 65, fogF: 180, storm: 0, pRim: 1, paintK: 0.6 },
  { zen: 0x04070e, mid: 0x111a2a, hor: 0x2a364c, fog: 0x1b2434, sun: [-0.3, 0.62, -0.72], sky: [-0.35, 0.6], sunCol: 0x9fb4da, sunI: 0.75, hemiS: 0x3a4a66, hemiG: 0x10141c, hemiI: 0.42,
    sea: 0x142030, cloud: 0x66728c, cloudSh: 0x1e2536, back: 0.08, glint: [0.2, 0.8], glare: 0.06, exp: 1.15, fogN: 55, fogF: 160, storm: 1, paintK: 0.5 },
  /* 沙漠：熱浪黃沙；雪山：清冷極地。land＝地面貼圖（1 沙地、2 雪地），gap＝雲縫下限，dust＝落地塵土色 */
  { zen: 0x3a6ea8, mid: 0xa9b4b0, hor: 0xf0d9b0, fog: 0xe3c9a0, sun: [0.45, 0.55, -0.7], sky: [0.3, 0.5], sunCol: 0xffe6bd, sunI: 3.5, hemiS: 0xa9b6c0, hemiG: 0xb0905f, hemiI: 0.6,
    sea: 0xc79a5e, cloud: 0xfff4e2, cloudSh: 0xa9927c, back: 0.18, glint: [0, 0], glare: 0.24, exp: 1.0, fogN: 62, fogF: 175, storm: 0, land: 1, gap: 0.6, dust: [0.86, 0.68, 0.45] },
  { zen: 0x1e4a78, mid: 0x86aecb, hor: 0xe4eff6, fog: 0xcddde9, sun: [-0.5, 0.42, -0.75], sky: [-0.32, 0.45], sunCol: 0xfff0df, sunI: 3.0, hemiS: 0xa8c4de, hemiG: 0xa0b2c4, hemiI: 0.6,
    sea: 0xbfd2e2, cloud: 0xffffff, cloudSh: 0x88a4c4, back: 0.15, glint: [0, 0], glare: 0.2, exp: 0.95, fogN: 60, fogF: 170, storm: 0, land: 2, gap: 0.6, dust: [0.95, 0.97, 1] }
];

/* ───────── 共用狀態 ───────── */
let renderer, scene, camera, clock = 0, parts = {}, isReady = false, ctxLost = false, ctxGen = 0, drawGen = -1;
const U = {
  uTime: { value: 0 }, uBend: { value: 0.01 }, uBendZ: { value: -13.5 }, uBendC: { value: new THREE.Vector2() }, uBendR: { value: 10 }, uBendMode: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.4, 0.45, 0.5) },
  uFogCol: { value: new THREE.Color() }, uFogNear: { value: 70 }, uFogFar: { value: 190 },
  uCloudCol: { value: new THREE.Color() }, uCloudSh: { value: new THREE.Color() }, uFlashL: { value: 0 }, uSeaCol: { value: new THREE.Color() }, uScrollW: { value: 0 }, uGlint: { value: new THREE.Vector2(0.35, 1) },
  uSunSky: { value: new THREE.Vector3(0, 0.1, -1) }, uFogS: { value: new THREE.Color() }, uFogFl: { value: new THREE.Color() }, uNight: { value: 0 }, uHorY: { value: 0.66 }, uViewH: { value: 1100 }, uLand: { value: 0 }, uLandT: { value: null }
};
const landTex = [null, null, null]; let TRACER_W = 0.154;
const st = { stage: -1, worldScroll: 0, lastScroll: null, shake: 0, flash: 0, flashCol: new THREE.Color(1, 1, 1), red: 0, lightning: 0, nextBolt: 4,
  shakeOff: new THREE.Vector3(), gapTh: 0.45, bank: 0, px: null, py: null, pvy: 0, enemy: new Map(), frame: 0, maxCalls: 0, maxTris: 0, pr: 1, prMax: 2, perf: [], lastNow: 0, slowT: 0, fastT: 0,
  mode: '', titleA: 0, horizonNdc: 0.66, camBase: new THREE.Vector3(), camTarget: new THREE.Vector3(), aspect: 1, w: 1, h: 1, muzzle: 0, lastShotY: 0, bombs: [] };
const tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpE = new THREE.Euler(),
  tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpC = new THREE.Color(), Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);

/* ───────── GLSL 共用片段 ───────── */
const BEND_GLSL = `
uniform float uBend, uBendZ, uBendR, uBendMode; uniform vec2 uBendC;
vec4 bendW(vec4 wp){ float dP = max(0.0, uBendZ - wp.z); float dR = max(0.0, length(wp.xz - uBendC) - uBendR); float d = mix(dP, dR, uBendMode); wp.y -= uBend * d * d; return wp; }`;
const FOG_GLSL = `uniform vec3 uFogCol; uniform float uFogNear, uFogFar;`;

/* 受光材質（戰機、船、島、道具、殘骸）：彎曲地平線＋中彈閃白＋逆光輪廓 */
function litMaterial(map, o = {}, u = U) { /* u：共用 uniform 組（座艙畫面傳自己的一組，不影響這裡） */
  const m = new THREE.MeshStandardMaterial({ map, metalness: o.metal ?? 0.45, roughness: o.rough ?? 0.52, envMapIntensity: o.env ?? 0.55, transparent: !!o.transparent });
  if (o.color) m.color.set(o.color);
  m.userData.rim = o.rim ?? 0.9; m.userData.pRim = { value: 0 }; m.userData.paintK = { value: 0 }; /* 夕陽關玩家機：背光翼緣補光（applyStage 設定） */
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uBend: u.uBend, uBendZ: u.uBendZ, uBendC: u.uBendC, uBendR: u.uBendR, uBendMode: u.uBendMode, uSunDir: u.uSunDir, uSunCol: u.uSunCol, uRim: { value: m.userData.rim }, uPRim: m.userData.pRim, uPaintK: m.userData.paintK, uFlashL: u.uFlashL, uNight: u.uNight });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + BEND_GLSL + '\nattribute vec2 iA; varying vec2 vIA; varying vec3 vWN; varying vec3 vWV;')
      .replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 wpB = bendW(modelMatrix * mvPosition); mvPosition = viewMatrix * wpB; gl_Position = projectionMatrix * mvPosition;
vIA = iA; vWV = cameraPosition - wpB.xyz;
#ifdef USE_INSTANCING
  vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
#else
  vWN = normalize(mat3(modelMatrix) * objectNormal);
#endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunDir, uSunCol; uniform float uRim, uPRim, uPaintK, uFlashL, uNight; varying vec2 vIA; varying vec3 vWN; varying vec3 vWV;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 Nw = normalize(vWN); vec3 Vw = normalize(vWV); float fr = pow(1.0 - clamp(dot(Nw, Vw), 0.0, 1.0), 3.0);
  float back = 0.35 + 0.65 * clamp(dot(-Vw, uSunDir), 0.0, 1.0);
  totalEmissiveRadiance += uSunCol * fr * back * uRim * 0.55 + vec3(1.0, 0.55, 0.25) * vIA.y + vec3(0.55, 0.62, 0.8) * uFlashL * 0.25 * (0.4 + Nw.y)
    + vec3(0.42, 0.53, 0.75) * (fr * 1.4 + 0.06) * uNight * uRim /* 夜關：冷色輪廓光，讓遠機在暗雲、暗海上看得出外形 */
    + uSunCol * uPRim * pow(1.0 - clamp(dot(Nw, Vw), 0.0, 1.0), 2.0) * smoothstep(0.0, 0.5, dot(Nw, normalize(uSunDir * vec3(1.0, 0.35, 1.0)))) * 1.2; } /* 夕陽：只有朝向太陽的邊緣（翼前緣、機身側緣）亮起來，機背暗面不動 */`)
      .replace('#include <opaque_fragment>', `#ifdef USE_COLOR
if (uPaintK > 0.0) { /* 玩家塗裝：保留受光後的亮度，只把色相往塗裝色拉；夕陽暖光、夜色下六種塗裝仍分得出來，不會整架變亮 */
  vec3 lw = vec3(0.2126, 0.7152, 0.0722); vec3 pc = vColor.rgb; float pl = max(dot(pc, lw), 1e-3); vec3 hue = max(mix(vec3(1.0), pc / pl, 1.35), 0.0); /* 標準塗裝＝中性銀灰；其他塗裝色相加強 1.35 倍 */
  outgoingLight = mix(outgoingLight, dot(outgoingLight, lw) * hue / max(dot(hue, lw), 1e-3), uPaintK); }
#endif
` + 'outgoingLight *= 1.0 + vIA.x * 2.6; /* 受擊：依原本顏色等比例提亮，暗部維持暗、紋理不洗灰 */\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'lit1';
  return m;
}

/* 海面材質：Tripo 海面磚＋解析波紋法線＋太陽長條反光 */
function seaMaterial(map) {
  const m = new THREE.MeshStandardMaterial({ map, metalness: 0.0, roughness: 0.32, envMapIntensity: 0.7, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uBend: U.uBend, uBendZ: U.uBendZ, uBendC: U.uBendC, uBendR: U.uBendR, uBendMode: U.uBendMode, uTime: U.uTime, uSunDir: U.uSunSky, uSunCol: U.uSunCol, uSeaCol: U.uSeaCol, uScrollW: U.uScrollW, uGlint: U.uGlint, uFogCol: U.uFogCol, uFogS: U.uFogS, uFlashL: U.uFlashL, uLand: U.uLand, uLandT: U.uLandT });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + BEND_GLSL + '\nuniform float uTime, uScrollW, uLand; varying vec3 vSW; varying vec3 vSV; varying vec2 vRP;')
      .replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 wpS = modelMatrix * mvPosition; vec2 q = vec2(wpS.x, wpS.z - uScrollW);
wpS.y += (1.0 - uLand) * 0.06 * sin(q.x * 0.35 + uTime * 1.1) * cos(q.y * 0.28 - uTime * 0.8) + (1.0 - uLand) * 0.04 * sin(q.x * 0.9 - q.y * 0.7 + uTime * 1.9);
vSW = vec3(q.x, wpS.y, q.y); vRP = wpS.xz; wpS = bendW(wpS); vSV = cameraPosition - wpS.xyz; mvPosition = viewMatrix * wpS; gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime, uBendMode, uBend, uBendZ, uBendR, uFlashL, uLand; uniform sampler2D uLandT; uniform vec2 uBendC; uniform vec3 uSunDir, uSunCol, uSeaCol, uFogCol, uFogS; uniform vec2 uGlint; varying vec3 vSW; varying vec3 vSV; varying vec2 vRP;')
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, uFogS, seaFade(vRP, vSV));')
      .replace('void main() {', `/* 彎曲後海面的法線：遊戲中沿 -Z 彎、標題繞鏡頭放射彎；接近自己的海平線（掠射）就淡進霧色，不留硬邊 */
float seaFade(vec2 rp, vec3 sv) {
  vec3 n; if (uBendMode > 0.5) { vec2 r = rp - uBendC; float dR = max(0.0, length(r) - uBendR); n = vec3(normalize(r + 1e-4) * 2.0 * uBend * dR, 1.0).xzy; }
  else n = vec3(0.0, 1.0, -2.0 * uBend * max(0.0, uBendZ - rp.y));
  float gr = dot(normalize(sv), normalize(n)), L = length(sv);
  return max(1.0 - smoothstep(0.05, 0.5, gr), uBendMode > 0.5 ? smoothstep(30.0, 75.0, L) : smoothstep(80.0, 125.0, L));
}
void main() {`)
      .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb = uSeaCol; /* 不用磚貼圖，避免重複方格紋 */
if (uLand > 0.5) { /* 沙地、雪地：同一張貼圖用兩種角度和比例混合，再加大範圍明暗，看不出重複 */
  vec2 p = vSW.xz; mat2 r = mat2(0.829, 0.559, -0.559, 0.829); float far = smoothstep(35.0, 95.0, length(vSV));
  /* 近層：依低頻雜訊在 8 組不同位移之間漸變（同一張圖的不同位置輪流出現），格子不再對齊 */
  vec2 ua = p / 26.0, ga = dFdx(ua), gb = dFdy(ua); float kk = 0.5 + 0.5 * sin(p.x * 0.047 + 2.1 * sin(p.y * 0.031)) * sin(p.y * 0.053 + 1.7 * sin(p.x * 0.029));
  float ki = kk * 7.0, fi = fract(ki), ii = floor(ki); vec2 oa = sin(vec2(3.0, 7.0) * ii), ob = sin(vec2(3.0, 7.0) * (ii + 1.0));
  vec3 a = mix(textureGrad(uLandT, ua + oa, ga, gb).rgb, textureGrad(uLandT, ua + ob, ga, gb).rgb, smoothstep(0.2, 0.8, fi));
  vec3 b = texture2D(uLandT, r * p / 61.0 + 0.37).rgb;
  float n = 0.5 + 0.25 * sin(p.x * 0.071 + 1.7 * sin(p.y * 0.043)) + 0.25 * sin(p.y * 0.059 - 1.3 * sin(p.x * 0.037));
  diffuseColor.rgb = mix(mix(a, b, 0.25 + 0.5 * n), b, far * 0.6) * (0.86 + 0.24 * n); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.96, uLand);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec3 seaNW; { vec2 p = vSW.xz; float t = uTime; float far = smoothstep(30.0, 85.0, length(vSV));
  /* 五道不同方向、不成整數比的波，避免出現方格 */
  vec2 g = vec2(0.0); vec2 d;
  d = vec2(0.96, 0.28); g += d * cos(dot(p, d) * 0.43 + t * 1.3) * 0.010;
  d = vec2(-0.55, 0.83); g += d * cos(dot(p, d) * 0.71 - t * 1.7) * 0.010;
  d = vec2(0.31, -0.95); g += d * cos(dot(p, d) * 1.17 + t * 2.1) * 0.018 * (1.0 - far * 0.6);
  d = vec2(-0.89, -0.45); g += d * cos(dot(p, d) * 1.93 - t * 2.6) * 0.014 * (1.0 - far);
  d = vec2(0.66, 0.75); g += d * cos(dot(p, d) * 3.07 + t * 3.3) * 0.010 * (1.0 - far);
  g *= 1.0 - uLand; seaNW = normalize(vec3(-g.x, 1.0, -g.y)); normal = normalize((viewMatrix * vec4(seaNW, 0.0)).xyz); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (uLand < 0.5) { vec2 p = vSW.xz; float t = uTime;
  vec3 nW = normalize(vec3(seaNW.x * 1.6, 1.0, seaNW.z * 1.6)); vec3 V = normalize(vSV); vec3 R = reflect(-V, nW);
  float s = max(dot(R, uSunDir), 0.0); float streak = pow(s, 10.0) * uGlint.x * 0.35 + pow(s, 80.0) * uGlint.y * 0.5 + pow(s, 500.0) * uGlint.y;
  float fr = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
  vec2 az = normalize(-V.xz + 1e-5), sz = normalize(uSunDir.xz + 1e-5); float lane = pow(max(dot(az, sz), 0.0), 10.0) * (0.35 + 1.4 * (1.0 - smoothstep(0.4, 0.85, V.y)));
  float rip = 0.35 + 0.65 * smoothstep(0.0, 0.5, max(dot(R, uSunDir), 0.0));
  vec2 q2 = p * vec2(1.1, 3.4) + vec2(0.0, 0.37); vec2 ci = floor(q2), cf = fract(q2) - 0.5; /* 隨機格點閃光：每格亂數決定有無、位置、閃爍 */
  float hh = fract(sin(dot(ci, vec2(127.1, 311.7))) * 43758.5453), h2 = fract(hh * 91.7);
  float tw = fract(h2 * 5.0 + t * (0.5 + h2)); float spk = step(0.7, hh) * smoothstep(0.0, 0.25, tw) * (1.0 - smoothstep(0.55, 1.0, tw));
  spk *= (1.0 - smoothstep(0.06, 0.32, length((cf - vec2(h2 - 0.5, hh - 0.85) * 0.5) * vec2(0.7, 1.8)))) * (1.0 - smoothstep(55.0, 110.0, length(vSV)) * 0.7);
  float dz0 = max(dot(az, sz), 0.0), col = pow(dz0, 60.0); /* 對準太陽方位的一條長反光帶，帶外只剩零星閃光 */
  totalEmissiveRadiance += uSunCol * (streak * 0.45 + uGlint.x * (lane * 0.12 * rip + col * (0.35 + 0.35 * rip) + spk * (0.03 + 1.6 * pow(dz0, 40.0)) * (1.5 - smoothstep(0.4, 0.85, V.y)))) + uSeaCol * 0.3 + uFogCol * fr * 0.55; }`);
  };
  m.customProgramCacheKey = () => 'sea2';
  return m;
}

/* 特效材質（不受 three 燈光，自己算光影）：模式 FLAME、FIRE、SMOKE、CLOUD、RING、BULLET、TRACER、BLUR */
function fxMaterial(mode, map, o = {}, u = U) {
  const blend = o.blend || 'premul';
  const m = new THREE.ShaderMaterial({
    defines: { ['FX_' + mode]: 1 },
    uniforms: { map: { value: map }, uLen: { value: o.len ?? 1 }, uR: { value: o.r ?? 0.5 }, uColB: { value: new THREE.Color(o.colB ?? 0xffffff) }, uTex: { value: o.tex ?? 0.6 }, uNear: { value: new THREE.Vector2(...(o.near || [0, 0])) },
      uBend: u.uBend, uBendZ: u.uBendZ, uBendC: u.uBendC, uBendR: u.uBendR, uBendMode: u.uBendMode, uSunDir: u.uSunDir, uSunCol: u.uSunCol, uAmb: u.uAmb,
      uFogCol: u.uFogCol, uFogNear: u.uFogNear, uFogFar: u.uFogFar, uCloudCol: u.uCloudCol, uCloudSh: u.uCloudSh, uFlashL: u.uFlashL },
    vertexShader: BEND_GLSL + `
attribute vec2 iA; varying vec2 vA; varying vec3 vCol; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vL; varying float vDist; varying vec3 vSN;
void main(){
  mat4 im = mat4(1.0);
#ifdef USE_INSTANCING
  im = instanceMatrix;
#endif
  vec4 wp = bendW(modelMatrix * im * vec4(position, 1.0));
  vN = normalize(mat3(modelMatrix) * mat3(im) * normal); vSN = normalize(mat3(modelMatrix) * mat3(im) * (position * vec3(1.0, 1.0, 1.0 - clamp(iA.y, 0.0, 1.0) * step(0.99, iA.y))) + 1e-5); /* iA.y＝1：拉長的翼尖雲段，只在橫截面方向圓滑 */ vV = cameraPosition - wp.xyz; vDist = length(vV);
  vL = position; vUv = uv; vA = iA;
#ifdef USE_INSTANCING_COLOR
  vCol = instanceColor;
#else
  vCol = vec3(1.0);
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: FOG_GLSL + `
uniform sampler2D map; uniform float uLen, uR, uTex, uFlashL; uniform vec2 uNear; uniform vec3 uColB, uSunDir, uSunCol, uAmb, uCloudCol, uCloudSh;
varying vec2 vA; varying vec3 vCol; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vL; varying float vDist; varying vec3 vSN;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(vV); float ndv = abs(dot(N, V));
  vec3 tex = texture2D(map, vUv).rgb; float lum = dot(tex, vec3(0.299, 0.587, 0.114));
  float a = vA.x; vec3 c; float occ;
#if defined(FX_FLAME)
  float t = clamp(-vL.z / uLen, 0.0, 1.0);
  c = mix(vCol, uColB, smoothstep(0.08, 0.75, t)) * (0.75 + lum * 0.6);
  float k = pow(1.0 - t, 1.3) * pow(ndv, 0.9);
  c *= k * 1.25; a *= k; occ = 0.0;
#elif defined(FX_FIRE)
  float nd2 = abs(dot(normalize(mix(N, normalize(vSN), 0.7)), V)); /* 混入球面法線：輪廓圓滑，不露模型稜角 */
  float core = pow(nd2, 1.6);
  c = mix(uColB, vCol, core) * (0.7 + lum * 0.5) * 0.8;
  float soft = smoothstep(0.08, 0.6, ndv) * smoothstep(0.1, 0.75, nd2); soft *= soft; /* 真實輪廓與球面都要淡出，邊緣不會切出硬塊 */
  a *= soft; c *= a; occ = a * vA.y;
#elif defined(FX_SMOKE)
  vec3 Ns = normalize(mix(N, normalize(vSN), 0.75)); float nd2 = abs(dot(Ns, V));
  float dif = 0.6 + 0.4 * max(dot(Ns, uSunDir), 0.0);
  c = vCol * (uAmb + uSunCol * dif * 0.35) * (0.8 + lum * 0.4);
  float sf = smoothstep(0.08, 0.85, nd2) * smoothstep(0.05, 0.5, ndv); a *= sf * sf; c *= a; occ = a;
#elif defined(FX_CLOUD)
  vec3 Ns = normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.5));
  float wrap = clamp(dot(Ns, uSunDir) * 0.6 + 0.4, 0.0, 1.0);
  c = mix(uCloudSh, uCloudCol, wrap * 0.75 + lum * 0.35) * (0.62 + lum * 0.5);
  float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 4.0);
  c = mix(c, uCloudCol * 0.95 + uSunCol * back * 0.45, pow(1.0 - ndv, 2.0) * 0.8);
  c += uSunCol * pow(1.0 - ndv, 3.0) * back * 0.35;
  c += uCloudCol * uFlashL * 0.9 * (0.5 + 0.5 * N.y);
  c *= vCol;
  a *= smoothstep(0.0, 0.75, ndv);
  float fg = smoothstep(uFogNear, uFogFar, vDist); c = mix(c, uFogCol, fg * 0.92);
  c *= a; occ = a;
#elif defined(FX_RING)
  float r = length(vL.xz) / uR;
  float ring = smoothstep(0.44, 0.6, r) * (1.0 - smoothstep(0.6, 0.69, r)); /* 模型外緣最內處約 0.74：環在 0.69 前收完，任何方向都不會被模型邊切出直邊尖角 */
  a *= ring; c = vCol * a * 0.8; occ = a; /* 取最大值混色（見材質設定）：模型多層殼重疊不會疊出三角亮片，壓在火球、白雲上也不會加成全白 */
#elif defined(FX_BULLET)
  float core = smoothstep(0.8, 0.93, ndv);
  c = mix(vCol * 1.25, vec3(1.0), core);
  c = mix(vec3(0.06, 0.02, 0.05) + vCol * 0.12, c, smoothstep(0.5, 0.62, ndv));
  occ = a; c *= a;
#elif defined(FX_TRACER)
  c = mix(vCol, vec3(1.0), smoothstep(0.55, 0.95, ndv)) * 1.35;
  c = mix(vCol * vec3(0.05, 0.3, 0.45), c, smoothstep(0.12, 0.38, ndv));
  c *= a; occ = a;
#else
  float dif = 0.55 + 0.45 * max(dot(N, uSunDir), 0.0);
  c = tex * (uAmb + uSunCol * dif * 0.5); c *= a; occ = a;
#endif
#if !defined(FX_CLOUD) && !defined(FX_BULLET) && !defined(FX_TRACER) && !defined(FX_FLAME) && !defined(FX_RING) && !defined(FX_FIRE)
  float fg2 = smoothstep(uFogNear, uFogFar, vDist); c = mix(c, uFogCol * occ, fg2 * 0.8);
#endif
  if (uNear.y > 0.0) { float nf = smoothstep(uNear.x, uNear.y, length(vV)); c *= nf; occ *= nf; } /* 第四批：貼近鏡頭逐像素淡出（座艙模式用；避免被近平面切出硬邊白塊） */
  gl_FragColor = vec4(c, occ);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: !!o.depthWrite, depthTest: o.depthTest ?? true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    side: o.side ?? THREE.FrontSide
  });
  if (mode === 'RING') m.blendEquation = m.blendEquationAlpha = THREE.MaxEquation;
  return m;
}

/* 雲片材質：圖/雲圖集.webp（Tripo 高精細雲模型算出的柔邊圖）貼在面向鏡頭的方片上
   iA.x＝透明度；iA.y＝格子 0~7，+8＝左右鏡像，+16＝不彎曲（地平線遠景） */
function puffMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uBend: U.uBend, uBendZ: U.uBendZ, uBendC: U.uBendC, uBendR: U.uBendR, uBendMode: U.uBendMode,
      uSunCol: U.uSunCol, uCloudCol: U.uCloudCol, uCloudSh: U.uCloudSh, uFlashL: U.uFlashL, uFogCol: U.uFogCol, uFogNear: U.uFogNear, uFogFar: U.uFogFar, uBack: { value: 0.3 }, uHorY: U.uHorY, uViewH: U.uViewH, uBox: { value: PUFF_BOX.map(b => new THREE.Vector4(...b)) } },
    vertexShader: BEND_GLSL + `
attribute vec2 iA; uniform vec4 uBox[8]; varying vec2 vUv, vQ; varying float vY, vA, vDist, vNb; varying vec3 vCol;
void main(){
  vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float w = length(instanceMatrix[0].xyz), h = length(instanceMatrix[1].xyz);
  float code = iA.y; float nb = step(15.5, code); code -= nb * 16.0; float mir = step(7.5, code); float cell = code - mir * 8.0;
  float c0y = c.y; if (nb < 0.5) c = bendW(c);
  vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), Up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec4 bx = uBox[int(cell + 0.5)];
  float ux = mir > 0.5 ? 1.0 - uv.x : uv.x; /* 鏡像只翻貼圖座標，頂點左右順序不變，三角形繞序不反轉（不會被背面剔除） */
  vec2 q = vec2(mix(bx.x, bx.y, ux), mix(bx.z, bx.w, uv.y)); /* 格內貼圖座標（只取雲朵範圍） */
  float sx = mir > 0.5 ? 0.5 - q.x : q.x - 0.5;
  float py = q.y - 0.5;
  vec3 p = c.xyz + R * sx * w + Up * py * h;
  vec2 u = mix(vec2(0.004), vec2(0.996), q);
  float col = mod(cell, 4.0), row = floor(cell / 4.0);
  vUv = vec2((col + u.x) / 4.0, (1.0 - row + u.y) / 2.0); vQ = uv;
  float vyW = c0y + Up.y * py * h; /* 這個頂點彎曲前的高度 */
  vY = q.y; vA = iA.x; vCol = instanceColor; vDist = length(cameraPosition - p); vNb = nb;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  if (nb < 0.5) { /* 深度往後推：雲片不會蓋住戰機高度的飛機，但不推過海面 */
    float push = clamp(min(0.55 * h + 1.5, (vyW + 13.6) / 0.85), 0.0, 30.0);
    vec4 cd = projectionMatrix * viewMatrix * vec4(p + normalize(p - cameraPosition) * push, 1.0);
    gl_Position.z = clamp(cd.z / cd.w, -1.0, 0.9999) * gl_Position.w;
  }
}`,
    fragmentShader: FOG_GLSL + `
uniform sampler2D map; uniform vec3 uSunCol, uCloudCol, uCloudSh; uniform float uFlashL, uBack, uHorY, uViewH;
varying vec2 vUv, vQ; varying float vY, vA, vDist, vNb; varying vec3 vCol;
void main(){
  vec4 t = texture2D(map, vUv); float ab = texture2D(map, vUv, 2.5).a * smoothstep(0.0, 0.14, vQ.x) * smoothstep(0.0, 0.14, 1.0 - vQ.x) * smoothstep(0.0, 0.16, vQ.y) * smoothstep(0.0, 0.1, 1.0 - vQ.y);
  float a = mix(t.a, ab, 0.65 * (1.0 - smoothstep(0.3, 0.62, vY))) * vA; /* 平底雲的下緣改用模糊層，不留水平硬邊 */
  if (vNb < 0.5) a *= 1.0 - smoothstep(uHorY - 0.09, uHorY + 0.005, gl_FragCoord.y / uViewH * 2.0 - 1.0); /* 地平線以上讓給天空 */
  if (a < 0.004) discard;
  float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
  vec3 tint = mix(uCloudSh, uCloudCol, smoothstep(0.3, 0.92, vY * 0.5 + lum * 0.55));
  vec3 c = t.rgb * tint * vCol;
  float edge = smoothstep(0.0, 0.35, t.a) * (1.0 - smoothstep(0.35, 0.9, t.a));
  c += uSunCol * uBack * edge * 0.35;
  c += uCloudCol * uFlashL * 0.8;
  c = mix(c, uFogCol, smoothstep(uFogNear + 25.0, uFogFar, vDist) * 0.9);
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.NormalBlending
  });
}
async function loadCloudAtlas() {
  try { const url = new URL('圖/雲圖集.webp?v=20270102123155', BASE).href; let tx; for (let i = 0; !tx; i++) { try { tx = await new THREE.TextureLoader().loadAsync(url); } catch (e) { if (i >= 3) throw e; await new Promise(r => setTimeout(r, 500 * (i + 1))); } } tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 2; return tx; }
  catch (e) { /* 備用：程式畫的柔邊圓（載入失敗例外） */
    console.warn('[畫面3D] 雲圖集載入失敗，改用備用圓形', e?.message || e);
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const g = cv.getContext('2d');
    for (let i = 0; i < 8; i++) { const x = (i % 4) * 64 + 32, y = Math.floor(i / 4) * 64 + 32, gr = g.createRadialGradient(x, y, 4, x, y, 30); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(230,236,245,0)'); g.fillStyle = gr; g.fillRect(x - 32, y - 32, 64, 64); }
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; return tx;
  }
}

/* 原圖左右、上下邊不相接：載入時做成可無縫拼接（先左右、再上下，各把錯開半張的自己疊在邊緣帶），
   取代鏡像重複——鏡像軸剛好在畫面正中央，沙紋會左右對稱成 V 字 */
function seamless(img) {
  try { const W = img.width, H = img.height; if (!W || !H) return null;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const pass = horiz => { const a = g.getImageData(0, 0, W, H), d = a.data, o = new Uint8ClampedArray(d);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const u = horiz ? x / (W - 1) : y / (H - 1), e = Math.abs(2 * u - 1), w = e < 0.55 ? 0 : e > 1 ? 1 : (e - 0.55) / 0.45, ww = w * w * (3 - 2 * w); if (!ww) continue;
        const sx = horiz ? (x + (W >> 1)) % W : x, sy = horiz ? y : (y + (H >> 1)) % H, i = (y * W + x) * 4, j = (sy * W + sx) * 4;
        for (let k = 0; k < 3; k++) o[i + k] = d[i + k] + (d[j + k] - d[i + k]) * ww; }
      a.data.set(o); g.putImageData(a, 0, 0); };
    pass(true); pass(false); return new THREE.CanvasTexture(c); } catch (e) { return null; }
}
async function loadLand() { /* 沙地、雪地貼圖：由 Tripo 地形模型正上方算圖而來 */
  const one = async (i, f) => { for (let k = 0; k < 3; k++) { try { const t0 = await new THREE.TextureLoader().loadAsync(new URL(f, BASE).href); const t = seamless(t0.image) || t0;
      t.wrapS = t.wrapT = t === t0 ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; landTex[i] = t; return; } catch (e) { await new Promise(r => setTimeout(r, 400 * (k + 1))); } } console.warn('[畫面3D] 地面貼圖載入失敗：' + f); };
  await Promise.all([one(1, '圖/沙地.webp?v=20270102123155'), one(2, '圖/雪地.webp?v=20270102123155')]);
}
/* 依三角形重心 z 把模型拆成前後兩份（螺旋槳前後排葉片） */
function splitPart(part, zCut) {
  const g = part.geo, pos = g.attributes.position, idx = g.index ? g.index.array : null, n = idx ? idx.length : pos.count, A = [], Bq = [];
  for (let i = 0; i < n; i += 3) { const a = idx ? idx[i] : i, b = idx ? idx[i + 1] : i + 1, c = idx ? idx[i + 2] : i + 2;
    ((pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 > zCut ? A : Bq).push(a, b, c); }
  const mk = list => { const ng = new THREE.BufferGeometry(); for (const k in g.attributes) ng.setAttribute(k, g.attributes[k]); ng.setIndex(list); ng.computeBoundingBox(); ng.computeBoundingSphere();
    return { name: part.name, geo: ng, map: part.map, box: ng.boundingBox.clone(), tris: list.length / 3, fallback: part.fallback }; };
  return [mk(A), mk(Bq)];
}

/* ───────── 實例批次 ───────── */
class Inst {
  constructor(part, material, cap, order = 0) {
    const g = new THREE.BufferGeometry(); g.index = part.geo.index;
    for (const k in part.geo.attributes) g.setAttribute(k, part.geo.attributes[k]);
    this.iA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2); this.iA.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', this.iA);
    this.mesh = new THREE.InstancedMesh(g, material, cap); this.mesh.frustumCulled = false; this.mesh.renderOrder = order;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.cap = cap; this.n = 0; this.part = part; this.mesh.count = 0;
  }
  begin() { this.n = 0; }
  add(m, r = 1, g = 1, b = 1, a = 1, e = 0) {
    if (this.n >= this.cap) return false; const i = this.n++;
    m.toArray(this.mesh.instanceMatrix.array, i * 16);
    const c = this.mesh.instanceColor.array; c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b;
    this.iA.array[i * 2] = a; this.iA.array[i * 2 + 1] = e; return true;
  }
  end() {
    this.mesh.count = this.n;
    if (this.n) { this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, this.n * 16); this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.clearUpdateRanges(); this.mesh.instanceColor.addUpdateRange(0, this.n * 3); this.mesh.instanceColor.needsUpdate = true;
      this.iA.clearUpdateRanges(); this.iA.addUpdateRange(0, this.n * 2); this.iA.needsUpdate = true; }
  }
  get tris() { return this.n * this.part.tris; }
}

/* ───────── 粒子模擬（固定陣列、環狀覆寫，不每格建物件） ───────── */
const F = { px: 0, py: 1, pz: 2, vx: 3, vy: 4, vz: 5, age: 6, life: 7, s0: 8, s1: 9, rx: 10, ry: 11, rz: 12, wx: 13, wy: 14, wz: 15, r: 16, g: 17, b: 18, a0: 19, grav: 20, drag: 21, str: 22, sy: 23, ex: 24, fin: 25, scr: 26, sz: 27 };
const NF = 28;
class Sim {
  constructor(inst, opt = {}) { this.inst = inst; this.cap = inst.cap; this.d = new Float32Array(this.cap * NF); this.head = 0; this.alive = 0; this.opt = opt; }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a0, o = {}) {
    const i = this.head; this.head = (this.head + 1) % this.cap; const d = this.d, k = i * NF;
    d[k] = x; d[k + 1] = y; d[k + 2] = z; d[k + 3] = vx; d[k + 4] = vy; d[k + 5] = vz; d[k + 6] = -(o.delay || 0); d[k + 7] = life; d[k + 8] = s0; d[k + 9] = s1;
    d[k + 10] = o.rx ?? Math.random() * 6.28; d[k + 11] = o.ry ?? Math.random() * 6.28; d[k + 12] = o.rz ?? Math.random() * 6.28;
    d[k + 13] = o.wx ?? 0; d[k + 14] = o.wy ?? 0; d[k + 15] = o.wz ?? 0; d[k + 16] = r; d[k + 17] = g; d[k + 18] = b; d[k + 19] = a0;
    d[k + 20] = o.grav ?? 0; d[k + 21] = o.drag ?? 0; d[k + 22] = o.str ?? 0; d[k + 23] = o.sy ?? 1; d[k + 24] = o.ex ?? 0; d[k + 25] = o.fin ?? 0.08; d[k + 26] = o.scr ?? 1; d[k + 27] = o.sz ?? 1;
  }
  update(dt, dz, bud) {
    const d = this.d, I = this.inst; I.begin(); const pt = I.part.tris;
    for (let i = 0; i < this.cap; i++) {
      const k = i * NF; if (d[k + 7] <= 0) continue;
      d[k + 6] += dt; const age = d[k + 6]; if (age < 0) continue; const life = d[k + 7];
      if (age >= life) { d[k + 7] = 0; continue; }
      const drag = Math.max(0, 1 - d[k + 21] * dt);
      d[k + 3] *= drag; d[k + 4] = d[k + 4] * drag + d[k + 20] * dt; d[k + 5] *= drag;
      d[k] += d[k + 3] * dt; d[k + 1] += d[k + 4] * dt; d[k + 2] += d[k + 5] * dt + dz * d[k + 26];
      d[k + 10] += d[k + 13] * dt; d[k + 11] += d[k + 14] * dt; d[k + 12] += d[k + 15] * dt;
      const t = age / life, e = 1 - (1 - t) * (1 - t);
      const s = d[k + 8] + (d[k + 9] - d[k + 8]) * e;
      const a = d[k + 19] * Math.min(1, age / d[k + 25]) * (1 - t) * (1 - t * 0.3);
      tmpV.set(d[k], d[k + 1], d[k + 2]);
      if (d[k + 22] > 0) { /* 沿速度拉長 */
        tmpV2.set(d[k + 3], d[k + 4], d[k + 5]); const sp = tmpV2.length();
        if (sp > 1e-4) tmpQ.setFromUnitVectors(Z_AXIS, tmpV2.multiplyScalar(1 / sp)); else tmpQ.identity();
        tmpS.set(s, s, s * (1 + sp * d[k + 22]));
      } else { tmpE.set(d[k + 10], d[k + 11], d[k + 12]); tmpQ.setFromEuler(tmpE); tmpS.set(s, s * d[k + 23], s * d[k + 27]); }
      tmpM.compose(tmpV, tmpQ, tmpS);
      if (bud) { if (bud.v < pt) continue; bud.v -= pt; }
      I.add(tmpM, d[k + 16], d[k + 17], d[k + 18], this.opt.lit ? 0 : a, d[k + 24]);
    }
    I.end();
  }
}

/* ───────── 模型載入與正規化 ───────── */
async function loadGLTFLoader() {
  try { return (await import('./three/jsm/loaders/GLTFLoader.js')).GLTFLoader; } catch (e) { /* 沒有 importmap：改寫 'three' 匯入 */ }
  const threeURL = new URL('three/three.module.js', BASE).href;
  const fix = s => s.replace(/from\s*['"]three['"]/g, `from '${threeURL}'`);
  const bgu = fix(await (await fetch(new URL('three/jsm/utils/BufferGeometryUtils.js', BASE))).text());
  const bguURL = URL.createObjectURL(new Blob([bgu], { type: 'text/javascript' }));
  const src = fix(await (await fetch(new URL('three/jsm/loaders/GLTFLoader.js', BASE))).text()).replace(/from\s*['"]\.\.\/utils\/BufferGeometryUtils\.js['"]/, `from '${bguURL}'`);
  return (await import(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))).GLTFLoader;
}
const NOSE_ROT = { '+Z': 0, '+X': -Math.PI / 2, '-X': Math.PI / 2, '-Z': Math.PI };
function normalize(name, geo, map) {
  const cfg = MODEL[name];
  geo.applyMatrix4(new THREE.Matrix4().makeRotationY(NOSE_ROT[cfg.nose] ?? 0));
  if (cfg.level) { /* 模型本身斜著放：用頂點分布找出長軸，轉成水平朝 +Z */
    const p = geo.attributes.position, n = p.count; let my = 0, mz = 0, yy = 0, zz = 0, yz = 0;
    for (let i = 0; i < n; i++) { my += p.getY(i) / n; mz += p.getZ(i) / n; }
    for (let i = 0; i < n; i++) { const y = p.getY(i) - my, z = p.getZ(i) - mz; yy += y * y; zz += z * z; yz += y * z; }
    geo.applyMatrix4(new THREE.Matrix4().makeRotationX(0.5 * Math.atan2(2 * yz, zz - yy)));
  }
  geo.computeBoundingBox(); const b = geo.boundingBox, sz = b.getSize(new THREE.Vector3());
  const meas = { x: sz.x, y: sz.y, z: sz.z, xz: Math.max(sz.x, sz.z), max: Math.max(sz.x, sz.y, sz.z) }[cfg.fit] || 1;
  const s = cfg.size / meas, c = b.getCenter(new THREE.Vector3());
  const off = new THREE.Vector3(-c.x, -c.y, -c.z);
  if (cfg.anchor === 'base') off.y = -b.min.y; if (cfg.anchor === 'maxZ') off.z = -b.max.z;
  geo.translate(off.x, off.y, off.z); geo.scale(s, s, s);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  return { name, geo, map, box: geo.boundingBox.clone(), tris, fallback: false };
}
function fallbackPart(name) {
  const cfg = MODEL[name]; let g;
  if (cfg.kind === 'jet') { g = new THREE.ConeGeometry(0.35, 1, 6); g.rotateX(Math.PI / 2); }
  else if (cfg.kind === 'sea') g = new THREE.PlaneGeometry(1, 1, 24, 24).rotateX(-Math.PI / 2);
  else if (name === '尾焰' || name === '曳光彈') { g = new THREE.ConeGeometry(0.3, 1, 8); g.rotateX(-Math.PI / 2); }
  else g = new THREE.IcosahedronGeometry(0.5, 1);
  const tex = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1); tex.needsUpdate = true; tex.colorSpace = THREE.SRGBColorSpace;
  const p = normalize(name, g, tex); p.fallback = true; return p;
}
async function loadParts(onProgress) {
  const GLTFLoader = await loadGLTFLoader();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const names = Object.keys(MODEL); let done = 0;
  await Promise.all(names.map(async n => {
    try {
      let gl, err; for (let k = 0; k < 3 && !gl; k++) { try { gl = await loader.loadAsync(new URL('模型/' + n + '.glb?v=20270102123155', BASE).href); } catch (e) { err = e; await new Promise(r => setTimeout(r, 300 + k * 500)); } }
      if (!gl) throw err;
      let mesh = null; gl.scene.updateMatrixWorld(true); gl.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
      if (!mesh) throw new Error('沒有網格');
      const g = mesh.geometry.clone();
      for (const k of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv'].includes(k)) { g.deleteAttribute(k); continue; }
        const a = g.attributes[k]; /* 壓縮檔是量化整數，先轉浮點再縮放，否則會被夾在 ±1 */
        if (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array)) { const n = a.count, sz = a.itemSize, f = new Float32Array(n * sz);
          for (let i = 0; i < n; i++) for (let j = 0; j < sz; j++) f[i * sz + j] = a.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, sz)); }
      }
      g.applyMatrix4(mesh.matrixWorld);
      const map = mesh.material.map || null; if (map) { map.anisotropy = 4; }
      parts[n] = normalize(n, g, map || fallbackPart(n).map);
    } catch (e) { console.warn('[畫面3D] 模型缺少或載入失敗，改用簡單形狀：' + n, e?.message || e); parts[n] = fallbackPart(n); }
    done++; onProgress && onProgress(0.1 + 0.8 * done / names.length);
  }));
}

/* ───────── 場景物件 ───────── */
const B = {}; /* 批次 */
const S = {}; /* 粒子 */
let sky, overlay, hemi, sun, flashLight, envTargets = [], cloudAtlas = null;
const PUFF_CAP = 280;
/* 雲圖集每格雲朵實際範圍（u0,u1,v0,v1，v 由下往上，外加 0.03 邊）：方片只蓋這塊，填色面積約減半 */
const PUFF_BOX = [[0.131, 0.844, 0.088, 0.771], [0.129, 0.895, 0.285, 0.686], [0.141, 0.865, 0.105, 0.781], [0.121, 0.887, 0.279, 0.709],
  [0.111, 0.875, 0.113, 0.861], [0.117, 0.783, 0.09, 0.803], [0.18, 0.848, 0.199, 0.77], [0.121, 0.873, 0.217, 0.711]].map(b => [Math.max(0, b[0] - 0.03), Math.min(1, b[1] + 0.03), Math.max(0, b[2] - 0.03), Math.min(1, b[3] + 0.03)]);
const PUFF_AREA = PUFF_BOX.map(b => (b[1] - b[0]) * (b[3] - b[2]));
function fullscreenMat(frag, uniforms) {
  return new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, transparent: true,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: frag });
}
function buildScene() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.5, 600);
  hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.5); scene.add(hemi);
  sun = new THREE.DirectionalLight(0xffffff, 3); scene.add(sun); scene.add(sun.target);
  flashLight = new THREE.PointLight(0xffa050, 0, 30, 1.6); scene.add(flashLight);
  scene.fog = new THREE.Fog(0xcccccc, 70, 190);

  /* 天空底色（程式負責的部分）：依畫面高度做鈷藍→淡青白漸層，太陽柔光暈 */
  sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fullscreenMat(`
    uniform vec3 uZen, uMid, uHor, uFog; uniform float uHorY, uAsp; uniform vec2 uSunP; uniform vec3 uSunC; uniform float uSunA, uFlashL; varying vec2 vP;
    void main(){ float t = clamp((vP.y - uHorY) / max(0.01, 1.0 - uHorY), 0.0, 1.0);
      vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.22, t)); c = mix(c, uZen, smoothstep(0.2, 0.9, t));
      c += vec3(0.5, 0.58, 0.75) * uFlashL * 0.5 * (0.5 + t); /* 閃電：地平線處 0.25 */
      c = mix(uFog, c, smoothstep(-0.03, 0.04, vP.y - uHorY)); /* 地平線以下＝霧色（含閃電，線性空間算一次，海面淡出共用同一色） */
      vec2 d = (vP - uSunP) * vec2(uAsp, 1.0); float r = length(d);
      c += uSunC * (exp(-r * r * 30.0) * 0.6 + exp(-r * 4.0) * 0.18) * uSunA + uSunC * (1.0 - smoothstep(0.02, 0.045, r)) * 2.0 * uSunA;
      gl_FragColor = vec4(c, 1.0); #include <colorspace_fragment>
    }`.replace('#include <colorspace_fragment>', '\n#include <colorspace_fragment>\n'), {
    uZen: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uFog: U.uFogFl, uHorY: { value: 0.66 }, uAsp: { value: 1 },
    uSunP: { value: new THREE.Vector2(0, 2) }, uSunC: { value: new THREE.Color() }, uSunA: { value: 1 }, uFlashL: U.uFlashL }));
  sky.renderOrder = -100; sky.frustumCulled = false; sky.material.transparent = false; scene.add(sky);

  /* 前景光影：太陽眩光（柔和整片光暈）、閃光、受傷紅閃 */
  overlay = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fullscreenMat(`
    uniform vec2 uSunP; uniform vec3 uSunC; uniform float uGlare, uAsp, uFlash, uRed; uniform vec3 uFlashC; varying vec2 vP;
    void main(){ vec2 d = (vP - uSunP) * vec2(uAsp, 1.0); float r = length(d);
      vec3 c = uSunC * (exp(-r * 1.6) * 0.55 + exp(-r * r * 6.0) * 0.45) * uGlare;
      c += uFlashC * uFlash;
      float vig = smoothstep(0.35, 1.25, length(vP * vec2(uAsp * 0.8, 1.0)));
      c += vec3(0.9, 0.05, 0.02) * uRed * (0.25 + vig);
      float a = clamp(max(max(c.r, c.g), c.b), 0.0, 1.0);
      gl_FragColor = vec4(c, 0.0);
    }`, { uSunP: { value: new THREE.Vector2() }, uSunC: { value: new THREE.Color() }, uGlare: { value: 0.3 }, uAsp: { value: 1 }, uFlash: { value: 0 }, uFlashC: { value: new THREE.Color(1, 1, 1) }, uRed: { value: 0 } }));
  overlay.material.blending = THREE.CustomBlending; overlay.material.blendSrc = THREE.OneFactor; overlay.material.blendDst = THREE.OneFactor;
  overlay.renderOrder = 1000; overlay.frustumCulled = false; scene.add(overlay);

  const P = parts;
  /* 場景層 */
  B.sea = new Inst(P.海面, seaMaterial(P.海面.map), 24, -50);
  B.isl0 = new Inst(P.小島, litMaterial(P.小島.map, { metal: 0, rough: 0.9, env: 0.3, rim: 0.3 }), 4, -40);
  B.isl1 = new Inst(P.基地島, litMaterial(P.基地島.map, { metal: 0.05, rough: 0.85, env: 0.3, rim: 0.3 }), 3, -40);
  const quad = { geo: new THREE.PlaneGeometry(1, 1), tris: 2, map: cloudAtlas, box: new THREE.Box3() };
  B.puff = new Inst(quad, puffMaterial(cloudAtlas), PUFF_CAP, -20);
  /* 船在海面上（雲下），不透明、寫深度；雲片在船附近讓開 */
  B.warship = new Inst(P.驅逐艦, litMaterial(P.驅逐艦.map, { metal: 0.35, rough: 0.55 }), 8, -45);
  B.巨型戰艦 = new Inst(P.巨型戰艦, litMaterial(P.巨型戰艦.map, { metal: 0.35, rough: 0.55 }), 1, -45);
  B.飛彈快艇 = new Inst(P.飛彈快艇, litMaterial(P.飛彈快艇.map, { metal: 0.35, rough: 0.55 }), 10, -45);
  for (const [k, n] of [['陸上戰艦', 1], ['飛彈車', 8], ['岩山', 5], ['雪峰', 5]]) B[k] = new Inst(P[k], litMaterial(P[k].map, k === '岩山' || k === '雪峰' ? { metal: 0, rough: 0.92, env: 0.3, rim: 0.25 } : { metal: 0.3, rough: 0.6 }), n, n === 5 ? -46 : -45);
  B.wake = new Inst(P.水花, fxMaterial('SMOKE', P.水花.map), 20, -44);
  S.wake = new Sim(B.wake);
  /* 飛機 */
  for (const k of ['F16', 'F22', 'F35', 'Su35', '無人機', 'Tu95', '首領', '隱形轟炸機', '空天戰機', 'Su57', '僚機']) B[k] = new Inst(P[k], litMaterial(P[k].map, { metal: 0.5, rough: 0.48, env: 0.6 }), k === '首領' || k === '隱形轟炸機' || k === '空天戰機' ? 2 : k.startsWith('F') ? 2 : 40, 0);
  for (const [a, src, k] of PLAYER_ALT) { const g = P[src].geo.clone(); g.scale(k, k, k); g.computeBoundingBox();
    P[a] = { ...P[src], name: a, geo: g, box: g.boundingBox.clone() }; if (NOZZLE[src]) NOZZLE[a] = NOZZLE[src].map(n => n.map(v => v * k));
    B[a] = new Inst(P[a], litMaterial(P[a].map, { metal: 0.5, rough: 0.48, env: 0.6 }), 2, 0); }
  { const [pf, pb] = splitPart(P.螺旋槳, -0.1); const pm = fxMaterial('BLUR', P.螺旋槳.map); B.prop = new Inst(pf, pm, 60, 3); B.propB = new Inst(pb, pm, 60, 3); }
  B.items = { wing: new Inst(P.僚機, litMaterial(P.僚機.map, { metal: 0.3, rough: 0.5 }), 8, 0), shield: new Inst(P.護盾, litMaterial(P.護盾.map, { metal: 0.3, rough: 0.5 }), 8, 0), power: new Inst(P.強化, litMaterial(P.強化.map, { metal: 0.3, rough: 0.5 }), 24, 0), repair: new Inst(P.維修, litMaterial(P.維修.map, { metal: 0.3, rough: 0.5 }), 24, 0), bomb: new Inst(P.炸彈, litMaterial(P.炸彈.map, { metal: 0.4, rough: 0.5 }), 24, 0) };
  B.missile = new Inst(P.飛彈, litMaterial(P.飛彈.map, { metal: 0.4, rough: 0.45 }), 96, 0); /* 修正1 L5：玩家飛彈容量加大（實測尖峰 66 枚） */
  for (const k of ['巡弋飛彈', '反艦飛彈', '極音速飛彈', '響尾蛇飛彈', 'JSM飛彈']) B[k] = new Inst(P[k], litMaterial(P[k].map, { metal: 0.35, rough: 0.5 }), k === '響尾蛇飛彈' ? 96 : k === 'JSM飛彈' ? 64 : 32, 12);
  B.jdam = new Inst(P.炸彈, litMaterial(P.炸彈.map, { metal: 0.4, rough: 0.5 }), 30, 0);
  /* 特效 */
  B.debris = new Inst(P.殘骸, litMaterial(P.殘骸.map, { metal: 0.5, rough: 0.6 }), 40, 0); S.debris = new Sim(B.debris, { lit: true });
  B.smoke = new Inst(P.黑煙, fxMaterial('SMOKE', P.黑煙.map), 110, 6); S.smoke = new Sim(B.smoke);
  B.vapor = new Inst(P.雲, fxMaterial('SMOKE', P.雲.map), 40, 6); S.vapor = new Sim(B.vapor);
  B.splash = new Inst(P.水花, fxMaterial('SMOKE', P.水花.map), 50, -3); S.splash = new Sim(B.splash);
  B.fire = new Inst(P.火球, fxMaterial('FIRE', P.火球.map, { colB: 0xd2401a }), 60, 7); S.fire = new Sim(B.fire);
  B.spark = new Inst(P.砲彈, fxMaterial('FIRE', P.砲彈.map, { colB: 0xff6a10, tex: 0.1 }), 160, 8); S.spark = new Sim(B.spark);
  const fr = P.火球.box.getSize(new THREE.Vector3()); B.ring = new Inst(P.火球, fxMaterial('RING', P.火球.map, { r: Math.max(fr.x, fr.z) / 2, side: THREE.DoubleSide }), 20, 8); S.ring = new Sim(B.ring);
  B.flame = new Inst(P.尾焰, fxMaterial('FLAME', P.尾焰.map, { len: Math.max(0.01, -P.尾焰.box.min.z), colB: 0xff7a2a }), 320, 9);
  B.glow = new Inst(P.砲彈, fxMaterial('FIRE', P.砲彈.map, { colB: 0xffa040, tex: 0.1 }), 60, 9);
  /* 子彈：永遠最上層、不被雲或爆炸擋住 */
  TRACER_W = Math.max(0.01, P.曳光彈.box.max.x - P.曳光彈.box.min.x); /* 光束寬度換算用 */
  B.shot = new Inst(P.曳光彈, fxMaterial('TRACER', P.曳光彈.map, { depthTest: false }), 620, 20);
  B.orb = new Inst(P.砲彈, fxMaterial('BULLET', P.砲彈.map, { depthTest: false }), 300, 22);
  B.needle = new Inst(P.敵飛彈, fxMaterial('BULLET', P.敵飛彈.map, { depthTest: false }), 200, 22);
  for (const k in B) { const v = B[k]; if (v instanceof Inst) scene.add(v.mesh); else for (const j in v) scene.add(v[j].mesh); }
}

/* 反射用環境圖：只給金屬反光用，不直接顯示 */
function buildEnv() {
  const pm = new THREE.PMREMGenerator(renderer);
  envTargets = STAGES.map(s => {
    const es = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { a: { value: new THREE.Color(s.zen) }, b: { value: new THREE.Color(s.hor) }, c: { value: new THREE.Color(s.cloud).multiplyScalar(0.8) }, sd: { value: new THREE.Vector3(...s.sun).normalize() }, sc: { value: new THREE.Color(s.sunCol).multiplyScalar(s.sunI * 2) } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 a, b, c, sd, sc; varying vec3 vD; void main(){ float y = vD.y; vec3 col = y > 0.0 ? mix(b, a, pow(y, 0.5)) : mix(b, c, min(1.0, -y * 3.0)); col += sc * pow(max(dot(vD, sd), 0.0), 300.0); gl_FragColor = vec4(col, 1.0); }' });
    es.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
    return pm.fromScene(es, 0.02).texture;
  });
  pm.dispose();
}

/* ───────── 鏡頭：機尾後上方斜看＋鏡頭位移＋彎曲地平線 ───────── */
const CAM = { elev: 50 * Math.PI / 180, dist: 50, skyFrac: 0.17, topFrac: 0.245, botFrac: 0.03, cloudY: -8.5 };
function camSpace(x, y, z, pos, ax, up) { const vx = x - pos.x, vy = y - pos.y, vz = z - pos.z; const zc = vx * ax.x + vy * ax.y + vz * ax.z; return [vx / zc, (vy * up.y + vz * up.z) / zc, zc]; }
function setupPlayCamera(aspect) {
  const e = CAM.elev, pos = new THREE.Vector3(0, CAM.dist * Math.sin(e), CAM.dist * Math.cos(e));
  const ax = new THREE.Vector3(0, -Math.sin(e), -Math.cos(e)), up = new THREE.Vector3(0, Math.cos(e), -Math.sin(e));
  const pts = [[-9.6, 0, -12.6], [9.6, 0, -12.6], [-9.6, 0, 12.8], [9.6, 0, 12.8], [-9.6, 1.2, -12.6], [9.6, -1, 12.8]].map(p => camSpace(p[0], p[1], p[2], pos, ax, up));
  const ymax = Math.max(...pts.map(p => p[1])), ymin = Math.min(...pts.map(p => p[1])), xm = Math.max(...pts.map(p => Math.abs(p[0])));
  const Sv = (ymax - ymin) / (1 - CAM.topFrac - CAM.botFrac), Sh = 2 * xm / (aspect * 0.97), Sz = Math.max(Sv, Sh);
  const extra = Sz - (ymax - ymin) - (CAM.topFrac + CAM.botFrac) * Sz;
  const top = ymax + CAM.topFrac * Sz + extra * 0.3, bottom = top - Sz;
  st.camBase.copy(pos); st.camTarget.set(0, 0, 0);
  camera.position.copy(pos); camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const n = camera.near; camera.projectionMatrix.makePerspective(-aspect * Sz / 2 * n, aspect * Sz / 2 * n, top * n, bottom * n, n, camera.far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  /* 找彎曲係數：讓雲海地平線落在畫面上緣 skyFrac 處 */
  const want = top - CAM.skyFrac * Sz;
  const horizon = c => { let best = -1e9; for (let d = 0; d < 500; d += 1.5) { const z = U.uBendZ.value - d; const p = camSpace(0, CAM.cloudY + 4 - c * d * d, z, pos, ax, up); if (p[2] > 0) best = Math.max(best, p[1]); } return best; };
  let lo = 0.0005, hi = 0.2; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (horizon(mid) > want) lo = mid; else hi = mid; }
  U.uBend.value = (lo + hi) / 2; U.uBendMode.value = 0;
  st.horizonNdc = 1 - 2 * CAM.skyFrac;
  st.camTop = top; st.camSz = Sz;
}
function setupTitleCamera(aspect, t) {
  const a = 2.35 + t * 0.16, r = aspect < 1 ? 8.6 : 7.0, el = 0.36 + Math.sin(t * 0.21) * 0.06;
  camera.position.set(Math.sin(a) * r * Math.cos(el), Math.sin(el) * r + 0.4, Math.cos(a) * r * Math.cos(el));
  camera.up.set(0, 1, 0); camera.lookAt(0, aspect < 1 ? -0.9 : -0.6, 0); camera.updateMatrixWorld(true);
  camera.fov = aspect < 1 ? 46 : 36; camera.aspect = aspect; camera.updateProjectionMatrix();
  { const e = camera.projectionMatrix.elements; e[8] -= st.tvx || 0; e[9] -= st.tvy || 0; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); } /* 標題子頁開著時，座機往空出的那一側移（NDC） */
  U.uBendMode.value = 1; U.uBendC.value.set(camera.position.x, camera.position.z); U.uBendR.value = 16; U.uBend.value = 0.012;
  /* 地平線：沿鏡頭水平方向找彎曲雲海最高投影點 */
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); let best = -2;
  for (let d = 0; d < 300; d += 2) { const dd = Math.max(0, d - 16); tmpV.set(camera.position.x + fwd.x * d, CAM.cloudY - 0.012 * dd * dd, camera.position.z + fwd.z * d).project(camera); if (tmpV.z < 1) best = Math.max(best, tmpV.y); }
  st.horizonNdc = best;
}

/* ───────── 座標換算 ───────── */
const WX = x => x / 40, WZ = y => (y - 480) / 40;
function seaProject(X, Z, Yt, out) { /* 沿鏡頭視線找與「彎曲後」海面的交點，讓海上物件畫出來剛好在判定點的視線上 */
  const c = st.camBase; const dx = X - c.x, dy = -c.y, dz = Z - c.z; const t0 = (Yt - c.y) / dy;
  const g = t => { const z = c.z + dz * t, d = Math.max(0, U.uBendZ.value - z); return (c.y + dy * t) - (Yt - U.uBend.value * d * d); };
  let t = t0; if (!U.uBendMode.value && g(t0) > 1e-4) { /* 由近往遠掃，找視線第一次碰到彎曲海面的位置 */
    let lo = t0, hi = -1; for (let k = 1; k <= 80; k++) { const tk = t0 * (1 + k * 0.025); if (g(tk) <= 0) { hi = tk; break; } lo = tk; }
    if (hi > 0) { for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (g(m) > 0) lo = m; else hi = m; } t = (lo + hi) / 2; }
    else { /* 視線從彎曲海面的海平線上方掠過（橫向場地最上緣）：取最貼近海面的那一點，但船身放在視線上（稍微離開海面、在霧裡），
              畫面上船心＝判定點，剛進場可被打到時看到的船和判定圈重合；往下開到有交點時 g→0，位置連續不跳 */
      let a = t0, b2 = t0 * 3; for (let k = 0; k < 40; k++) { const m1 = a + (b2 - a) / 3, m2 = b2 - (b2 - a) / 3; if (g(m1) < g(m2)) b2 = m2; else a = m1; } t = (a + b2) / 2;
      const z = c.z + dz * t, d = Math.max(0, U.uBendZ.value - z); out.set(c.x + dx * t, c.y + dy * t + U.uBend.value * d * d, z); return t; } }
  out.set(c.x + dx * t, Yt, c.z + dz * t); return t;
}
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/* ───────── 公開介面 ───────── */
export async function init(canvas, onProgress) {
  onProgress && onProgress(0.02);
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  if (!renderer.getContext()) throw new Error('WebGL 無法使用');
  /* WebGL 畫面遺失／恢復：three 會自己重建狀態；反射環境圖（render target）內容會丟失，恢復後重建 */
  canvas.addEventListener('webglcontextlost', () => { ctxLost = true; }, false);
  canvas.addEventListener('webglcontextrestored', () => { ctxLost = false; ctxGen++; if (!isReady) return;
    const old = envTargets; try { buildEnv(); for (const t of old) t && t.dispose && t.dispose(); } catch (e) { console.warn('[畫面3D] 恢復後重建環境圖失敗', e); }
    if (scene) scene.environment = envTargets[Math.max(0, st.stage)] || null; }, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  st.prMax = Math.min(window.devicePixelRatio || 1, 2); st.pr = st.prMax; renderer.setPixelRatio(st.pr);
  await loadParts(onProgress); cloudAtlas = await loadCloudAtlas(); await loadLand();
  buildScene(); buildEnv();
  resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  applyStage(0);
  /* 先編譯所有著色器，避免第一次爆炸時卡頓 */
  for (const k in B) { const v = B[k]; (v instanceof Inst ? [v] : Object.values(v)).forEach(i => i.mesh.count = 1); }
  renderer.compile(scene, camera);
  for (const k in B) { const v = B[k]; (v instanceof Inst ? [v] : Object.values(v)).forEach(i => i.mesh.count = 0); }
  isReady = true; onProgress && onProgress(1);
}
/* 第四批：座艙畫面共用（同一個 renderer／WebGL context、已載入的 Tripo 模型與貼圖、材質工廠）。只讀取，不改這裡的畫面狀態 */
function newUniforms() { const o = {}; for (const k in U) { const v = U[k].value; o[k] = { value: v && v.clone ? v.clone() : v }; } return o; }
async function loadExtra(file) { /* 額外模型（座艙.glb）：失敗回傳 null，不改用備用形狀 */
  try { const GLTFLoader = await loadGLTFLoader(); const gl = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL(file, BASE).href);
    gl.scene.updateMatrixWorld(true); const out = [];
    gl.scene.traverse(o => { if (!o.isMesh) return; const g = o.geometry.clone();
      for (const k of Object.keys(g.attributes)) { if (!['position', 'normal', 'uv'].includes(k)) { g.deleteAttribute(k); continue; }
        const a = g.attributes[k]; if (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array)) { const n = a.count, sz = a.itemSize, f = new Float32Array(n * sz);
          for (let i = 0; i < n; i++) for (let j = 0; j < sz; j++) f[i * sz + j] = a.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, sz)); } }
      g.applyMatrix4(o.matrixWorld); if (!g.attributes.normal) g.computeVertexNormals(); out.push({ geo: g, map: o.material && o.material.map || null }); });
    return out.length ? out : null; } catch (e) { return null; } }
/* 第四批 M4／M5：主畫面的畫面狀態。ctx()＝{ lost, gen }；ready()＝恢復後（或初始化後）已成功畫出一幀 */
export function ctx() { return { lost: !!renderer && (ctxLost || renderer.getContext().isContextLost()), gen: ctxGen }; }
export function ready() { return isReady && !ctx().lost && drawGen === ctxGen; }
export function shared() {
  if (!isReady) return null;
  return { THREE, renderer, canvas: renderer.domElement, parts, cloudAtlas, get envTargets() { return envTargets; }, ctx: () => ({ lost: ctxLost || renderer.getContext().isContextLost(), gen: ctxGen }), STAGES, MODEL, NOZZLE, PROPS, PUFF_BOX, JET_FILE, ENEMY_FILE,
    Inst, Sim, litMaterial, fxMaterial, newUniforms, loadExtra, BEND_GLSL, FOG_GLSL,
    mainExposure: () => STAGES[Math.max(0, st.stage)]?.exp ?? 1, mainPixelRatio: () => st.pr };
}
export function resize(w, h) {
  if (!renderer) return; st.w = Math.max(1, w); st.h = Math.max(1, h); st.aspect = st.w / st.h;
  renderer.setSize(st.w, st.h, false);
  if (camera) setupPlayCamera(st.aspect);
  if (sky) { sky.material.uniforms.uAsp.value = st.aspect; overlay.material.uniforms.uAsp.value = st.aspect; }
}
export function stats() {
  const i = renderer ? renderer.info.render : { calls: 0, triangles: 0 };
  return { calls: i.calls, triangles: i.triangles, maxCalls: st.maxCalls, maxTriangles: st.maxTris, pixelRatio: +st.pr.toFixed(2), puffs: st.puffs || 0, overdraw: +(st.overdraw || 0).toFixed(2), maxOverdraw: +(st.maxOver || 0).toFixed(2) };
}
/* 預覽頁用：列出模型狀態 */
export function debugInfo() { const o = {}; for (const k in parts) o[k] = { tris: parts[k].tris, fallback: parts[k].fallback, size: parts[k].box.getSize(new THREE.Vector3()).toArray().map(v => +v.toFixed(2)) }; return o; }
export function breakdown() { const o = {}; for (const k in B) { const v = B[k]; if (v instanceof Inst) { if (v.n) o[k] = v.n + '×' + v.part.tris + '=' + v.tris; } else for (const j in v) if (v[j].n) o[k + '.' + j] = v[j].tris; } return o; }
const _ts = new THREE.Vector3();
/* 場地座標 → 螢幕像素（CSS px），給甲房畫預警線 */
export function toScreen(x, y) { if (!camera) return [x + st.w / 2, y]; _ts.set(WX(x), 0, WZ(y)).project(camera); return [(_ts.x + 1) / 2 * st.w, (1 - _ts.y) / 2 * st.h]; }
export function galleryParts() { return parts; }
/* 預覽頁除錯：海上物件（驅逐艦）畫出來的中心（已套彎曲）投影到螢幕的位置，應與 toScreen(x,y) 重合 */
export function debugSeaScreen(x, y) { if (!camera) return null; const v = new THREE.Vector3(); seaProject(WX(x), WZ(y), -13.5, v); v.y = bentY(v.x, v.y, v.z); v.project(camera); return [(v.x + 1) / 2 * st.w, (1 - v.y) / 2 * st.h]; }
/* 預覽頁除錯：暫時隱藏某批次 */
export function debugHide(k, v = false) { if (B[k] && B[k].mesh) B[k].mesh.visible = v; }
/* 除錯：物件在畫面上的外形，換回場地座標（沿視線投到 y=0 的場地平面，和 toScreen 同一平面）。
   o.yaw：場地角度（0＝朝下、π＝朝上）；o.roll：側傾；o.sea：放在海面／地面（和繪製相同的縮放）。
   回傳沿車頭方向 along、橫向 perp 的範圍，以及沿機身 n 段切片的左右寬度（場地單位，相對物件中心） */
export function debugFootprint(name, x, y, o = {}) {
  const P = parts[name]; if (!P || !camera) return null; const yaw = o.yaw || 0, M = new THREE.Matrix4(); let sc = 1;
  if (o.sea) { const k = seaProject(WX(x), WZ(y), -13.5, tmpV2); sc = Math.sqrt(k); M.compose(tmpV2.clone(), new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw), new THREE.Vector3(sc, sc, sc)); }
  else M.copy(composeCraft(WX(x), 0, WZ(y), yaw, o.roll || 0));
  const a = P.geo.attributes.position, v = new THREE.Vector3(), d = new THREE.Vector3(), c = camera.position, ax = Math.sin(yaw), az = Math.cos(yaw), pts = [];
  let aMin = 1e9, aMax = -1e9, pMin = 1e9, pMax = -1e9, yMin = 1e9, yMax = -1e9, xMin = 1e9, xMax = -1e9;
  const gY = o.ground ? P.box.min.y + (P.box.max.y - P.box.min.y) * o.ground : 1e9; /* o.ground＝只取離底部這個比例內的頂點（車身底盤外形） */
  for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); if (v.y > gY) continue; v.applyMatrix4(M); v.y = bentY(v.x, v.y, v.z); v.project(camera);
    d.set(v.x, v.y, 0.5).unproject(camera).sub(c); const t = -c.y / d.y, fx = (c.x + d.x * t) * 40 - x, fy = (c.z + d.z * t) * 40 + 480 - y;
    const al = fx * ax + fy * az, pe = fx * az - fy * ax; pts.push(al, pe);
    aMin = Math.min(aMin, al); aMax = Math.max(aMax, al); pMin = Math.min(pMin, pe); pMax = Math.max(pMax, pe); yMin = Math.min(yMin, fy); yMax = Math.max(yMax, fy); xMin = Math.min(xMin, fx); xMax = Math.max(xMax, fx); }
  const n = o.n || 12, prof = []; for (let k = 0; k < n; k++) prof.push([1e9, -1e9]);
  for (let i = 0; i < pts.length; i += 2) { const k = Math.min(n - 1, Math.floor((pts[i] - aMin) / (aMax - aMin + 1e-6) * n)); prof[k][0] = Math.min(prof[k][0], pts[i + 1]); prof[k][1] = Math.max(prof[k][1], pts[i + 1]); }
  const r = v => +v.toFixed(1);
  if (o.pts) return pts; /* 除錯：直接回傳 along、perp 點列 */
  return { sc: r(sc), along: [r(aMin), r(aMax)], perp: [r(pMin), r(pMax)], dx: [r(xMin), r(xMax)], dy: [r(yMin), r(yMax)],
    prof: prof.map((p, k) => [r(aMin + (k + 0.5) * (aMax - aMin) / n), r(p[0]), r(p[1])]) };
}
/* 機庫.js 用：標題子頁開著時把座機移到空出來的地方。x、y 為畫面位移（NDC，-1～1；負 x＝往左、正 y＝往上） */
export function titleView(x = 0, y = 0) { st.tv = { x: +x || 0, y: +y || 0 }; }
export function resetStats() { st.maxCalls = 0; st.maxTris = 0; st.maxOver = 0; }

function applyStage(i) {
  const s = STAGES[Math.max(0, Math.min(STAGES.length - 1, i | 0))]; st.stage = i;
  U.uLandT.value = landTex[s.land || 0] || landTex[1] || landTex[2]; U.uLand.value = s.land && landTex[s.land] ? 1 : 0; st.land = s.land || 0; st.gap0 = s.gap || 0.45; st.gapTh = st.gap0; st.dust = s.dust || [0.95, 0.97, 1];
  const sd = new THREE.Vector3(...s.sun).normalize();
  U.uSunDir.value.copy(sd); U.uSunCol.value.set(s.sunCol).multiplyScalar(s.sunI / 3);
  U.uAmb.value.set(s.hemiS).multiplyScalar(s.hemiI * 1.1); U.uFogCol.value.set(s.fog); U.uFogS.value.copy(U.uFogCol.value).convertLinearToSRGB(); U.uNight.value = s.storm ? 1 : 0; U.uFogNear.value = s.fogN; U.uFogFar.value = s.fogF;
  U.uCloudCol.value.set(s.cloud); U.uCloudSh.value.set(s.cloudSh); U.uSeaCol.value.set(s.sea); U.uGlint.value.set(s.glint[0], s.glint[1]); if (B.puff) B.puff.mesh.material.uniforms.uBack.value = s.back;
  sun.color.set(s.sunCol); sun.intensity = s.sunI; sun.position.copy(sd).multiplyScalar(50); sun.target.position.set(0, 0, 0);
  hemi.color.set(s.hemiS); hemi.groundColor.set(s.hemiG); hemi.intensity = s.hemiI; st.hemiI = s.hemiI;
  scene.fog.color.set(s.fog); scene.fog.near = s.fogN; scene.fog.far = s.fogF;
  scene.environment = envTargets[i] || null;
  const u = sky.material.uniforms; u.uZen.value.set(s.zen); u.uMid.value.set(s.mid); u.uHor.value.set(s.hor); u.uSunC.value.set(s.sunCol);
  overlay.material.uniforms.uSunC.value.set(s.sunCol); st.glare = s.glare;
  renderer.toneMappingExposure = s.exp;
  for (const k of PLAYER_BATCH) if (B[k]) { B[k].mesh.material.userData.pRim.value = s.pRim || 0; B[k].mesh.material.userData.paintK.value = s.paintK ?? 0.3; } /* 只有玩家機 */
}

/* ───────── 事件特效 ───────── */
function explosion(X, Y, Z, size, sea) {
  const s = [0.9, 1.7, 3.0][Math.max(1, Math.min(3, size | 0)) - 1], n = Math.max(1, Math.min(3, size | 0));
  const R = Math.random;
  if (sea) {
    for (let i = 0; i < 2 + n * 2; i++) S.splash.spawn(X + (R() - 0.5) * s, Y, Z + (R() - 0.5) * s, 0, 0, 0, 1.2 + R() * 0.6, 0.4 * s, (1.3 + R() * 0.6) * s, st.dust[0], st.dust[1], st.dust[2], 0.9, { rx: 0, rz: 0, sy: 1.6, fin: 0.05 });
    S.ring.spawn(X, Y + 0.1, Z, 0, 0, 0, 0.7, 0.3 * s, 3.2 * s, 0.9, 0.95, 1, 0.8, { rx: 0, ry: 0, rz: 0, sy: 0.04 });
  }
  for (let i = 0; i < [3, 6, 10][n - 1]; i++) {
    const a = R() * 6.28, r = R() * 0.5 * s;
    S.fire.spawn(X + Math.cos(a) * r, Y + (R() - 0.3) * 0.4 * s, Z + Math.sin(a) * r, Math.cos(a) * 1.5 * s, R() * 1.2, Math.sin(a) * 1.5 * s, 0.5 + R() * 0.45, 0.3 * s, (1.0 + R() * 0.5) * s, 1, 0.72, 0.38, 1, { drag: 2.5, delay: i * 0.025, ex: 0.88, fin: 0.04 }); /* ex＝覆蓋比例：火球以覆蓋為主，疊多團收斂到橘色、不會過曝成白 */
  }
  for (let i = 0; i < [3, 6, 10][n - 1]; i++) {
    const a = R() * 6.28, r = R() * 0.6 * s, g = sea ? 0.75 : 0.13 + R() * 0.08;
    S.smoke.spawn(X + Math.cos(a) * r, Y + 0.2, Z + Math.sin(a) * r, Math.cos(a) * 0.8, 0.6 + R() * 0.5, Math.sin(a) * 0.8, 1.6 + R(), 0.4 * s, (1.6 + R()) * s, g, g, g * 1.05, 0.75, { drag: 1.2, delay: 0.1 + i * 0.03, wy: (R() - 0.5) * 0.6 });
  }
  if (!sea) for (let i = 0; i < [4, 7, 12][n - 1]; i++) {
    const a = R() * 6.28, sp = (3 + R() * 6) * Math.sqrt(s);
    S.debris.spawn(X, Y, Z, Math.cos(a) * sp, (R() * 0.8 + 0.2) * sp * 0.6, Math.sin(a) * sp, 1.2 + R() * 0.8, (0.18 + R() * 0.2) * s, 0.02, 0.9, 0.85, 0.8, 1, { grav: -9, wx: (R() - 0.5) * 12, wy: (R() - 0.5) * 12, wz: (R() - 0.5) * 12, ex: 0.4 });
  }
  /* 橘色火星 */
  for (let i = 0; i < [10, 18, 30][n - 1]; i++) {
    const a = R() * 6.28, b = (R() - 0.3) * 1.5, sp = 4 + R() * 9;
    S.spark.spawn(X, Y, Z, Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp, Math.sin(a) * Math.cos(b) * sp, 0.6 + R() * 0.8, 0.07, 0.03, 1, 0.75, 0.3, 1, { grav: -5, drag: 1.8, str: 0.35, fin: 0.02 });
  }
  if (n >= 2) S.ring.spawn(X, Y, Z, 0, 0, 0, 0.45, 0.4 * s, 3.6 * s, 1, 0.8, 0.5, 0.9, { rx: 0, ry: 0, rz: 0, sy: 0.05 });
  st.boom = Math.max(st.boom || 0, 0.25 * n); flashLight.position.set(X, Y + 1, Z); st.shake = Math.max(st.shake, 0.08 * n);
}
function spark(X, Y, Z) {
  S.fire.spawn(X, Y, Z, 0, 0, 0, 0.18, 0.15, 0.45, 1, 0.95, 0.8, 1, { fin: 0.01 });
  for (let i = 0; i < 4; i++) { const a = Math.random() * 6.28; S.spark.spawn(X, Y, Z, Math.cos(a) * 6, Math.random() * 2, Math.sin(a) * 6, 0.3, 0.05, 0.02, 1, 0.8, 0.4, 1, { drag: 3, str: 0.3, fin: 0.01 }); }
}
/* 換關、回標題、新局：清掉上一段的投彈佇列、震動、閃光與所有特效粒子 */
function clearCombat() {
  st.bombs.length = 0; st.shake = 0; st.flash = 0; st.boom = 0; st.red = 0; st.shakeOff.set(0, 0, 0); st.enemy.clear(); st.trail = null; st.bossFl = 0;
  for (const k in S) { S[k].d.fill(0); S[k].head = 0; S[k].inst.begin(); S[k].inst.end(); }
  if (flashLight) flashLight.intensity = 0;
}
function handleEvents(G) {
  const ev = G.events; if (!ev || !ev.length) return;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i]; if (!e) continue;
    switch (e.type) {
      case 'explode': { if (e.sea) { seaProject(WX(e.x), WZ(e.y), -13.4, tmpV2); explosion(tmpV2.x, -13.4, tmpV2.z, e.size, true); } else explosion(WX(e.x), 0, WZ(e.y), e.size, false); break; }
      case 'hit': spark(WX(e.x), 0.2, WZ(e.y)); break;
      case 'graze': for (let k = 0; k < 3; k++) { const a = Math.random() * 6.28; S.spark.spawn(WX(e.x), 0.2, WZ(e.y), Math.cos(a) * 4, Math.random() * 1.5, Math.sin(a) * 4, 0.25, 0.05, 0.02, 0.5, 0.85, 1, 1, { drag: 3, str: 0.3, fin: 0.01 }); } break; /* 擦彈：青色小火花 */
      case 'bomb': st.bombs.push({ x: WX(e.x), z: WZ(e.y), t: 0 }); break;
      case 'pickup': { const c = e.item === 'repair' ? [0.4, 1, 0.5] : e.item === 'bomb' ? [1, 0.4, 0.3] : e.item === 'shield' || e.item === 'wing' ? [0.35, 0.85, 1] : [1, 0.8, 0.3]; S.ring.spawn(WX(e.x), 0, WZ(e.y), 0, 0, 0, 0.4, 0.2, 2.2, c[0], c[1], c[2], 1, { rx: 0, ry: 0, rz: 0, sy: 0.05 }); break; }
      case 'playerHit': st.red = 1; st.shake = Math.max(st.shake, 0.45); break;
      case 'bossIn': st.shake = Math.max(st.shake, 0.3); st.red = Math.max(st.red, 0.35); break;
      case 'stage': clearCombat(); break;
    }
  }
  ev.length = 0;
}

/* 飛彈尾焰與尾煙（以 acM 為機體矩陣） */
const hzA = new THREE.Vector3(), hzB = new THREE.Vector3();
function tail(z, w, len, i, dt) {
  tmpM2.compose(tmpV.set(0, 0, -z), tmpQ2.identity(), tmpS.set(w, w, len * (0.85 + Math.random() * 0.3))); tmpM.multiplyMatrices(acM, tmpM2); B.flame.add(tmpM, 1, 0.75, 0.45, 1);
  if (dt > 0 && (st.frame + i) % 3 === 0) { tmpV2.set(0, 0, -z - 0.3).applyMatrix4(acM); S.smoke.spawn(tmpV2.x, tmpV2.y, tmpV2.z, 0, 0, 0, 0.6, 0.16, 0.55, 0.85, 0.83, 0.8, 0.4); }
}
function bossSmoke(s, ph, dt, wx, wz, y, ea = 0.6, es = 2.2) { /* 戰艦受損：艦面冒煙起火（ea 不透明度、es 最終大小；陸上戰艦較淡、較小，砲塔不被煙蓋住） */
  s.smoke += dt * (ph >= 2 ? 12 : 5);
  while (s.smoke > 1) { s.smoke--; tmpV2.set((Math.random() - 0.5) * wx, y, (Math.random() - 0.5) * wz).applyMatrix4(acM); S.smoke.spawn(tmpV2.x, tmpV2.y, tmpV2.z, 0, 1.2, 0, 1.8, 0.6, es, 0.13, 0.13, 0.13, ea, { drag: 0.8 });
    if (ph >= 2 && Math.random() < 0.4) S.fire.spawn(tmpV2.x, tmpV2.y, tmpV2.z, 0, 0.6, 0, 0.5, 0.4, 1.1, 1, 0.8, 0.5, 0.8, { ex: 0.3 }); }
}
/* ───────── 每格繪製 ───────── */
let lastJet = null;
function enemyState(id) { let s = st.enemy.get(id); if (!s) { s = { a: null, bank: 0, x: null, seen: 0, smoke: 0 }; st.enemy.set(id, s); } s.seen = st.frame; return s; }
function drawFlames(file, acM, thrust, t, big = 1) {
  const noz = NOZZLE[file]; if (!noz) return; const box = parts[file].box;
  for (let i = 0; i < noz.length; i++) {
    const n = noz[i], z = box.min.z + n[2], w = n[3] * big, fl = 0.85 + 0.15 * Math.sin(t * 43 + i * 2.1) + 0.08 * Math.sin(t * 71 + i);
    const len = (1.1 + thrust * 1.5) * fl * big;
    /* 主焰：藍白→橘 */
    tmpM2.compose(tmpV.set(n[0], n[1], z), tmpQ.identity(), tmpS.set(w * 1.5, w * 1.5, len)); tmpM.multiplyMatrices(acM, tmpM2); B.flame.add(tmpM, 0.45, 0.6, 1, 0.9);
    /* 內核 */
    tmpM2.compose(tmpV.set(n[0], n[1], z), tmpQ.identity(), tmpS.set(w * 0.9, w * 0.9, len * 0.45)); tmpM.multiplyMatrices(acM, tmpM2); B.flame.add(tmpM, 0.75, 0.85, 1, 1);
    /* 馬赫環 */
    for (let j = 1; j <= 2; j++) { const zz = z - len * (0.18 + j * 0.17); tmpM2.compose(tmpV.set(n[0], n[1], zz), tmpQ.identity(), tmpS.set(w * (1.05 - j * 0.15), w * (1.05 - j * 0.15), 0.1 * big)); tmpM.multiplyMatrices(acM, tmpM2); B.flame.add(tmpM, 1, 0.9, 0.75, 0.75 - j * 0.15); }
    /* 噴嘴發光 */
    tmpM2.compose(tmpV.set(n[0], n[1], z + 0.02), tmpQ.identity(), tmpS.set(w * 1.1, w * 1.1, w * 0.5)); tmpM.multiplyMatrices(acM, tmpM2); B.glow.add(tmpM, 1, 0.75, 0.45, 0.55, 0);
  }
}
function composeCraft(X, Y, Z, yaw, roll, pitch = 0) {
  tmpQ.setFromAxisAngle(Y_AXIS, yaw); tmpE.set(pitch, 0, roll, 'XYZ'); tmpQ2.setFromEuler(tmpE); tmpQ.multiply(tmpQ2);
  tmpM.compose(tmpV.set(X, Y, Z), tmpQ, tmpS.set(1, 1, 1)); return tmpM;
}
const acM = new THREE.Matrix4(), wingM = new THREE.Matrix4();
const tmpV3 = new THREE.Vector3();
function drawJet(file, X, Y, Z, yaw, roll, t, thrust, flash, inst, vapor) {
  composeCraft(X, Y, Z, yaw, roll); acM.copy(tmpM); inst.add(acM, st.paint[0], st.paint[1], st.paint[2], flash, 0);
  drawFlames(file, acM, thrust, t);
  if (vapor <= 0) st.trail = null;
  if (vapor > 0 && st.dtSim > 0) { /* 翼上凝結水氣＋翼尖飛行雲 */
    const box = parts[file].box, hx = box.max.x * 0.96, zt = box.min.z * 0.45;
    for (const sx of [-1, 1]) {
      tmpV2.set(sx * hx, 0, zt).applyMatrix4(acM);
      /* 翼尖飛行雲：每三格從上次翼尖位置接到這次位置，沿實際路徑連成一條 */
      if (!st.trail) st.trail = [null, null]; const ki = sx < 0 ? 0 : 1; let pv = st.trail[ki];
      if (pv) pv.z += st.dzLast;
      if (st.frame % 3 === 0) {
        if (pv && pv.distanceTo(tmpV2) < 4) { tmpV3.subVectors(tmpV2, pv); const len = tmpV3.length();
          if (len > 0.02) { tmpQ2.setFromUnitVectors(Z_AXIS, tmpV3.multiplyScalar(1 / len)); tmpE.setFromQuaternion(tmpQ2, 'XYZ'); tmpV3.addVectors(tmpV2, pv).multiplyScalar(0.5);
            S.vapor.spawn(tmpV3.x, tmpV3.y, tmpV3.z, 0, 0, 0, 0.6, 0.2, 0.34, 1, 1, 1, 0.42 * vapor, { ex: 1, rx: tmpE.x, ry: tmpE.y, rz: tmpE.z, sy: 0.5, sz: (len * 2.2 + 0.3) / 0.2, fin: 0.02 }); /* 每段前後各多蓋一段長，接縫互相重疊 */ } }
        if (!pv) pv = st.trail[ki] = new THREE.Vector3(); pv.copy(tmpV2);
      }
      if (st.frame % 2 === 0 && Math.random() < 0.6) { tmpV2.set(sx * hx * 0.45, box.max.y * 0.7, box.min.z * 0.05 + Math.random() * 0.4).applyMatrix4(acM);
        S.vapor.spawn(tmpV2.x, tmpV2.y, tmpV2.z, 0, 0.3, 0, 0.25, 0.35, 0.7, 1, 1, 1, 0.5 * vapor, { ry: yaw, rx: 0, rz: roll, sy: 0.3, sz: 1.6, scr: 0.6, fin: 0.03 }); }
    }
  }
}

/* 三角面預算：先估遊戲物件，剩下的給遠景；超過就先省遠處雲 */
const TRI_BUDGET = 272000;
const GAME_BATCH = ['F16', 'F22', 'F35', 'PSu35', 'PSu57', 'P空天', 'Su35', '無人機', 'Tu95', '首領', '隱形轟炸機', '巨型戰艦', '陸上戰艦', '空天戰機', '飛彈車', 'Su57', '飛彈快艇', '僚機', '巡弋飛彈', '反艦飛彈', '極音速飛彈', '響尾蛇飛彈', 'JSM飛彈', 'warship', 'prop', 'propB', 'missile', 'jdam', 'flame', 'glow', 'shot', 'orb', 'needle'];
function drawEnvironment(G, t, title, avail) {
  const ws = st.worldScroll; let budget = Math.max(36000, avail * 0.6); /* 海面保底 6 片、最多剩餘的六成；島只用真正剩下的（雲片幾乎不佔三角面） */
  const take = inst => { if (budget < inst.part.tris) return false; budget -= inst.part.tris; return true; };
  /* 海面磚（鏡像拼接，磚邊壓平不露側面） */
  B.sea.begin(); const T = 112, zs = ((ws % (2 * T)) + 2 * T) % (2 * T); /* 波紋是世界座標算的，磚可以放大：較少片就能鋪到地平線 */
  /* 只畫「畫面上真的看得到」的磚：從畫面取樣點打視線到彎曲後的海面，打中的磚優先（打中越多越前面），磚邊附近的鄰磚其次 */
  const Tt = title ? 160 : T, offZ = title ? 0 : zs - T, list = seaTiles(Tt, offZ);
  if (st.seaCap) budget = Math.min(budget, st.seaCap * B.sea.part.tris);
  if (st.seaAll) budget = 1e9; /* 除錯對照：整片鋪滿 */
  let drawn = 0, need = 0, miss = 0;
  for (const e of list) {
    if (e.w >= 1) need++;
    const ix = e.ix, iz = e.iz, cx = ix * Tt, cz = iz * Tt + offZ;
    const mx = title ? 1 : (ix & 1) ? -1 : 1, mz = title ? 1 : (((iz % 2) + 2) % 2) ? -1 : 1;
    tmpM.compose(tmpV.set(cx, -14.3, cz), tmpQ.identity(), tmpS.set(Tt * mx * 1.002, T * 0.004, Tt * mz * 1.002));
    if (take(B.sea)) { B.sea.add(tmpM); drawn++; } else if (e.w >= 1) miss++;
  }
  st.seaNeed = need; st.seaDrawn = drawn; st.seaMiss = miss; st.seaMissMax = Math.max(st.seaMissMax || 0, miss);
  B.sea.end(); budget = avail - B.sea.tris;
  /* 島（從雲縫看得到；預算最後） */
  B.isl0.begin(); B.isl1.begin(); B.岩山.begin(); B.雪峰.begin(); const L = 160, nI = st.land && !title ? 4 : 2;
  for (let i = 0; i < nI; i++) {
    const base = i * (L / nI) + ws, cyc = Math.floor(base / L), z = (base % L) - L * 0.62, x = (hash(i, cyc) < 0.5 ? -1 : 1) * (15 + hash(i + 1, cyc) * 25);
    if (!title && !cellVisible(x, -14, z, 10)) continue;
    const inst = st.land && !title ? (st.land === 1 ? B.岩山 : B.雪峰) : hash(i + 5, cyc) < 0.4 ? B.isl1 : B.isl0; tmpQ.setFromAxisAngle(Y_AXIS, hash(i, cyc + 3) * 6.28); const sc = 0.55 + hash(i + 2, cyc) * 0.25;
    tmpM.compose(tmpV.set(x, -15.2, z), tmpQ, tmpS.set(sc, sc, sc)); if (take(inst)) inst.add(tmpM, 1, 1, 1, 0, 0);
  }
  B.isl0.end(); B.isl1.end(); B.岩山.end(); B.雪峰.end();
}
/* ───────── 雲片：遠景積雨雲塔、下層雲海（主角）、中層雲、薄雲；由遠到近排序 ───────── */
const PF = new Float32Array(PUFF_CAP * 10), PD = new Float32Array(PUFF_CAP), PO = []; let pn = 0;
const pcmp = (a, b) => PD[b] - PD[a];
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
function bentY(x, y, z) { const dP = Math.max(0, U.uBendZ.value - z), dR = Math.max(0, Math.hypot(x - U.uBendC.value.x, z - U.uBendC.value.y) - U.uBendR.value); const d = U.uBendMode.value ? dR : dP; return y - U.uBend.value * d * d; }
function addPuff(x, y, z, w, h, br, a, code, flat) {
  if (pn >= PUFF_CAP || a < 0.02) return; const k = pn * 10;
  PF[k] = x; PF[k + 1] = y; PF[k + 2] = z; PF[k + 3] = w; PF[k + 4] = h; PF[k + 5] = br; PF[k + 6] = a; PF[k + 7] = code + (flat ? 16 : 0);
  const yy = flat ? y : bentY(x, y, z), c = camera.position; PD[pn] = (x - c.x) * (x - c.x) + (yy - c.y) * (yy - c.y) + (z - c.z) * (z - c.z); pn++;
}
const SH_BS = [[-6, 0], [-2, 0], [2, 0], [6, 0]], SH_CR = [[-2.5, -4.5], [2.5, -4.5], [-2.5, 0], [2.5, 0], [-2.5, 4.5], [2.5, 4.5]], SH_1 = [[0, 0]]; /* 陸上戰艦長 15、寬約 7：前中後各兩點，雲片不蓋住車身 */
const _sh = [], _dbs = new THREE.Vector2(); /* 船在海面的位置，雲片讓開 */
function drawClouds(G, title) {
  pn = 0; const ws = st.worldScroll, cy = CAM.cloudY, cam = camera.position;
  _sh.length = 0; if (!title) for (const e of G.enemies || []) if (e.sea) for (const o of e.kind === 'battleship' ? SH_BS : e.kind === 'crawler' ? SH_CR : SH_1) { seaProject(WX(e.x) + o[0], WZ(e.y) + o[1], -13.5, tmpV2); _sh.push(tmpV2.x, tmpV2.z); }
  /* 遠景積雨雲塔：貼在地平線上，不彎曲 */
  for (let i = 0; i < 3; i++) { /* 每座塔＝主塔＋1~2 片肩雲，寬高比、格子、鏡像、肩雲位置每輪都換，外形不重複 */
    const u = i * 0.83 + ws * 0.0015 + 0.1, cyc = Math.floor(u / 2.4), nx = (u % 2.4) - 1.2; tmpV.set(nx, st.horizonNdc, 0.5).unproject(camera).sub(cam).normalize();
    const D = 140, h = 11 + hash(i, 7 + cyc) * 11, asp = 0.65 + hash(i + 9, cyc) * 0.8; tmpV.multiplyScalar(D).add(cam);
    const sd = hash(i + 4, cyc) < 0.5 ? -1 : 1, ns = 1 + (hash(i + 6, cyc) < 0.5 ? 1 : 0);
    for (let k = 0; k < ns; k++) { const ss = k ? -sd : sd, sw = h * asp * (0.5 + hash(i + k, cyc + 3) * 0.3);
      addPuff(tmpV.x + ss * h * asp * (0.35 + k * 0.1), tmpV.y + sw * 0.12, tmpV.z + 0.5, sw, sw * 0.62, 0.95, 0.75, Math.floor(hash(i + k, cyc + 5) * 4) + (hash(k, cyc) < 0.5 ? 8 : 0), true); }
    if (hash(i + 11, cyc) < 0.35) { /* 雙峰塔：另一格砧狀雲，矮一截、偏一側、部分重疊 */
      const h2 = h * (0.6 + hash(i + 12, cyc) * 0.2), sd2 = hash(i + 13, cyc) < 0.5 ? -1 : 1;
      addPuff(tmpV.x + sd2 * h * asp * 0.42, tmpV.y + h2 * 0.2, tmpV.z + 0.3, h2 * asp * 0.9, h2, 0.92, 0.78, 4 + (hash(i + 2, cyc) < 0.5 ? 0 : 1) + (hash(i + 14, cyc) < 0.5 ? 8 : 0), true);
    }
    addPuff(tmpV.x, tmpV.y + h * 0.22, tmpV.z, h * asp, h, 0.9 + hash(i, cyc + 8) * 0.15, 0.8, 4 + (hash(i + 2, cyc) < 0.5 ? 1 : 0) + (hash(i, 3 + cyc) < 0.5 ? 8 : 0), true);
  }
  /* 下層雲海：格點抖動＋低頻雜訊留雲縫（約二到三成），近處大片少 */
  const dz = title ? 6.6 : 5.4, dx = title ? 8.8 : 7.2; /* 標題鏡頭常接近掠射，遠處雲片擠在一條帶上，格距放大 */
  const zN = title ? 75 : 30, zF = title ? -75 : U.uBendZ.value - 44;
  const r0 = Math.ceil((zF - ws) / dz), r1 = Math.floor((zN - ws) / dz);
  for (let ri = r0; ri <= r1; ri++) {
    const zr = ri * dz + ws, span = title ? 75 : Math.min(72, 14 + (zN - zr) * 0.6);
    for (let ci = -Math.ceil(span / dx); ci <= Math.ceil(span / dx); ci++) {
      const h1 = hash(ci, ri), h2 = hash(ci + 31, ri), h3 = hash(ci, ri + 57);
      const x = ci * dx + (h1 - 0.5) * dx * 0.9 + ((ri & 1) ? dx * 0.5 : 0), z = zr + (h2 - 0.5) * dz * 0.9;
      const n = vnoise(ci * 0.24 + 11.3, ri * 0.2 + 3.7), th = st.gapTh; if (n < th) continue;
      const e = THREE.MathUtils.smoothstep(n, th, th + 0.15), fe = THREE.MathUtils.smoothstep(n, th, th + 0.05); /* fe：門檻附近漸隱，門檻變動時不會跳片 */
      const w = (12 + h3 * 6) * (0.6 + 0.4 * e), y = cy - 0.7 + h2 * 1.6;
      if (title) { if (Math.hypot(x - cam.x, z - cam.z) > 90) continue; tmpV.set(x, bentY(x, y, z), z).project(camera); if (tmpV.z > 1 || Math.abs(tmpV.x) > 1.6 || tmpV.y < -1.6) continue; }
      else if (!cellVisible(x, y, z, w * 0.6)) continue;
      let a = 0.95 * (0.5 + 0.5 * e) * fe;
      for (let k = 0; k < _sh.length; k += 2) { tmpV2.set(x, y, z); rayToY(tmpV2, -13.5); const d = Math.hypot(tmpV2.x - _sh[k], (tmpV2.z - _sh[k + 1]) * 0.8), r = w * 0.28 + 3; a *= THREE.MathUtils.smoothstep(d, r, r + 4); }
      const cell = hash(ci + 5, ri + 9) < 0.1 ? 6 + (h1 < 0.5 ? 1 : 0) : Math.floor(hash(ci + 2, ri + 4) * 4);
      const far = title ? 0 : THREE.MathUtils.clamp((U.uBendZ.value - z) / 40, 0, 1);
      addPuff(x, y, z, w, w * (0.82 - far * 0.3), 0.86 + h3 * 0.18, a, cell + (h2 < 0.5 ? 8 : 0), false);
    }
  }
  /* 中層雲＋偶爾在戰機高度飄過的薄雲 */
  for (let i = 0; i < 9; i++) {
    const L2 = 110, base = i * (L2 / 9) + ws, cyc = Math.floor(base / L2), z = (base % L2) - L2 * 0.62;
    const thin = hash(i + 11, cyc) < 0.22, x = (hash(i + 3, cyc) - 0.5) * (thin ? 20 : 56) + (title ? 0 : 0);
    const y = thin ? 1.4 + hash(i, cyc) * 1.0 : -3.4 - hash(i + 6, cyc) * 2.2, w = thin ? 6 + hash(i, cyc + 1) * 3 : 7 + hash(i + 4, cyc) * 5;
    if (!title && !cellVisible(x, y, z, w)) continue;
    let am = thin ? 0.14 : 0.8; if (!thin) for (let k = 0; k < _sh.length; k += 2) { tmpV2.set(x, y, z); rayToY(tmpV2, -13.5); const d = Math.hypot(tmpV2.x - _sh[k], (tmpV2.z - _sh[k + 1]) * 0.8), r = w * 0.3 + 3; am *= THREE.MathUtils.smoothstep(d, r, r + 4); } /* 中層雲也讓開海上、地上首領 */
    addPuff(x, y, z, w, w * 0.8, 1, am, (thin ? 6 + (i & 1) : (i % 4)) + (hash(i, cyc + 2) < 0.5 ? 8 : 0), false);
  }
  /* 由遠到近 */
  PO.length = pn; for (let i = 0; i < pn; i++) PO[i] = i; PO.sort(pcmp);
  const I = B.puff; I.begin();
  for (let j = 0; j < pn; j++) { const k = PO[j] * 10;
    tmpM.makeScale(PF[k + 3], PF[k + 4], 1); tmpM.setPosition(PF[k], PF[k + 1], PF[k + 2]); I.add(tmpM, PF[k + 5], PF[k + 5], PF[k + 5], PF[k + 6], PF[k + 7]); }
  I.end(); st.puffs = pn;
  /* 填色負擔：每片方片投影面積（裁到畫面內）加總 ÷ 畫面面積 ＝ 平均重疊層數 */
  if (st.frame % 5 === 0) { let sum = 0; const P = camera.projectionMatrix.elements;
    for (let j = 0; j < pn; j++) { const k = j * 10, fl = PF[k + 7] >= 16; tmpV.set(PF[k], fl ? PF[k + 1] : bentY(PF[k], PF[k + 1], PF[k + 2]), PF[k + 2]).applyMatrix4(camera.matrixWorldInverse);
      const zc = -tmpV.z; if (zc <= 0.1) continue; tmpV.applyMatrix4(camera.projectionMatrix);
      const hw = PF[k + 3] / 2 * P[0] / zc, hh = PF[k + 4] / 2 * P[5] / zc;
      const x0 = Math.max(-1, tmpV.x - hw), x1 = Math.min(1, tmpV.x + hw), y0 = Math.max(-1, tmpV.y - hh), y1 = Math.min(fl ? 1 : Math.min(1, st.horizonNdc + 0.01), tmpV.y + hh);
      if (x1 > x0 && y1 > y0) sum += (x1 - x0) * (y1 - y0) / 4 * PUFF_AREA[(PF[k + 7] % 8) | 0]; }
    st.overdraw = sum; st.maxOver = Math.max(st.maxOver || 0, sum);
    /* 重疊層數自動調節：超過 2.6 層慢慢加大雲縫門檻，低於 2.2 再放回（上下限 0.45~0.62） */
    st.gapTh = THREE.MathUtils.clamp(st.gapTh + (sum > 2.6 ? 0.004 : sum < 2.2 ? -0.002 : 0), st.gap0, st.gap0 + 0.17); }
}
/* 海面磚挑選：畫面下緣到地平線取 13×16 條視線，沿視線往前找與彎曲海面（標題是環狀彎曲）的第一個交點 */
const _sr = new THREE.Vector3(), _sh2 = new THREE.Vector3(), _need = new Map(), _tl = [];
function seaRay(nx, ny, Ys, out) {
  const c = camera.position; _sr.set(nx, ny, 0.5).unproject(camera).sub(c).normalize(); if (_sr.y > -1e-4) return false;
  const g = t => c.y + _sr.y * t - bentY(c.x + _sr.x * t, Ys, c.z + _sr.z * t);
  const t0 = (Ys - c.y) / _sr.y; let lo = t0, hi = -1; /* 彎曲只會往下，交點一定在平面交點之後 */
  if (g(t0) <= 0) hi = t0; else for (let k = 1, tk = t0; k <= 160; k++) { tk *= 1.035; if (g(tk) <= 0) { hi = tk; break; } lo = tk; }
  if (hi < 0) return false; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (g(m) > 0) lo = m; else hi = m; }
  out.set(c.x + _sr.x * hi, Ys, c.z + _sr.z * hi); return true;
}
function seaTiles(T, offZ) {
  _need.clear(); _tl.length = 0;
  const add = (ix, iz, w) => { const k = ix * 1000 + iz, e = _need.get(k); if (e) e.w += w; else _need.set(k, { ix, iz, w }); };
  if (st.seaAll) { for (let iz = -2; iz <= 1; iz++) for (let ix = -2; ix <= 2; ix++) add(ix, iz, 1); /* 容量 24 片內 */ }
  else { const hy = Math.min(1, st.horizonNdc + 0.05), m = 10 / T; /* m：離磚邊 10 單位內（鏡頭晃動、波高、取樣間隙）也把鄰磚排進來 */
    for (let r = 0; r < 16; r++) { const s = r / 15, ny = -1.06 + (hy + 1.06) * (1 - (1 - s) * (1 - s)); /* 越靠地平線取樣越密 */
      for (let q = 0; q < 13; q++) { if (!seaRay(-1.06 + q * 2.12 / 12, ny, -14.3, _sh2)) continue;
        const u = _sh2.x / T, v = (_sh2.z - offZ) / T, ix = Math.round(u), iz = Math.round(v), fx = u - ix, fz = v - iz;
        add(ix, iz, 1); const sx = fx > 0.5 - m ? 1 : fx < -0.5 + m ? -1 : 0, sz = fz > 0.5 - m ? 1 : fz < -0.5 + m ? -1 : 0;
        if (sx) add(ix + sx, iz, 0.001); if (sz) add(ix, iz + sz, 0.001); if (sx && sz) add(ix + sx, iz + sz, 0.0005); } } }
  for (const e of _need.values()) _tl.push(e); _tl.sort((a, b) => b.w - a.w); return _tl;
}
export function debugSea(o = {}) { st.seaCap = o.cap || 0; st.seaAll = !!o.all; st.seaHold = !!o.hold; if (o.reset) st.seaMissMax = 0; return { need: st.seaNeed, drawn: st.seaDrawn, miss: st.seaMiss, missMax: st.seaMissMax || 0, cap: st.seaCap }; }
function rayToY(v, Yt) { const c = camera.position; const t = (Yt - c.y) / (v.y - c.y); v.set(c.x + (v.x - c.x) * t, Yt, c.z + (v.z - c.z) * t); return v; }
const _pv = new THREE.Vector3();
function cellVisible(x, y, z, rad) { /* 簡單視錐判斷：中心投影後留邊 */
  _pv.set(x, y, z).applyMatrix4(camera.matrixWorldInverse); if (_pv.z > rad) return false;
  const zc = Math.max(1, -_pv.z), m = rad / zc; _pv.applyMatrix4(camera.projectionMatrix); return Math.abs(_pv.x) < 1.15 + m * 2.5 && _pv.y > -1.2 - m * 2.5 && _pv.y < 1.2 + m * 3;
}

export function render(G, dt) {
  if (!isReady || !G) return false;
  if (ctxLost || renderer.getContext().isContextLost()) { drawGen = -1; return false; } /* 第四批 M4／M5：畫面遺失時不畫 */
  const now = performance.now();
  dt = Math.max(0, Math.min(dt || 0, 0.1)); st.dtSim = dt; clock += dt; st.frame++;
  const t = clock; U.uTime.value = t;
  if ((G.stage | 0) !== st.stage) applyStage(G.stage | 0);
  const title = G.mode === 'title' || G.mode === 'loading';
  if (G.mode !== st.mode) { if (title) clearCombat(); st.mode = G.mode; if (!title) setupPlayCamera(st.aspect); }
  if (typeof G.t === 'number') { if (st.lastGT !== undefined && G.t < st.lastGT - 0.5) clearCombat(); st.lastGT = G.t; } /* 遊戲時間倒退＝重來或新局 */
  /* 卷動 */
  const sc = G.scroll || 0; if (st.lastScroll === null || sc < st.lastScroll) st.lastScroll = sc;
  let dz = (sc - st.lastScroll) / 40; st.lastScroll = sc;
  if (title) dz = dt * 9; if (dz > 3) dz = 0;
  st.worldScroll += dz; st.dzLast = title ? 0 : dz; U.uScrollW.value = st.worldScroll % 4000;
  handleEvents(G);

  /* 鏡頭 */
  if (title) { st.titleA += dt || (st.seaHold ? 0 : 0.016); const k = Math.min(1, (dt || 0.016) * 5), tv = st.tv || { x: 0, y: 0 }; st.tvx = (st.tvx || 0) + (tv.x - (st.tvx || 0)) * k; st.tvy = (st.tvy || 0) + (tv.y - (st.tvy || 0)) * k; setupTitleCamera(st.aspect, st.titleA); }
  else {
    if (dt > 0) { st.shake = Math.max(0, st.shake - dt * 1.2); const sh = st.shake * st.shake * 1.6; st.shakeOff.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh); } /* 暫停時沿用上一格的偏移，不再抽樣 */
    camera.position.copy(st.camBase).add(st.shakeOff); camera.updateMatrixWorld(true);
  }
  /* 太陽位置（天空與眩光） */
  /* 畫面上的太陽放在天空帶裡（遊戲中用螢幕位置反推方向；標題沿用同方向），燈光方向另計 */
  if (!title) { const sk = STAGES[st.stage].sky; tmpV.set(sk[0], st.horizonNdc + (1 - st.horizonNdc) * sk[1], 0.5).unproject(camera).sub(camera.position).normalize(); U.uSunSky.value.copy(tmpV); }
  U.uHorY.value = st.horizonNdc; renderer.getDrawingBufferSize(_dbs); U.uViewH.value = _dbs.y;
  tmpV.copy(U.uSunSky.value).multiplyScalar(400).add(camera.position).project(camera);
  const sunOn = tmpV.z < 1 ? 1 : 0; sky.material.uniforms.uSunP.value.set(tmpV.x, tmpV.y); overlay.material.uniforms.uSunP.value.set(tmpV.x, tmpV.y);
  sky.material.uniforms.uHorY.value = st.horizonNdc; sky.material.uniforms.uSunA.value = sunOn;
  /* 雷雨夜閃電 */
  let fl = 0; if (STAGES[st.stage].storm) { st.nextBolt -= dt; if (st.nextBolt <= 0) { st.lightning = 0.5; st.nextBolt = 3 + Math.random() * 6; }
    if (st.lightning > 0) { st.lightning -= dt; const k = st.lightning; fl = (k > 0.38 || (k > 0.18 && k < 0.28) ? 1 : 0.15) * Math.max(0, k) * 2; } }
  U.uFlashL.value = fl; U.uFogFl.value.copy(U.uFogCol.value); U.uFogFl.value.r += 0.125 * fl; U.uFogFl.value.g += 0.145 * fl; U.uFogFl.value.b += 0.1875 * fl; /* 閃電霧色：線性空間算一次 */
  U.uFogS.value.copy(U.uFogFl.value).convertLinearToSRGB(); /* 海面淡出用同一色（轉到輸出色彩空間） */
  hemi.intensity = st.hemiI * (1 + fl * 3);
  { /* 無盡戰況「濃霧」：G.mods.fog 0～1，霧的起點、終點往鏡頭拉近（1 秒內漸變），場地上緣的敵機約一半被霧吞 */
    const want = title ? 0 : Math.max(0, Math.min(1, +((G.mods && G.mods.fog) || 0) || 0)); st.fogM = (st.fogM || 0) + (want - (st.fogM || 0)) * Math.min(1, dt * 2);
    const s0 = STAGES[st.stage] || STAGES[0], n = s0.fogN * (1 - 0.55 * st.fogM), f = s0.fogF * (1 - 0.5 * st.fogM);
    U.uFogNear.value = n; U.uFogFar.value = f; scene.fog.near = n; scene.fog.far = f; }
  st.boom = Math.max(0, (st.boom || 0) - dt * 2.5); flashLight.intensity = st.boom * 60;
  st.red = Math.max(0, st.red - dt * 2.2); st.flash = Math.max(0, st.flash - dt * 1.6);
  const ou = overlay.material.uniforms; ou.uGlare.value = st.glare * sunOn * (title ? 0.7 : 1); ou.uRed.value = st.red * 0.55; ou.uFlash.value = st.flash; ou.uFlashC.value.copy(st.flashCol);

  /* 清空批次 */
  for (const k of GAME_BATCH) B[k].begin();
  for (const k in B.items) B.items[k].begin();

  const P = G.player || {};
  const file = JET_FILE[P.jet] || 'F16'; st.paint = P.paint || WHITE;
  if (title) {
    /* 標題：戰機飛在雲海上，鏡頭繞機體慢轉 */
    const roll = Math.sin(t * 0.5) * 0.12, pitch = Math.sin(t * 0.37) * 0.03;
    composeCraft(0, Math.sin(t * 0.8) * 0.12, 0, Math.PI, roll, pitch); acM.copy(tmpM); B[file].add(acM, st.paint[0], st.paint[1], st.paint[2], 0, 0);
    drawFlames(file, acM, 0.35, t);
  } else {
    /* 玩家 */
    if (P.alive !== false && P.x !== undefined) {
      const X = WX(P.x), Z = WZ(P.y);
      if (st.px === null || dt === 0) { st.px = X; st.py = Z; }
      const vx = P.vx !== undefined ? P.vx / 40 : (dt > 0 ? (X - st.px) / dt : 0), vz = dt > 0 ? (Z - st.py) / dt : 0; st.px = X; st.py = Z;
      const target = THREE.MathUtils.clamp(vx / 7, -1, 1) * 0.85;
      st.bank += (target - st.bank) * Math.min(1, dt * 8);
      st.pvy += ((-vz) - st.pvy) * Math.min(1, dt * 5);
      const blink = false, invF = P.inv > 0 ? 0.18 + 0.22 * (0.5 + 0.5 * Math.sin(t * 18)) : 0; /* 無敵：機身一直看得到，只做白光脈動 */
      const thrust = THREE.MathUtils.clamp(0.45 + st.pvy * 0.08, 0.2, 1.2);
      const vap = Math.abs(st.bank) > 0.42 ? THREE.MathUtils.clamp((Math.abs(st.bank) - 0.42) * 3, 0, 1) : 0;
      drawJet(file, X, 0, Z, Math.PI, st.bank, t, thrust, invF, B[file], vap);
      /* 槍口光 */
      let recent = false; const pb = G.pBullets || [];
      for (let i = 0; i < pb.length; i++) { const b = pb[i]; if (b.type === 'shot' && P.y - b.y < 70 && P.y - b.y > 0) { recent = true; break; } }
      if (recent && !blink) { const bz = parts[file].box.max.z; tmpV2.set(0, 0.05, bz + 0.1).applyMatrix4(acM); const f = 0.2 + Math.random() * 0.15;
        tmpM.compose(tmpV2, tmpQ.identity(), tmpS.set(f, f, f * 1.6)); B.glow.add(tmpM, 0.8, 1, 1, 0.8); }
    }
    /* 敵人 */
    const en = G.enemies || [];
    for (let i = 0; i < en.length; i++) {
      const e = en[i], f = e.type === 'boss' ? BOSS_FILE[e.kind] || '首領' : e.type === 'warship' && st.land ? '飛彈車' : ENEMY_FILE[e.type]; if (!f) continue; const s = enemyState(e.id);
      const ang = e.angle || 0; let turn = 0;
      if (s.a !== null && dt > 0) { let da = ang - s.a; da = Math.atan2(Math.sin(da), Math.cos(da)); turn = da / dt; }
      s.a = ang; const X = WX(e.x), Z = WZ(e.y); let flash = e.hit > 0 ? Math.min(1, e.hit * 8) : 0;
      if (e.type === 'boss') { /* 首領：整機依原色等比例輕微提亮（×1.23 線性，畫面亮度約 +15%），每 0.3 秒最多一次、每次 0.07 秒；其餘靠命中點火花 */
        s.flT = (s.flT || 0) - dt; if (flash > 0 && s.flT <= 0) s.flT = 0.3; flash = s.flT > 0.23 ? 0.09 : 0; }
      let lat = 0; if (s.x !== null && dt > 0) lat = (X - s.x) / dt; s.x = X;
      const bt = THREE.MathUtils.clamp(-turn * 0.35 + lat * 0.05 * Math.cos(ang), -0.9, 0.9); s.bank += (bt - s.bank) * Math.min(1, dt * 5);
      if (e.sea) {
        const k = seaProject(X, Z, -13.5, tmpV2), sc2 = Math.sqrt(k); let yaw = ang;
        if (f === '飛彈車') { /* 陸上車輛：車頭對準「相對地面」的行進方向（扣掉捲動），不橫著走；塵土跟著從車尾揚起 */
          if (typeof e.face === 'number') { s.yaw = e.face; } /* 遊戲寫入的車頭角（相對地面速度，扣掉捲動），受彈範圍用同一角度，不平滑 */
          else if (s.gx !== undefined && dt > 0) { const vx = (X - s.gx) / dt, vz = (Z - s.gz - st.dzLast) / dt;
            if (Math.hypot(vx, vz) > 0.05) { const ty = Math.atan2(vx, vz); if (s.yaw === undefined) s.yaw = ty; else { const d = Math.atan2(Math.sin(ty - s.yaw), Math.cos(ty - s.yaw)); s.yaw += d * Math.min(1, dt * 4); } } }
          s.gx = X; s.gz = Z; if (s.yaw !== undefined) yaw = s.yaw; }
        tmpQ.setFromAxisAngle(Y_AXIS, yaw); tmpM.compose(tmpV2, tmpQ, tmpS.set(sc2, sc2, sc2)); (B[f] || B.warship).add(tmpM, 1, 1, 1, flash, 0); acM.copy(tmpM);
        if (e.type === 'boss' && (e.phase | 0) >= 1 && dt > 0) bossSmoke(s, e.phase | 0, dt, f === '陸上戰艦' ? 5 : 2, f === '陸上戰艦' ? 9 : 14, f === '陸上戰艦' ? 3 : 1.2, f === '陸上戰艦' ? 0.38 : 0.6, f === '陸上戰艦' ? 1.5 : 2.2);
        if (dt > 0 && e.type !== 'boss' && Math.random() < dt * 5) { tmpV.set(0, 0.05, parts[f].box.min.z * sc2 * 0.9).applyQuaternion(tmpQ).add(tmpV2);
          S.wake.spawn(tmpV.x, -13.5, tmpV.z, 0, 0, 0, 1.8, 0.5, 1.5, st.dust[0] * 0.85, st.dust[1] * 0.88, st.dust[2] * 0.9, 0.3, { rx: 0, rz: 0, sy: 0.06, sz: 1.8, ry: yaw, fin: 0.2 }); }
        continue;
      }
      composeCraft(X, 0, Z, ang, s.bank); acM.copy(tmpM); B[f].add(acM, 1, 1, 1, flash, 0);
      if (e.type === 'interceptor' || e.type === 'felon') drawFlames(f, acM, 0.6, t + i);
      else if (e.type === 'gunship') {
        for (let p = 0; p < PROPS.length; p++) for (let j = 0; j < 2; j++) { /* 同一組槳拆前排、後排，反向旋轉（雙層反轉槳） */
          const rot = (j ? -1 : 1) * t * 38 + p * 0.7; tmpQ.setFromAxisAngle(Z_AXIS, rot);
          tmpM2.compose(tmpV.set(PROPS[p][0], PROPS[p][1], PROPS[p][2]), tmpQ, tmpS.set(1, 1, 1)); tmpM.multiplyMatrices(acM, tmpM2); (j ? B.propB : B.prop).add(tmpM, 1, 1, 1, 0.85);
        }
      } else if (e.type === 'boss') {
        const ph = e.phase | 0; drawFlames(f, acM, 0.5 + ph * 0.2, t, 1);
        /* 核心：依階段變亮 */
        const pulse = 0.5 + 0.5 * Math.sin(t * (3 + ph * 3)), cs = 1.1 + ph * 0.35 + pulse * 0.3;
        tmpM2.compose(tmpV.set(0, -0.3, 0.8), tmpQ.identity(), tmpS.set(cs, cs * 0.5, cs)); tmpM.multiplyMatrices(acM, tmpM2);
        if (f === '首領') B.glow.add(tmpM, 1, 0.55 + ph * 0.15, 0.3, 0.25 + ph * 0.3 + pulse * 0.15);
        if (ph >= 1 && dt > 0) { s.smoke += dt * (ph >= 2 ? 14 : 6);
          while (s.smoke > 1) { s.smoke--; tmpV2.set((Math.random() - 0.5) * (f === '首領' ? 9 : 5), 0.3, (Math.random() - 0.5) * 2.5).applyMatrix4(acM);
            const g = 0.12; S.smoke.spawn(tmpV2.x, tmpV2.y, tmpV2.z, 0, 0.8, 0, 1.6, 0.5, 1.8, g, g, g, 0.55, { drag: 0.8 });
            if (ph >= 2 && Math.random() < 0.3) S.fire.spawn(tmpV2.x, tmpV2.y, tmpV2.z, 0, 0.5, 0, 0.5, 0.3, 0.8, 1, 0.8, 0.5, 0.8, { ex: 0.3 }); } }
      }
    }
    /* 忠誠僚機 */
    if (G.wing > 0 && P.alive !== false) { const k = Math.min(1, G.wing); for (const sd of [-1, 1]) { composeCraft(WX(P.x) + sd * (1.55 + (1 - k) * 6), 0, WZ(P.y) + 0.5 + Math.sin(t * 2 + sd) * 0.08, Math.PI, st.bank, 0); acM.copy(tmpM); B.僚機.add(acM, 1, 1, 1, 0, 0.05); drawFlames('僚機', acM, 0.3, t + sd); } }
    /* 從天而降的飛彈與炸彈、雷射光束 */
    const hz = G.hazards || [];
    for (let i = 0; i < hz.length; i++) {
      const h = hz[i];
      if (h.kind === 'zone') {
        const pos = (k, o) => o.set(WX(h.fx + (h.x - h.fx) * k), 0.2 + Math.sin(Math.PI * k) * (h.w === 'jdam' ? 3 : 8), WZ(h.fy + (h.y - h.fy) * k));
        const fly = h.w === 'jdam' ? 0.75 : 1.2, k = (h.t - (h.warn - fly)) / fly; if (k < 0) continue; /* 先亮圈、後到彈 */
        pos(Math.min(1, k), hzA); pos(Math.min(1, k) + 0.02, hzB); hzB.sub(hzA).normalize(); tmpQ.setFromUnitVectors(Z_AXIS, hzB);
        tmpM.compose(hzA, tmpQ, tmpS.set(1, 1, 1)); acM.copy(tmpM);
        if (h.w === 'jdam') B.jdam.add(acM, 1, 1, 1, 0, 0);
        else { B.反艦飛彈.add(acM, 1, 1, 1, 0, 0.08); tail(1.15, 0.34, 1.5, i, dt); }
      } else if (h.kind === 'beam' && h.t > h.warn && h.t < h.warn + h.dur) { /* 光束：曳光彈模型拉長，外紅內白；紅色外緣半寬＝判傷半寬 hw×on（場地單位，和甲房共用同一公式），不抖動 */
        const L = 42, yaw = Math.atan2(Math.cos(h.a), Math.sin(h.a)), on = THREE.MathUtils.clamp(Math.min((h.t - h.warn) / 0.125, (h.warn + h.dur - h.t) / 0.125), 0, 1);
        if (on <= 0) continue; const hw = (h.hw || 24) * on, sx = 2 * hw / 40 / TRACER_W; /* 模型寬 TRACER_W 世界單位 → 外緣全寬 2hw 場地單位 */
        tmpQ.setFromAxisAngle(Y_AXIS, yaw); const bx = WX(h.x) + Math.sin(yaw) * L / 2, bz = WZ(h.y) + Math.cos(yaw) * L / 2;
        tmpM.compose(tmpV.set(bx, 0.15, bz), tmpQ, tmpS.set(sx, 2, L / 0.7)); B.shot.add(tmpM, 1, 0.16, 0.06, 0.8);
        tmpM.compose(tmpV.set(bx, 0.25, bz), tmpQ, tmpS.set(sx * 0.4, 2, L / 0.7)); B.shot.add(tmpM, 1, 0.85, 0.7, 1);
        const gw = 1.6 * on * (1 + 0.1 * Math.sin(t * 60)); tmpM.compose(tmpV.set(WX(h.x), 0.3, WZ(h.y)), tmpQ.identity(), tmpS.set(gw, 0.8, gw)); B.glow.add(tmpM, 1, 0.5, 0.3, 1); /* 只有砲口光閃動 */
      }
    }
    if (st.frame % 90 === 0) for (const [id, s] of st.enemy) if (st.frame - s.seen > 60) st.enemy.delete(id);
    /* 玩家子彈：場地上緣外的地面往下彎，子彈補回彎曲量，直直飛到畫面頂端 */
    const lift = z => { const d = Math.max(0, U.uBendZ.value - z); return U.uBend.value * d * d; };
    const pb = G.pBullets || [];
    for (let i = 0; i < pb.length; i++) {
      const b = pb[i], X = WX(b.x), Z = WZ(b.y), yaw = Math.atan2(b.vx || 0, b.vy || -1);
      tmpQ.setFromAxisAngle(Y_AXIS, yaw);
      if (b.type === 'missile') { tmpM.compose(tmpV.set(X, lift(Z), Z), tmpQ, tmpS.set(1, 1, 1)); acM.copy(tmpM); (B[MSL_FILE[b.mk]] || B.missile).add(acM, 1, 1, 1, 0, 0) || B.missile.add(acM, 1, 1, 1, 0, 0) || B.響尾蛇飛彈.add(acM, 1, 1, 1, 0, 0) || B.JSM飛彈.add(acM, 1, 1, 1, 0, 0); /* 滿了改用其他飛彈模型，不漏畫 */
        tmpM2.compose(tmpV.set(0, 0, -0.5), tmpQ2.identity(), tmpS.set(0.16, 0.16, 0.5 + Math.random() * 0.15)); tmpM.multiplyMatrices(acM, tmpM2); B.flame.add(tmpM, 0.9, 0.9, 1, 1);
        if (dt > 0 && (st.frame + i) % 2 === 0) { tmpV2.set(0, 0, -0.75).applyMatrix4(acM); S.smoke.spawn(tmpV2.x, tmpV2.y, tmpV2.z, 0, 0, 0, 0.7, 0.12, 0.45, 0.9, 0.9, 0.92, 0.45); }
      } else if (b.type === 'arc') { /* 連鎖電弧：曳光彈模型拉成一條從 (x,y) 到 (x2,y2) 的亮線，兩端加光點 */
        const X2 = WX(b.x2 ?? b.x), Z2 = WZ(b.y2 ?? b.y), dx = X2 - X, dz = Z2 - Z, L = Math.hypot(dx, dz); if (L < 0.05) continue;
        tmpQ.setFromAxisAngle(Y_AXIS, Math.atan2(-dx, -dz)); const j = 0.7 + Math.random() * 0.6; /* 模型尖端朝 -Z：轉向終點 */
        tmpM.compose(tmpV.set((X + X2) / 2, 0.2 + lift((Z + Z2) / 2), (Z + Z2) / 2), tmpQ, tmpS.set(1.6 * j, 1.6, L / 0.7)); B.shot.add(tmpM, 0.55, 0.75, 1, 1);
        tmpM.compose(tmpV.set(X2, 0.25 + lift(Z2), Z2), tmpQ2.identity(), tmpS.set(0.5 * j, 0.5, 0.5 * j)); B.glow.add(tmpM, 0.6, 0.8, 1, 0.9);
      } else if (b.type === 'pierce') { const big = b.dmg > 5; tmpM.compose(tmpV.set(X, 0.1 + lift(Z), Z), tmpQ, big ? tmpS.set(4, 4, 3.4) : tmpS.set(2.3, 2.3, 2.1)); B.shot.add(tmpM, 1, 0.72, 0.35, 1); /* 穿甲彈：較粗、橘白；蓄力主砲（dmg>5）更粗並加光暈 */
        if (big) { tmpM.compose(tmpV.set(X, 0.2 + lift(Z), Z), tmpQ2.identity(), tmpS.set(1.4, 0.7, 1.4)); B.glow.add(tmpM, 1, 0.6, 0.3, 0.9); } }
      else { tmpM.compose(tmpV.set(X, 0.1 + lift(Z), Z), tmpQ, tmpS.set(1.25, 1.25, 1.5)); B.shot.add(tmpM, 0.15, 0.85, 1, 1); }
    }
    /* 敵彈：亮粉紅／橘＋白芯＋光暈 */
    const eb = G.eBullets || [];
    for (let i = 0; i < eb.length; i++) {
      const b = eb[i], X = WX(b.x), Z = WZ(b.y), Y = 0.2 + lift(Z), f = Math.min(1, Math.max(0, (b.y + 400) / 340)); /* 往上飛遠的敵彈漸小消失 */
      if (b.type === 'cruise' || b.type === 'hyper') { const hy = b.type === 'hyper'; tmpQ.setFromAxisAngle(Y_AXIS, Math.atan2(b.vx || 0, b.vy || 1)); tmpM.compose(tmpV.set(X, Y, Z), tmpQ, tmpS.set(f, f, f)); acM.copy(tmpM);
        (hy ? B.極音速飛彈 : B.巡弋飛彈).add(acM, 1, 1, 1, 0, 0.12); tail(hy ? 1 : 0.9, hy ? 0.5 : 0.26, hy ? 3 : 1, i, dt); }
      else if (b.type === 'tracer') { tmpQ.setFromAxisAngle(Y_AXIS, Math.atan2(b.vx || 0, b.vy || 1)); tmpM.compose(tmpV.set(X, Y, Z), tmpQ, tmpS.set(1.7 * f, 1.5 * f, 1.25 * f)); B.shot.add(tmpM, 1, 0.3, 0.1, 1); }
      else if (b.type === 'needle') { tmpQ.setFromAxisAngle(Y_AXIS, Math.atan2(b.vx || 0, b.vy || 1)); tmpM.compose(tmpV.set(X, Y, Z), tmpQ, tmpS.set(1.4 * f, 1.6 * f, 1.15 * f)); acM.copy(tmpM); B.needle.add(acM, 1, 0.42, 0.08, 1);
      }
      else { const big = b.type === 'big', s = (big ? 1.25 : 0.78) * f, c = big ? [1, 0.42, 0.05] : [1, 0.1, 0.55];
        tmpQ.setFromAxisAngle(Y_AXIS, t * 3 + i); tmpM.compose(tmpV.set(X, Y, Z), tmpQ, tmpS.set(s, s, s)); B.orb.add(tmpM, c[0], c[1], c[2], 1);
      }
    }
    /* 道具：自轉 */
    const it = G.items || [];
    for (let i = 0; i < it.length; i++) {
      const o = it[i], inst = B.items[o.type]; if (!inst) continue; const X = WX(o.x), Z = WZ(o.y);
      tmpQ.setFromAxisAngle(Y_AXIS, t * 2 + i); tmpE.set(o.type === 'bomb' ? 0 : 0.35, 0, o.type === 'bomb' ? 0.5 : 0); tmpQ2.setFromEuler(tmpE); tmpQ.multiply(tmpQ2);
      tmpM.compose(tmpV.set(X, 0.3 + Math.sin(t * 3 + i) * 0.1, Z), tmpQ, tmpS.set(1, 1, 1)); inst.add(tmpM, 1, 1, 1, 0, 0.25 + 0.25 * Math.sin(t * 6 + i));
    }
    /* 投彈（JDAM）→ 全畫面衝擊波 */
    for (let i = st.bombs.length - 1; i >= 0; i--) {
      const b = st.bombs[i]; b.t += dt; const k = Math.min(1, b.t / 0.4);
      if (k < 1) { tmpQ.setFromAxisAngle(Y_AXIS, Math.PI); tmpQ2.setFromAxisAngle(tmpV2.set(1, 0, 0), -0.5 - k * 0.8); tmpQ.multiply(tmpQ2);
        tmpM.compose(tmpV.set(b.x, -k * k * 5, b.z - k * 2), tmpQ, tmpS.set(1.2, 1.2, 1.2)); B.jdam.add(tmpM, 1, 1, 1, 0, 0); }
      else { explosion(b.x, -5, b.z - 2, 3, false); S.ring.spawn(0, -1, 0, 0, 0, 0, 0.9, 1, 40, 1, 0.9, 0.7, 1, { rx: 0, ry: 0, rz: 0, sy: 0.03 });
        for (let j = 0; j < 8; j++) explosion((Math.random() - 0.5) * 16, 0, (Math.random() - 0.5) * 22, 1, false);
        st.flash = 0.9; st.flashCol.setRGB(1, 0.93, 0.8); st.shake = 0.7; st.bombs.splice(i, 1); }
    }
  }

  /* 粒子 */
  const sdz = title ? 0 : dz;
  let gp = 0;
  for (const k of GAME_BATCH) { B[k].end(); gp += B[k].tris; }
  for (const k in B.items) { B.items[k].end(); gp += B.items[k].tris; }
  /* 特效預算：保留約 12 萬面給雲海與海面 */
  const bud = { v: Math.max(20000, TRI_BUDGET - gp - 70000) };
  for (const k of ['spark', 'fire', 'ring', 'debris', 'smoke', 'splash', 'wake', 'vapor']) S[k].update(dt, sdz, bud);
  let fx = 0; for (const k in S) fx += S[k].inst.tris;
  drawEnvironment(G, t, title, TRI_BUDGET - gp - fx);
  drawClouds(G, title);

  renderer.render(scene, camera);
  const inf = renderer.info.render; st.maxCalls = Math.max(st.maxCalls, inf.calls); st.maxTris = Math.max(st.maxTris, inf.triangles);
  adaptResolution(now);
  drawGen = ctxGen; return true;
}

/* 掉格自動降像素比，恢復後慢慢升回 */
function adaptResolution(now) {
  const ft = st.lastNow ? now - st.lastNow : 16; st.lastNow = now; if (ft > 250) return;
  st.avg = st.avg ? st.avg * 0.95 + ft * 0.05 : ft;
  if (st.avg > 22) st.slowT += ft; else st.slowT = 0;
  if (st.avg < 15) st.fastT += ft; else st.fastT = 0;
  if (st.slowT > 1200 && st.pr > 0.75) { st.pr = Math.max(0.75, st.pr * 0.85); renderer.setPixelRatio(st.pr); renderer.setSize(st.w, st.h, false); st.slowT = 0; st.avg = 16; }
  else if (st.fastT > 4000 && st.pr < st.prMax) { st.pr = Math.min(st.prMax, st.pr * 1.1); renderer.setPixelRatio(st.pr); renderer.setSize(st.w, st.h, false); st.fastT = 0; }
}
