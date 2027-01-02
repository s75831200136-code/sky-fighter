/* 天際戰機：第一人稱座艙畫面（乙房，第四批）
   介面：init(shared)、enter(state)、render(state, dt)、exit()、project(x,y,z) → [螢幕x, 螢幕y, 是否在前方]、stats()
   shared＝畫面3D.shared()：共用同一個 renderer（單一 WebGL context）、已載入的 Tripo 模型、貼圖、材質工廠。
   世界座標：X 右、Y 上、Z 南；海面 Y=0；機頭航向 0＝朝 -Z；1 單位＝1 個現有模型單位（戰機長約 3.2）。
   所有看得到的物件與特效都用 Tripo 模型（雲與煙用 Tripo 雲模型算出的雲圖集）；程式只負責移動、縮放、旋轉、透明度、發光、天空底色與霧、海面起伏、畫面邊緣光影。 */

import { H as 巨高, 歸屬, 部位表 as 巨部位, 關節號 as 巨節, 世界膠囊, 膠囊, 蒙皮 as 巨點 } from './座艙巨人.js?v=20270102135606'; /* 第六批：巨人的關節矩陣與部位（和碰撞同一份） */

let SH = null, THREE = null, R = null, built = false, active = false, ok = false;
let scene, cam, ckScene, ckCam, UC, UK, sky, sea, overlay, hemi, sun, hemi2, sun2, flashLight;
const B = {}, S = {}, own = []; /* own：這裡新建、離開時要釋放的材質與幾何 */
let T = {}; /* 暫存向量（init 後建立） */
const st = { scene: -1, t: 0, frame: 0, shake: 0, red: 0, crack: 0, crackP: [0, 0], flash: 0, flashC: [1, 0.8, 0.5], veil: 0, lightning: 0, nextBolt: 5, boom: 0,
  fovK: 0, gS: 1, burnS: 0, head: [0, 0, 0], maxCalls: 0, maxTris: 0, overdraw: 0, maxOver: 0, puffs: 0, dens: 0.5, w: 1, h: 1, pr: 1, prSave: 1, expSave: 1,
  lastNow: 0, avg: 16, slowT: 0, fastT: 0, cockpit: 'none', ckGlb: null, ckLoading: false, jetKey: null, trail: new Map(), lastFoe: new Map(), eyeCache: {} };

/* ───────── 敵機型別 → Tripo 模型與放大倍率（座艙模式的世界比例；甲房的命中半徑請對齊下表） ───────── */
const FOE = { /* 看圖修正：飛機視覺放大（戰機 ×1.8、Tu95 2.2），讓纏鬥距離認得出機型；放大後模型半長仍小於甲房命中半徑 r，不必改 r */
  walker: ['步行機甲', 64], flymech: ['飛行機甲', 27], space: ['空天戰機', 1.6],
  drone: ['無人機', 1.8], su35: ['Su35', 1.8], su57: ['Su57', 1.8], tu95: ['Tu95', 2.2], destroyer: ['驅逐艦', 3], boss: ['首領', 5],
  /* 別名（沿用戰役的型別名也可以） */
  interceptor: ['Su35', 1.8], felon: ['Su57', 1.8], gunship: ['Tu95', 2.2], warship: ['驅逐艦', 3], carrier: ['首領', 5],
  無人機: ['無人機', 1.8], Su35: ['Su35', 1.8], Su57: ['Su57', 1.8], Tu95: ['Tu95', 2.2], 驅逐艦: ['驅逐艦', 3], 首領: ['首領', 5]
};
const FOE_BATCH = { 無人機: 8, Su35: 8, Su57: 6, Tu95: 6, 驅逐艦: 4, 首領: 4, 空天戰機: 2 };
/* 第五批：駕駛艙專用的 Tripo 模型，進任務前才載入（不拖慢標題）。rotY 把模型正面轉到 +Z；fit：unit＝高度 1、base＝底部貼 0；box＝三邊各縮成 1（山壁、石拱照碰撞尺寸拉伸） */
const EXTRA = {
  巨型機器人: { rotY: -Math.PI / 2, fit: 'unit', cap: 1, skin: 1 }, /* 第六批：高＝1、腳底 0、正面 +Z，和 座艙巨人.js 的模型座標一致 */
  城鎮: { rotY: 0, fit: 'tile', cap: 5, town: 1, opt: 1 }, 城鎮遠: { rotY: 0, fit: 'tile', cap: 9, town: 1, opt: 1 }, 廢墟街區: { rotY: 0, fit: 'tile', cap: 3, town: 1, opt: 1 }, 廢墟街區遠: { rotY: 0, fit: 'tile', cap: 9, town: 1, opt: 1 },
  步行機甲: { rotY: -Math.PI / 2, fit: 'unit', cap: 3 }, 飛行機甲: { rotY: -Math.PI / 2, fit: 'mid', cap: 2 },
  山壁: { rotY: 0, fit: 'box', cap: 16, land: 1 }, 山壁遠: { rotY: 0, fit: 'box', cap: 90, land: 1 }, 岩山遠: { rotY: 0, fit: 'box', cap: 40, land: 1 }, 雪峰遠: { rotY: 0, fit: 'box', cap: 44, land: 1 }, 石拱: { rotY: 0, fit: 'box', cap: 6, land: 1 }
};
const 任務模型 = t => t === 3 ? ['步行機甲', '飛行機甲', '山壁', '山壁遠', '岩山遠', '石拱'] : t === 4 ? ['雪峰遠'] : t === 0 ? ['巨型機器人', '城鎮', '城鎮遠', '廢墟街區', '廢墟街區遠'] : [];
/* 座艙模型（總監用 Tripo 生成，到位後放 模型/座艙.glb）。沒有檔案時改用目前座機模型，鏡頭放在座艙罩正上方看機鼻。
   rotY：模型機頭原始方向轉成 -Z 要轉的角度；width：正規化寬度；eye：眼睛位置（盒子比例 0～1，x 左→右、y 下→上、z 前→後） */
const COCKPIT = { file: '模型/座艙.glb?v=20270102135606', rotY: -Math.PI / 2, width: 1.0, eye: [0.5, 0.82, 1.05], eyeP: [0.5, 0.885, 1.28], maxTris: 30000 }; /* eyeP：直向（寬高比 ≤0.6）的眼睛，往後、往上移讓 HUD 支架變窄、儀表板下沉；寬高比 0.6～1 之間線性過渡 */ /* 實測：座艙.glb 儀表板面向 +X（飛行員在 +X 側往 -X 看），轉 -90° 讓視線朝 -Z */
const HUD_FX = false; /* true＝畫面也畫高 G／紅閃／裂痕（甲房 HUD 已畫，預設關） */
/* 座艙三個黑螢幕的位置（座艙.glb 轉向後的模型座標：左上、右上、左下；由預覽頁點選量得） */
const SCREENS = [[[-0.2875, 0.0695, -0.0399], [-0.1426, 0.0718, -0.0395], [-0.3118, -0.0312, -0.0355]],
  [[-0.0706, 0.037, -0.0239], [0.085, 0.037, -0.0239], [-0.0748, -0.0508, -0.0354]],
  [[0.1371, 0.0728, -0.0377], [0.2899, 0.0708, -0.0377], [0.1627, -0.037, -0.0489]]];
const FAR = 9000, SEA_HALF = 7500, TRI_BUDGET = 240000, M_PER_U = 6, RDR_KM = 8; /* 三角面總預算（修正1：峰值壓到 26 萬以下）；每單位 6 公尺＝甲房 HUD 同一換算；左螢幕雷達量程 8 公里 */
const CLOUD_CELL = 650, CLOUD_R = 5200, PUFF_CAP = 420, SMOKE_CAP = 900;
/* 三個任務場景：0 晴空、1 夕陽、2 雷雨夜（顏色沿用戰役三關 STAGES，距離另訂：戰區半徑 1500、高度 20～500） */
const SCN = [
  { fogN: 350, fogF: 6400, deck: 0.42, deckY: 95, cuY: [170, 420], tower: 0.8, rain: 0 },
  { fogN: 300, fogF: 6000, deck: 0.38, deckY: 110, cuY: [160, 380], tower: 1.0, rain: 0 },
  { fogN: 160, fogF: 3600, deck: 0.62, deckY: 120, cuY: [150, 360], tower: 1.0, rain: 1 },
  { fogN: 260, fogF: 3000, deck: 0, deckY: 0, cuY: [440, 640], tower: 0.5, rain: 0, sea: 0x4f6652 }, /* 峽谷：谷底是河 */
  { fogN: 420, fogF: 5000, deck: 0.1, deckY: 60, cuY: [450, 640], tower: 0.8, rain: 0, sea: 0x24465c }, /* 雪峰：冰洋 */
  { fogN: 700, fogF: 6800, deck: 0.1, deckY: 560, cuY: [500, 660], tower: 0.8, rain: 0, land: 1, base: 0, sun: [-0.5, 0.55, 0.67] } /* 第六批 巨人關：陸地。天空沿用場景 0；太陽在玩家背後，巨人正面受光 */
];
const 場景底 = i => SCN[i].base ?? i; /* 天空、環境圖用哪一組 */

/* ───────── 初始化：只記下共用資源，真正建場景在第一次 enter ───────── */
export function init(shared) {
  if (!shared || !shared.renderer) { ok = false; throw new Error('座艙畫面：沒有 3D 共用資源（2D 模式或 WebGL 失敗）'); } /* 介面：遊戲.js 接到錯誤就改用備用畫面 */
  SH = shared; THREE = SH.THREE; R = SH.renderer; ok = true;
  T = { v: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), qFlip: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
    m: new THREE.Matrix4(), m2: new THREE.Matrix4(), acM: new THREE.Matrix4(), s: new THREE.Vector3(), e: new THREE.Euler(), c: new THREE.Color(), X: new THREE.Vector3(1, 0, 0), Z: new THREE.Vector3(0, 0, 1), Y: new THREE.Vector3(0, 1, 0), pj: new THREE.Vector3() };
  return true;
}

function track(x) { own.push(x); return x; }
function wrapGeo(part) { const g = new THREE.BufferGeometry(); g.index = part.geo.index; for (const k in part.geo.attributes) g.setAttribute(k, part.geo.attributes[k]); g.boundingSphere = part.geo.boundingSphere; return g; } /* 共用頂點資料：不可 dispose（會連戰役的緩衝一起刪） */
function fullscreenMat(frag, uniforms, o = {}) {
  return track(new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, transparent: o.transparent ?? true,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: frag }));
}

/* 雲片、煙（面向鏡頭但以世界「上方」為準的方片，飛機傾斜時雲不跟著轉）：圖/雲圖集.webp；iA.x＝透明度，iA.y＝格子 0～7，+8 鏡像，+16 遠景（霧較淡） */
function puffMat(smoke) {
  return track(new THREE.ShaderMaterial({
    defines: smoke ? { SMOKE: 1 } : {},
    uniforms: { map: { value: SH.cloudAtlas }, uBox: { value: SH.PUFF_BOX.map(b => new THREE.Vector4(...b)) }, uSunCol: UC.uSunCol, uSunDir: UC.uSunDir, uCloudCol: UC.uCloudCol, uCloudSh: UC.uCloudSh,
      uFlashL: UC.uFlashL, uFog: UC.uFogFl, uFogN: UC.uFogNear, uFogF: UC.uFogFar, uBack: { value: 0.3 }, uAmb: UC.uAmb },
    vertexShader: `
attribute vec2 iA; uniform vec4 uBox[8]; varying vec2 vUv, vQ; varying float vY, vA, vDist, vFar, vSize; varying vec3 vCol, vDir;
void main(){
  vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float w = length(instanceMatrix[0].xyz), h = length(instanceMatrix[1].xyz);
  float code = iA.y; float far = step(15.5, code); code -= far * 16.0; float mir = step(7.5, code); float cell = code - mir * 8.0;
  vec3 d = c.xyz - cameraPosition; float L = length(d); d /= max(L, 1e-4);
  vec3 Rc = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 r = cross(d, vec3(0.0, 1.0, 0.0)); float rl = length(r); r = rl > 0.2 ? r / rl : normalize(mix(Rc, r / max(rl, 1e-4), rl / 0.2)); /* 正上、正下看時改用鏡頭右方 */
  vec3 up = cross(r, d);
  vec4 bx = uBox[int(cell + 0.5)];
  float ux = mir > 0.5 ? 1.0 - uv.x : uv.x;
  vec2 q = vec2(mix(bx.x, bx.y, ux), mix(bx.z, bx.w, uv.y));
  float sx = mir > 0.5 ? 0.5 - q.x : q.x - 0.5, py = q.y - 0.5;
  vec3 p = c.xyz + r * sx * w + up * py * h;
  vec2 u = mix(vec2(0.004), vec2(0.996), q); float col = mod(cell, 4.0), row = floor(cell / 4.0);
  vUv = vec2((col + u.x) / 4.0, (1.0 - row + u.y) / 2.0); vQ = uv; vY = q.y; vA = iA.x; vCol = instanceColor; vDist = L; vFar = far; vSize = max(w, h); vDir = d;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: `
uniform sampler2D map; uniform vec3 uSunCol, uSunDir, uCloudCol, uCloudSh, uFog, uAmb; uniform float uFlashL, uBack, uFogN, uFogF;
varying vec2 vUv, vQ; varying float vY, vA, vDist, vFar, vSize; varying vec3 vCol, vDir;
void main(){
  vec4 t = texture2D(map, vUv);
  float ab = texture2D(map, vUv, 2.5).a * smoothstep(0.0, 0.14, vQ.x) * smoothstep(0.0, 0.14, 1.0 - vQ.x) * smoothstep(0.0, 0.16, vQ.y) * smoothstep(0.0, 0.1, 1.0 - vQ.y);
  float a = mix(t.a, ab, 0.65 * (1.0 - smoothstep(0.3, 0.62, vY))) * vA;
  a *= smoothstep(vSize * 0.22, vSize * 0.75, vDist); /* 鏡頭鑽進雲裡：近處雲片淡出，改由畫面白霧接手（不畫整片大方片） */
  if (a < 0.004) discard;
  float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
  float back = pow(clamp(dot(vDir, uSunDir), 0.0, 1.0), 6.0);
#ifdef SMOKE
  vec3 c = vCol * (uAmb * 1.1 + uSunCol * (0.25 + 0.35 * vY)) * (0.7 + lum * 0.45);
  c += uSunCol * back * 0.25 * smoothstep(0.0, 0.5, t.a) * (1.0 - smoothstep(0.5, 0.95, t.a));
#else
  vec3 tint = mix(uCloudSh, uCloudCol, smoothstep(0.25, 0.92, vY * 0.55 + lum * 0.5));
  vec3 c = t.rgb * tint * vCol;
  float edge = smoothstep(0.0, 0.35, t.a) * (1.0 - smoothstep(0.35, 0.9, t.a));
  c += uSunCol * (uBack * 0.35 + back * 0.8) * edge;
#endif
  c += uCloudCol * uFlashL * 0.8;
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog, smoothstep(uFogN, uFogF, vDist) * (vFar > 0.5 ? 0.6 : 0.97));
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.NormalBlending
  }));
}

/* 海面：Tripo 海面磚攤成一大片、跟著鏡頭移動；波紋法線依世界座標計算（不會跟著滑動），遠處依像素大小收掉細波避免閃爍，最後淡進地平線霧色 */
function seaMat() {
  return track(new THREE.ShaderMaterial({
    uniforms: { uTime: UC.uTime, uSea: UC.uSeaCol, uSunDir: UC.uSunDir, uSunCol: UC.uSunCol, uFog: UC.uFogFl, uFogN: UC.uFogNear, uFogF: UC.uFogFar, uAmb: UC.uAmb, uFlashL: UC.uFlashL,
      uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlint: { value: 1 }, uLift: { value: new THREE.Color(0, 0, 0) } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); wp.y = 0.0; vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: `
uniform float uTime, uFogN, uFogF, uFlashL, uGlint; uniform vec3 uLift, uSea, uSunDir, uSunCol, uFog, uAmb, uZen, uHor; varying vec3 vW;
float lost = 0.0;
vec2 wave(vec2 p, vec2 d, float k, float s, float a, float fp){ float fade = 1.0 - smoothstep(0.2, 0.85, fp * k); lost += a * a * (1.0 - fade * fade); return d * cos(dot(p, d) * k + uTime * s) * a * fade; } /* 一個像素內裝不下的細波收掉（避免條紋閃爍），改算進反光粗糙度 */
void main(){
  vec3 V = cameraPosition - vW; float L = length(V); V /= L; vec2 p = vW.xz; float fp = length(fwidth(p));
  vec2 g = vec2(0.0);
  for (int i = 0; i < 9; i++) { float fi = float(i), an = fi * 2.39996 + 0.7, k = 0.09 * pow(1.62, fi); /* 九道波：黃金角分散方向、波長由 70 到 1.5 單位，避免規則條紋 */
    g += wave(p + vec2(fi * 37.0, fi * 91.0), vec2(cos(an), sin(an)), k, 0.7 + sqrt(k) * 2.2, (i < 2 ? 0.018 : 0.03) * (0.8 + 0.4 * fract(fi * 0.618)), fp); }
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  float ndv = max(dot(N, V), 0.0), fr = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 Rf = reflect(-V, N); Rf.y = abs(Rf.y);
  vec3 skyc = mix(uHor, uZen, smoothstep(0.0, 0.6, Rf.y));
  vec3 body = uSea * (uAmb * 0.9 + uSunCol * max(dot(N, uSunDir), 0.0) * 0.3);
  vec3 c = mix(body, skyc, min(1.0, fr * 0.95));
  float s = max(dot(Rf, uSunDir), 0.0);
  float ex = clamp(1.6 / (lost + 0.0018), 25.0, 900.0), en = sqrt(ex / 900.0); /* 遠處細波看不清：反光變寬變柔，亮度守恆 */
  c += uSunCol * (pow(s, ex) * 9.0 * en + pow(s, ex * 0.1) * 0.7 * en + pow(s, 10.0) * 0.08) * uGlint;
  c += uHor * uFlashL * 0.2;
  c += uLift * max(0.0, 0.7 + 6.0 * (N.x * 0.6 + N.z * 0.8) + 4.0 * length(g)); /* 夜間暗部提亮：依波面斜率明暗，俯視時看得出海面紋理 */
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  float f = smoothstep(uFogN, uFogF, L); gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog, f * f * (3.0 - 2.0 * f) * 0.35 + f * 0.65);
  #include <colorspace_fragment>
}`
  }));
}

/* ───────── 建場景（第一次 enter） ───────── */
function build() {
  const P = SH.parts;
  UC = SH.newUniforms(); UC.uBend.value = 0; UC.uBendMode.value = 0; UC.uBendZ.value = 1e6;
  UK = Object.assign({}, UC, { uNight: { value: 0 }, uFlashL: { value: 0 } }); /* 座艙用：夜關不加冷色輪廓光（座艙在陰影裡） */
  scene = new THREE.Scene(); ckScene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(70, 1, 0.6, FAR); ckCam = new THREE.PerspectiveCamera(70, 1, 0.02, 30);
  hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.5); sun = new THREE.DirectionalLight(0xffffff, 3); scene.add(hemi, sun, sun.target);
  hemi2 = new THREE.HemisphereLight(0xffffff, 0x888888, 0.5); sun2 = new THREE.DirectionalLight(0xffffff, 3); ckScene.add(hemi2, sun2, sun2.target);
  flashLight = new THREE.PointLight(0xffa050, 0, 260, 1.4); scene.add(flashLight);
  /* 座艙補光：環境光＋頭頂上方一盞弱燈，讓儀表看得清（模型本身偏暗） */
  st.ckAmb = new THREE.AmbientLight(0xdfe6f0, 0.6); st.ckLamp = new THREE.PointLight(0xfff2e0, 0.5, 2, 1.2); st.ckLamp.position.set(0, 0.18, 0.05); ckScene.add(st.ckAmb, st.ckLamp);
  /* 螢幕畫面：一張 960×240 畫布分三格（雷達、姿態、武器狀態），每 0.15 秒重畫 */
  st.mfdCv = document.createElement('canvas'); st.mfdCv.width = 960; st.mfdCv.height = 240; st.mfdTex = track(new THREE.CanvasTexture(st.mfdCv)); st.mfdTex.colorSpace = THREE.SRGBColorSpace;
  st.mfdMat = track(new THREE.MeshBasicMaterial({ map: st.mfdTex, toneMapped: false, fog: false }));
  scene.fog = new THREE.Fog(0xcccccc, 300, 6000);
  const quad = track(new THREE.PlaneGeometry(2, 2));
  /* 天空：依視線仰角做鈷藍→淡青白漸層，地平線以下＝霧色（與海面遠端同一色，看不到海的邊界） */
  sky = new THREE.Mesh(quad, fullscreenMat(`
    uniform mat4 uInvP; uniform mat3 uRot; uniform vec3 uZen, uMid, uHor, uFog, uSunDir, uSunC; uniform float uFlashL, uSunA; varying vec2 vP;
    void main(){ vec4 v = uInvP * vec4(vP, 1.0, 1.0); vec3 d = normalize(uRot * (v.xyz / v.w)); float e = d.y;
      vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.2, e)); c = mix(c, uZen, smoothstep(0.16, 0.85, e));
      c += vec3(0.5, 0.58, 0.75) * uFlashL * 0.5 * (0.5 + max(e, 0.0));
      c = mix(uFog, c, smoothstep(-0.02, 0.035, e));
      float s = dot(d, uSunDir);
      c += uSunC * (exp((s - 1.0) * 5000.0) * 0.9 + exp((s - 1.0) * 180.0) * 0.22 + exp((s - 1.0) * 9.0) * 0.07) * uSunA + uSunC * smoothstep(0.99994, 0.99997, s) * 2.0 * uSunA;
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`, { uInvP: { value: new THREE.Matrix4() }, uRot: { value: new THREE.Matrix3() }, uZen: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
    uFog: UC.uFogFl, uSunDir: UC.uSunDir, uSunC: { value: new THREE.Color() }, uFlashL: UC.uFlashL, uSunA: { value: 1 } }, { transparent: false }));
  sky.renderOrder = -100; sky.frustumCulled = false; scene.add(sky);
  /* 畫面邊緣光影（第二段、最上層）：太陽眩光、高 G 邊緣變暗、中彈紅閃與裂痕、穿雲白霧、爆炸閃光 */
  overlay = new THREE.Mesh(quad, fullscreenMat(`
    uniform vec2 uSunP, uCrackP; uniform vec3 uSunC, uFlashC, uVeilC; uniform float uGlare, uAsp, uFlash, uRed, uG, uVeil, uCrack, uTime; varying vec2 vP;
    float h1(float n){ return fract(sin(n * 91.345) * 47453.5453); }
    void main(){
      vec2 dS = (vP - uSunP) * vec2(uAsp, 1.0); float rS = length(dS);
      vec3 add = uSunC * (exp(-rS * 1.8) * 0.5 + exp(-rS * rS * 7.0) * 0.45) * uGlare + uFlashC * uFlash;
      vec2 e = vP * vec2(min(uAsp, 1.6) * 0.78, 1.0); float r = length(e);
      float aG = uG * smoothstep(0.25, 1.15, r) * 0.92;                       /* 高 G：視野由外往內變暗 */
      float aR = uRed * (0.18 + smoothstep(0.3, 1.2, r) * 0.7);                /* 中彈紅閃 */
      float aV = uVeil * (0.78 + 0.22 * sin(vP.x * 3.0 + uTime * 1.7) * sin(vP.y * 2.0 - uTime * 1.1)); /* 穿雲 */
      /* 裂痕感：以中彈點為中心的放射細線＋兩圈折線 */
      vec2 q = (vP - uCrackP) * vec2(uAsp, 1.0); float rq = length(q), th = atan(q.y, q.x) / 6.2832 * 9.0;
      float id = floor(th), fk = th - id + (h1(id) - 0.5) * 0.25 + sin(rq * 23.0 + id) * 0.02;
      float ln = 1.0 - smoothstep(0.0015, 0.004, abs(fract(fk) - 0.5) * 6.2832 / 9.0 * rq);
      ln *= step(h1(id + 7.0), 0.82) * (1.0 - smoothstep(0.18 + h1(id + 3.0) * 0.45, 0.25 + h1(id + 3.0) * 0.5, rq)) * smoothstep(0.01, 0.03, rq);
      float rg = abs(rq - 0.09 - 0.012 * sin(th * 5.0)) ; ln = max(ln, (1.0 - smoothstep(0.0015, 0.0045, rg)) * 0.8);
      float aC = uCrack * ln * 0.75;
      float a = 1.0 - (1.0 - aG) * (1.0 - aR) * (1.0 - aV) * (1.0 - aC);
      vec3 col = vec3(0.0) * aG + vec3(0.75, 0.04, 0.02) * aR + uVeilC * aV + vec3(0.85, 0.92, 0.95) * aC;
      gl_FragColor = vec4(add + col, clamp(a, 0.0, 1.0));
    }`, { uSunP: { value: new THREE.Vector2() }, uSunC: { value: new THREE.Color() }, uGlare: { value: 0 }, uAsp: { value: 1 }, uFlash: { value: 0 }, uFlashC: { value: new THREE.Color() },
    uRed: { value: 0 }, uG: { value: 0 }, uVeil: { value: 0 }, uVeilC: { value: new THREE.Color() }, uCrack: { value: 0 }, uCrackP: { value: new THREE.Vector2() }, uTime: UC.uTime }));
  overlay.material.blending = THREE.CustomBlending; overlay.material.blendSrc = THREE.OneFactor; overlay.material.blendDst = THREE.OneMinusSrcAlphaFactor;
  overlay.renderOrder = 1000; overlay.frustumCulled = false; ckScene.add(overlay);

  /* 穿雲白霧：畫在世界那一段的最上層，座艙內部（第二段）不被霧蓋住 */
  const vm = fullscreenMat(`uniform vec3 uC; uniform float uV, uTime; varying vec2 vP;
    void main(){ float a = uV * (0.8 + 0.2 * sin(vP.x * 3.0 + uTime * 1.7) * sin(vP.y * 2.0 - uTime * 1.1)); gl_FragColor = vec4(uC * a, a); }`, { uC: overlay.material.uniforms.uVeilC, uV: { value: 0 }, uTime: UC.uTime });
  vm.blending = THREE.CustomBlending; vm.blendSrc = THREE.OneFactor; vm.blendDst = THREE.OneMinusSrcAlphaFactor;
  st.veilQ = new THREE.Mesh(quad, vm); st.veilQ.renderOrder = 900; st.veilQ.frustumCulled = false; scene.add(st.veilQ);
  /* 海面 */
  sea = new THREE.Mesh(wrapGeo(P.海面), seaMat()); sea.frustumCulled = false; sea.renderOrder = -50; scene.add(sea);
  const lit = (k, o) => track(SH.litMaterial(P[k].map, o || { metal: 0.5, rough: 0.48, env: 0.6 }, UC));
  const fx = (mode, k, o) => track(SH.fxMaterial(mode, P[k].map, o || {}, UC));
  const Inst = SH.Inst, Sim = SH.Sim;
  for (const k in FOE_BATCH) B[k] = new Inst(P[k], lit(k, k === '驅逐艦' ? { metal: 0.35, rough: 0.55 } : undefined), FOE_BATCH[k], 0);
  B.fix = new Inst(P.維修, lit('維修', { metal: 0.3, rough: 0.5 }), 8, 0); B.ammo = new Inst(P.強化, lit('強化', { metal: 0.3, rough: 0.5 }), 8, 0);
  B.prop = new Inst(P.螺旋槳, fx('BLUR', '螺旋槳'), 24, 3);
  B.mslOwn = new Inst(P.飛彈, lit('飛彈', { metal: 0.4, rough: 0.45 }), 16, 0);
  B.mslFoe = new Inst(P.敵飛彈, lit('敵飛彈', { metal: 0.4, rough: 0.45 }), 16, 0);
  B.flame = new Inst(P.尾焰, fx('FLAME', '尾焰', { len: Math.max(0.01, -P.尾焰.box.min.z), colB: 0xff7a2a, near: [2.5, 12] }), 140, 9);
  B.glow = new Inst(P.砲彈, fx('FIRE', '砲彈', { colB: 0xffa040, tex: 0.1, near: [2.5, 12] }), 60, 9);
  B.shot = new Inst(P.曳光彈, fx('FIRE', '曳光彈', { colB: 0xff8a20, tex: 0.1, near: [4, 22] }), 220, 20); /* near：貼近鏡頭逐像素淡出（修正2 白方塊） */ /* 發光模式：細到一兩個像素時也不會變成黑線 */
  /* 特效粒子 */
  B.fire = new Inst(P.火球, fx('FIRE', '火球', { colB: 0xd2401a }), 56, 7); S.fire = new Sim(B.fire);
  B.smoke = new Inst(P.黑煙, fx('SMOKE', '黑煙'), 56, 6); S.smoke = new Sim(B.smoke);
  B.spark = new Inst(P.砲彈, fx('FIRE', '砲彈', { colB: 0xff6a10, tex: 0.1 }), 180, 8); S.spark = new Sim(B.spark);
  B.debris = new Inst(P.殘骸, lit('殘骸', { metal: 0.5, rough: 0.6 }), 36, 0); S.debris = new Sim(B.debris, { lit: true });
  const fr = P.火球.box.getSize(new THREE.Vector3()); B.ring = new Inst(P.火球, fx('RING', '火球', { r: Math.max(fr.x, fr.z) / 2, side: THREE.DoubleSide }), 12, 8); S.ring = new Sim(B.ring);
  B.shock = new Inst(P.火球, B.ring.mesh.material, 8, 8); B.rock = new Inst(P.殘骸, lit('殘骸', { metal: 0.1, rough: 0.9 }), 6, 0); st.ringR = Math.max(fr.x, fr.z) / 2 * 0.6; st.glowR = Math.max(...P.砲彈.box.getSize(new THREE.Vector3()).toArray()) / 2;
  B.splash = new Inst(P.水花, fx('SMOKE', '水花'), 36, -3); S.splash = new Sim(B.splash);
  /* 雲、煙（方片） */
  const pq = track(new THREE.PlaneGeometry(1, 1)), qp = { geo: pq, tris: 2, map: SH.cloudAtlas, box: new THREE.Box3() };
  B.puff = new Inst(qp, puffMat(false), PUFF_CAP, -20);
  B.trail = new Inst(qp, puffMat(true), SMOKE_CAP, 5); S.trail = new Sim(B.trail);
  for (const k in B) scene.add(B[k].mesh);
  建氣流();
  built = true;
}

/* ───────── 速度感：近處掠過的氣流線與雲絲（位置全在著色器裡算，一次繪製、約 560 三角面） ───────── */
let 氣流 = null;
function 建氣流() {
  const N1 = 230, N2 = 52, n = N1 + N2, g = track(new THREE.InstancedBufferGeometry()), sd = new Float32Array(n * 4);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < n; i++) { sd[i * 4] = hash(i, 71); sd[i * 4 + 1] = hash(i, 72); sd[i * 4 + 2] = hash(i, 73); sd[i * 4 + 3] = i < N1 ? hash(i, 74) * 0.9 : 1 + hash(i, 75) * 0.9; }
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(sd, 4)); g.instanceCount = n;
  const m = track(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uVel: { value: new THREE.Vector3(0, 0, -1) }, uSpd: { value: 56 }, uCol: UC.uCloudCol },
    vertexShader: `attribute vec4 aS; uniform vec3 uVel; uniform float uSpd; varying vec2 vP; varying float vA; varying float vK; varying float vR;
    void main() { float k = step(1.0, aS.w), r1 = fract(aS.w); vec3 B = mix(vec3(84.0), vec3(250.0, 170.0, 250.0), k);
      vec3 r = mod(aS.xyz * B - cameraPosition, B) - B * 0.5; vec3 c = (viewMatrix * vec4(r + cameraPosition, 1.0)).xyz, d = normalize((viewMatrix * vec4(uVel, 0.0)).xyz);
      vec3 s = normalize(cross(d, c) + vec3(1e-5)); float w = mix(0.05 + 0.07 * r1, 8.0 + 14.0 * r1, k), L = mix(uSpd * 0.075, w * 1.5 + uSpd * 0.2, k);
      vec3 q = abs(r) / B; float e = 1.0 - smoothstep(0.36, 0.5, max(q.x, max(q.y, q.z))), z = -c.z, a = length(c.xy) / max(z, 0.1);
      float kv = smoothstep(45.0, 130.0, uSpd);
      vA = e * mix(smoothstep(3.0, 9.0, z) * smoothstep(0.16, 0.5, a) * (0.3 + 0.55 * kv), smoothstep(14.0, 46.0, z) * smoothstep(0.05, 0.3, a) * (0.5 + 0.2 * kv), k);
      vP = position.xy * 2.0; vK = k; vR = r1 * 40.0;
      gl_Position = vA < 0.004 || z < 1.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * vec4(c + d * position.y * L + s * position.x * w, 1.0); }`,
    fragmentShader: `uniform vec3 uCol; varying vec2 vP; varying float vA; varying float vK; varying float vR;
    float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
    float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    void main() { float a; if (vK < 0.5) a = (1.0 - vP.x * vP.x) * (1.0 - vP.y * vP.y); else { float n = ns(vP * vec2(3.0, 1.3) + vR) * 0.65 + ns(vP * vec2(7.0, 2.6) + vR) * 0.35; a = smoothstep(1.0, 0.0, length(vP)) * smoothstep(0.25, 0.8, n) * 1.6; }
      gl_FragColor = vec4(mix(uCol, vec3(1.0), 0.5), min(1.0, a) * vA); if (gl_FragColor.a < 0.004) discard; }` }));
  氣流 = new THREE.Mesh(g, m); 氣流.frustumCulled = false; 氣流.renderOrder = 6; scene.add(氣流);
}

/* ───────── 場景時段 ───────── */
function applyScene(i) {
  i = Math.max(0, Math.min(SCN.length - 1, i | 0)); st.scene = i;
  const c = SCN[i], b0 = 場景底(i), s = SH.STAGES[b0], sd = new THREE.Vector3(...(c.sun || s.sun)).normalize(); sea.visible = !c.land; if (land) land.visible = !!c.land;
  UC.uSunDir.value.copy(sd); UC.uSunCol.value.set(s.sunCol).multiplyScalar(s.sunI / 3);
  UC.uAmb.value.set(s.hemiS).multiplyScalar(s.hemiI * 1.1); UC.uFogCol.value.set(s.fog); UC.uNight.value = s.storm ? 1 : 0;
  UC.uFogNear.value = c.fogN; UC.uFogFar.value = c.fogF; UC.uCloudCol.value.set(s.cloud); UC.uCloudSh.value.set(s.cloudSh); UC.uSeaCol.value.set(c.sea ?? s.sea);
  for (const [L, H] of [[sun, hemi], [sun2, hemi2]]) { L.color.set(s.sunCol); L.intensity = s.sunI; L.position.copy(sd).multiplyScalar(50); L.target.position.set(0, 0, 0); H.color.set(s.hemiS); H.groundColor.set(s.hemiG); H.intensity = s.hemiI; }
  st.hemiI = s.hemiI; st.ckK = [1, 0.85, 0.42, 0.95, 1][b0]; st.ckAmb.intensity = [0.4, 0.42, 0.32, 0.4, 0.4][b0]; st.ckLamp.intensity = [0.35, 0.4, 0.5, 0.35, 0.35][b0]; /* 座艙內部亮度：夜裡座艙在陰影中，不可比外面亮 */
  scene.environment = ckScene.environment = SH.envTargets[b0] || null;
  const u = sky.material.uniforms; u.uZen.value.set(s.zen); u.uMid.value.set(s.mid); u.uHor.value.set(s.hor); u.uSunC.value.set(s.sunCol);
  const su = sea.material.uniforms; su.uZen.value.set(s.zen); su.uHor.value.set(s.hor); su.uGlint.value = s.storm ? 0.25 : s.glint[1] * 0.8 + 0.2; /* 雷雨夜：月光反光弱 */ su.uLift.value.setRGB(...(s.storm ? [0.010, 0.016, 0.026] : [0, 0, 0]));
  overlay.material.uniforms.uSunC.value.set(s.sunCol); overlay.material.uniforms.uVeilC.value.set(s.cloud).lerp(new THREE.Color(s.fog), 0.4);
  B.puff.mesh.material.uniforms.uBack.value = s.back; st.glare = s.glare; st.exp = s.exp;
  R.toneMappingExposure = s.exp;
}

/* ───────── 第五批：山壁、石拱、機甲 ───────── */
const XP = {}, 載中 = new Set(); /* 已載入的額外模型、載入中的選配 */
function fitExtra(list, c) { const o = list[0], g = o.geo; if (c.rotY) g.applyMatrix4(new THREE.Matrix4().makeRotationY(c.rotY)); g.computeBoundingBox(); const b = g.boundingBox, z = b.getSize(new THREE.Vector3()), m = b.getCenter(new THREE.Vector3()), k = c.fit === 'box' ? [1 / z.x, 1 / z.y, 1 / z.z] : c.fit === 'tile' ? [1 / z.x, 1 / z.x, 1 / z.z] : [1 / z.y, 1 / z.y, 1 / z.y];
  g.translate(-m.x, c.fit === 'mid' ? -m.y : -b.min.y, -m.z); g.applyMatrix4(new THREE.Matrix4().makeScale(...k)); g.computeBoundingBox(); g.computeBoundingSphere(); if (o.map) o.map.anisotropy = c.land || c.skin || c.town ? 8 : 4; return { geo: g, map: o.map, box: g.boundingBox.clone(), tris: (g.index ? g.index.count : g.attributes.position.count) / 3 }; }
/* 進任務前呼叫：把這個任務要的模型載好；缺檔時丟出錯誤，由 遊戲.js 決定改用沒有山壁的版本 */
export async function 預載(task) {
  const all = 任務模型(task | 0).filter(k => !XP[k] && !載中.has(k)), need = all.filter(k => !EXTRA[k].opt), 選 = all.filter(k => EXTRA[k].opt); let bad = null;
  const 載 = async k => { for (let i = 0; i < 3 && !XP[k]; i++) { const l = await SH.loadExtra('模型/' + k + '.glb?v=20270102135606'); if (l) XP[k] = fitExtra(l, EXTRA[k]); else await new Promise(r => setTimeout(r, 300 + i * 400)); } if (!XP[k] && !EXTRA[k].opt) bad = k; };
  /* 城鎮模型、地面圖是選配：最多等 6 秒，沒到就先進場，到了再補上；只有首領模型是必需 */
  const 補上 = () => { if (!active || !built) return; try { addExtraBatches(); if (land && 地圖) land.material.uniforms.uTown.value = 地圖; } catch (e) { console.warn(e); } }; /* 每個檔一到就各自補上 */
  const 補 = async () => { await Promise.all(選.map(async k => { 載中.add(k); try { await 載(k); } finally { 載中.delete(k); 補上(); } })); };
  const 圖片 = async () => { if ((task | 0) !== 0 || 地圖 || 載中.has('圖')) return; 載中.add('圖'); try { const tx = await new THREE.TextureLoader().loadAsync(new URL('圖/城鎮地面.webp?v=20270102135606', import.meta.url).href); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; 地圖 = tx; } catch (e) { /* 用素色地面 */ } finally { 載中.delete('圖'); 補上(); } };
  const 選配 = Promise.all([補(), 圖片()]).catch(() => {});
  await Promise.all([...need.map(載), Promise.race([選配, new Promise(r => setTimeout(r, 6000))])]);
  if (bad) throw new Error('模型載入失敗：' + bad);
}
function addExtraBatches() { if (XP.巨型機器人 && !巨) 建巨人(); if (!land) 建陸地(); for (const k in XP) if (!B[k] && !EXTRA[k].skin) { const c = EXTRA[k]; SH.parts[k] = SH.parts[k] || XP[k];
  B[k] = new SH.Inst(XP[k], track(SH.litMaterial(XP[k].map, c.land || c.town ? { metal: 0, rough: 0.92, env: 0.35, rim: c.town ? 0.05 : 0.22 } : { metal: 0.45, rough: 0.5, env: 0.9, rim: 1.1 }, UC)), c.cap, 0); scene.add(B[k].mesh); if (!c.land && !c.town) FOE_BATCH[k] = c.cap; } }
function drawLand(state) {
  for (const k in XP) if (EXTRA[k].land && B[k]) B[k].begin(); B.fix.begin(); B.ammo.begin();
  const L = state.地形, c = cam.position; if (L) {
    for (const list of [L.inst, L.arch]) for (const o of list) {
      const d = Math.hypot(o.x - c.x, o.z - c.z), R = Math.hypot(o.sx, o.sz, o.sy) / 2; if (d - R > SCN[st.scene].fogF || !visible(o.x, o.sy / 2, o.z, R)) continue;
      const near = o.k === '石拱' ? '石拱' : o.k === '山壁' && d < 430 && B.山壁 && B.山壁.n < 15 ? '山壁' : o.k + '遠', I = B[near]; if (!I) continue;
      T.m.compose(T.v.set(o.x, -1, o.z), T.q.setFromAxisAngle(T.Y, o.rot), T.s.set(o.sx, o.sy, o.sz)); I.add(T.m, o.c, o.c, o.c, 1, 0); }
  }
  for (const it of state.items || []) { if (it.got) continue; const d = Math.hypot(it.x - c.x, it.z - c.z); if (d > 900 || !visible(it.x, it.y, it.z, 10)) continue; T.m.compose(T.v.set(it.x, it.y, it.z), T.q.setFromAxisAngle(T.Y, st.t * 1.5), T.s.set(9, 9, 9)); B[it.type].add(T.m, 1, 1, 1, 1, 0.25); }
  for (const k in XP) if (EXTRA[k].land && B[k]) B[k].end(); B.fix.end(); B.ammo.end();
}

/* ───────── 第六批：巨人首領、城鎮、環繞雲 ───────── */
let 巨 = null, land = null, 地圖 = null, 格圖 = null; /* 格圖：16×16 格，R＝種類（0 農田、1 城鎮、2 廢墟）、G＝轉向 0～3 */
const 格 = 260, 格數 = 16, 格半 = 8, 格資料 = new Uint8Array(格數 * 格數 * 4);
/* 巨人：Tripo 模型整塊分給 13 個關節（硬表面，只在接縫短距離混合），矩陣直接用 state.巨人.M，畫面和碰撞永遠一致 */
function 建巨人() {
  const x = XP.巨型機器人, g = x.geo, p = g.attributes.position, n = p.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const [a, b, w] = 歸屬(p.getX(i), p.getY(i), p.getZ(i)); si[i * 4] = a; si[i * 4 + 1] = b; sw[i * 4] = 1 - w; sw[i * 4 + 1] = w; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setAttribute('iA', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  const bones = []; for (let i = 0; i < 13; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; bones.push(b); }
  const mat = SH.litMaterial(x.map, { metal: 0.4, rough: 0.58, env: 0.6, rim: 0.35 }, UC), m = new THREE.SkinnedMesh(g, mat);
  m.bindMode = THREE.DetachedBindMode; m.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4()); m.frustumCulled = false; m.visible = false; scene.add(m);
  track(mat); 巨 = { mesh: m, bones };
}
const 影序 = Array.from({ length: 16 }, (_, i) => i); /* 影子用前 16 條膠囊（後面的腳掌細部影子看不出來） */
function 擺巨人(state) {
  if (!巨) return; const g = state.巨人; 巨.mesh.visible = !!g; if (!g) return; const M = g.M;
  for (let j = 0; j < 13; j++) { const o = j * 12; 巨.bones[j].matrixWorld.set(M[o], M[o + 1], M[o + 2], M[o + 3], M[o + 4], M[o + 5], M[o + 6], M[o + 7], M[o + 8], M[o + 9], M[o + 10], M[o + 11], 0, 0, 0, 1); }
  /* 地面影子：把身體膠囊沿太陽方向投到地面 */
  if (land) { const u = land.material.uniforms.uCap.value, d = UC.uSunDir.value, kx = d.x / d.y, kz = d.z / d.y, L = 世界膠囊(g, 巨.caps || (巨.caps = [])), R = land.material.uniforms.uCapR.value; for (let i = 0; i < 16; i++) { const C = L[影序[i]]; u[i].set(C.a[0] - C.a[1] * kx, C.a[2] - C.a[1] * kz, C.b[0] - C.b[1] * kx, C.b[2] - C.b[1] * kz); R[i] = C.r; } }
}
/* 陸地：遠近都用 Tripo 城鎮、廢墟的俯視圖鋪（圖/城鎮地面.webp），其餘是程式算的農田；近處再放立體模型 */
function 建陸地() {
  格圖 = track(new THREE.DataTexture(格資料, 格數, 格數)); 格圖.needsUpdate = true;
  const blank = track(new THREE.DataTexture(new Uint8Array([104, 112, 84, 255]), 1, 1)); blank.needsUpdate = true;
  land = new THREE.Mesh(sea.geometry, track(new THREE.ShaderMaterial({
    uniforms: { uGrid: { value: 格圖 }, uTown: { value: 地圖 || blank }, uCap: { value: Array.from({ length: 16 }, () => new THREE.Vector4(9e5, 9e5, 9e5, 9e5)) }, uCapR: { value: new Float32Array(16) }, uTime: UC.uTime, uSunDir: UC.uSunDir, uSunCol: UC.uSunCol, uAmb: UC.uAmb, uFog: UC.uFogFl, uFogN: UC.uFogNear, uFogF: UC.uFogFar },
    vertexShader: 'varying vec3 vW; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); wp.y = 0.0; vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: `
uniform sampler2D uGrid, uTown; uniform vec4 uCap[16]; uniform float uCapR[16]; uniform vec3 uSunDir, uSunCol, uFog, uAmb; uniform float uTime, uFogN, uFogF; varying vec3 vW;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
void main(){
  vec2 p = vW.xz; float L = length(cameraPosition - vW), fp = length(fwidth(p));
  /* 農田：大區塊各自轉向，田塊長短不一，田埂與犁溝遠處收掉 */
  vec2 big = floor(p / 520.0 + 0.5 * vec2(ns(p / 700.0), ns(p / 700.0 + 9.0))); float an = h2(big) * 3.14; vec2 q = mat2(cos(an), -sin(an), sin(an), cos(an)) * p;
  float row = floor(q.y / 64.0); vec2 cell = vec2(floor((q.x + h2(vec2(row, big.x)) * 150.0) / 118.0), row), lc = vec2(fract((q.x + h2(vec2(row, big.x)) * 150.0) / 118.0) * 118.0, fract(q.y / 64.0) * 64.0);
  float k = h2(cell + big * 7.0); vec3 c = k < 0.34 ? vec3(0.17, 0.23, 0.07) : k < 0.56 ? vec3(0.27, 0.29, 0.10) : k < 0.76 ? vec3(0.40, 0.33, 0.16) : k < 0.9 ? vec3(0.23, 0.17, 0.10) : vec3(0.11, 0.18, 0.06);
  c *= 0.82 + 0.36 * ns(p / 23.0); c *= 1.0 + 0.14 * sin(q.y * 1.3) * (1.0 - smoothstep(0.6, 2.2, fp));
  float ed = min(min(lc.x, 118.0 - lc.x), min(lc.y, 64.0 - lc.y)); c = mix(c, vec3(0.07, 0.11, 0.04), (1.0 - smoothstep(1.2, 2.6 + fp, ed)) * 0.75);
  float fo = smoothstep(0.58, 0.68, ns(p / 330.0 + 3.7)); c = mix(c, vec3(0.05, 0.10, 0.035) * (0.7 + 0.8 * ns(p / 7.0)), fo); /* 樹林 */
  /* 城鎮、廢墟格 */
  vec2 g = p / ${格.toFixed(1)}, gi = floor(g), gf = fract(g) - 0.5;
  if (max(abs(gi.x + 0.5), abs(gi.y + 0.5)) < ${格半.toFixed(1)}) { vec4 t = texture2D(uGrid, (gi + ${(格半 + 0.5).toFixed(1)}) / ${格數.toFixed(1)}); float kind = floor(t.r * 255.0 + 0.5), ro = floor(t.g * 255.0 + 0.5) * 1.5707963;
    if (kind > 0.5) { float co = cos(ro), si = sin(ro); vec2 l = vec2(gf.x * co - gf.y * si, gf.x * si + gf.y * co); vec2 uv = vec2(l.x + 0.5, 0.5 - l.y); uv = clamp(uv, 0.006, 0.994); uv.x = (uv.x + (kind > 1.5 ? 1.0 : 0.0)) * 0.5;
      vec3 tc = textureGrad(uTown, uv, dFdx(l) * vec2(0.5, -1.0), dFdy(l) * vec2(0.5, -1.0)).rgb; c = mix(c, tc * 0.95, 1.0); } }
  /* 巨人影子（柔邊）與雲影 */
  float sh = 1.0; for (int i = 0; i < 16; i++) { vec2 a = uCap[i].xy, b = uCap[i].zw - a, d = p - a; float h = clamp(dot(d, b) / max(dot(b, b), 1.0), 0.0, 1.0); sh = min(sh, smoothstep(uCapR[i] * 0.72, uCapR[i] * 1.2, length(d - b * h))); }
  float cl = smoothstep(0.5, 0.72, ns(p / 620.0 + uTime * 0.006)); sh = min(sh, 1.0 - 0.45 * cl);
  vec3 o = c * (uAmb * 0.95 + uSunCol * max(uSunDir.y, 0.0) * 1.9 * sh);
  gl_FragColor = vec4(o, 1.0);
  #include <tonemapping_fragment>
  float f = smoothstep(uFogN, uFogF, L); gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog, max(f * 0.985, smoothstep(0.0, 1.0, (L - 300.0) / 3800.0) * 0.55));
  #include <colorspace_fragment>
}` })));
  land.frustumCulled = false; land.renderOrder = -50; land.visible = SCN[Math.max(0, st.scene)].land ? true : false; scene.add(land);
}
function 重設城鎮(state) {
  for (let j = 0; j < 格數; j++) for (let i = 0; i < 格數; i++) { const x = i - 格半 + 0.5, z = j - 格半 + 0.5, r = Math.hypot(x, z), h = hash(i * 3 + 1, j * 5 + 2), o = (j * 格數 + i) * 4;
    格資料[o] = r > 7.6 ? 0 : r < 1.6 ? (h < 0.3 ? 2 : 1) : h < 0.07 ? 2 : h < (r < 4 ? 0.62 : 0.45) ? 1 : 0; 格資料[o + 1] = hash(i + 7, j + 3) * 4 | 0; 格資料[o + 3] = 255; }
  if (格圖) 格圖.needsUpdate = true; if (land) land.material.uniforms.uTown.value = 地圖 || land.material.uniforms.uTown.value; st.fires = [];
}
function 毀格(x, z) { const i = Math.floor(x / 格) + 格半, j = Math.floor(z / 格) + 格半; if (i < 0 || j < 0 || i >= 格數 || j >= 格數) return; const o = (j * 格數 + i) * 4; if (格資料[o] === 1) { 格資料[o] = 2; if (格圖) 格圖.needsUpdate = true; } (st.fires || (st.fires = [])).push([x, z, st.t]); if (st.fires.length > 10) st.fires.shift(); }
const 近格 = [];
function 畫城鎮(state) {
  for (const k of ['城鎮', '城鎮遠', '廢墟街區', '廢墟街區遠']) if (B[k]) B[k].begin(); let tris = 0;
  if (SCN[st.scene].land) { const c = cam.position; 近格.length = 0;
    for (let j = 0; j < 格數; j++) for (let i = 0; i < 格數; i++) { const o = (j * 格數 + i) * 4, k = 格資料[o]; if (!k) continue; const x = (i - 格半 + 0.5) * 格, z = (j - 格半 + 0.5) * 格, d = Math.hypot(x - c.x, z - c.z, c.y * 0.8); if (d > (k === 2 ? 1500 : 900) || !visible(x, 20, z, 190)) continue; 近格.push([d, k, x, z, 格資料[o + 1]]); }
    近格.sort((a, b) => a[0] - b[0]); let n = 0;
    for (const [d, k, x, z, ro] of 近格) { const name = k === 2 ? '廢墟街區' : '城鎮', hi = B[name], lo = B[name + '遠'], I = d < 420 && n < 4 && hi && hi.n < hi.cap ? (n++, hi) : lo && lo.n < lo.cap ? lo : null; if (!I) continue;
      const 底 = k === 2 ? 0.0535 : 0.0595, sy = Math.min(k === 2 ? 格 * 0.46 : 格 * 1.1, 28 / (XP[name + (I === lo ? '遠' : '')].box.max.y - 底)); /* 最高點不超過 30：低於自動拉起高度，不會穿樓 */ T.m.compose(T.v.set(x, 1.2 - 底 * sy, z), T.q.setFromAxisAngle(T.Y, ro * Math.PI / 2), T.s.set(格, sy, 格)); I.add(T.m, 1, 1, 1, 0, 0); } }
  for (const k of ['城鎮', '城鎮遠', '廢墟街區', '廢墟街區遠']) if (B[k]) { B[k].end(); tris += B[k].tris; } return tris;
}
/* 揚塵：土色煙團往外往上 */
function 塵(x, y, z, s, n, life, v = 0) { for (let i = 0; i < n; i++) { const a = RND() * 6.28, r = RND() * s * 0.5, g = 0.5 + RND() * 0.18; S.trail.spawn(x + Math.cos(a) * r, y + RND() * s * 0.15, z + Math.sin(a) * r, Math.cos(a) * (v + s * 0.12), s * (0.06 + RND() * 0.12), Math.sin(a) * (v + s * 0.12), life * (0.7 + RND() * 0.6), s * 0.45, s * (1.1 + RND() * 0.5), g, g * 0.9, g * 0.76, 0.6, { drag: 0.7, ex: (RND() * 4 | 0) + (RND() < 0.5 ? 8 : 0), fin: 0.12 }); } }
function 巨事件(e, X, Y, Z, d) {
  const near = Math.max(0, 1 - d / 1100);
  switch (e.type) {
    case 'stomp': { const s = (e.size || 2) * 34; 塵(X, 4, Z, s, 10 + (e.size || 2) * 3, 4.5, 26); if ((e.size || 0) >= 2) 毀格(X, Z); st.shake = Math.max(st.shake, near * 0.16 * (e.size || 2)); break; }
    case 'burn': explosion(X, 8, Z, 4, d); 毀格(X, Z); break;
    case 'roar': case 'phase': st.shake = Math.max(st.shake, 0.6 * near + 0.15); st.flash = Math.max(st.flash, 0.28); st.flashC = [1, 0.5, 0.25]; break;
    case 'emp': st.flash = Math.max(st.flash, 0.55); st.flashC = [0.55, 0.75, 1]; S.ring.spawn(X, Y, Z, 0, 0, 0, 1.1, 20 / st.ringR, 900 / st.ringR, 0.5, 0.75, 1, 1, { sy: 1 }); break;
    case 'partdown': explosion(X, Y, Z, 4, d); S.ring.spawn(X, Y, Z, 0, 0, 0, 0.8, 8 / st.ringR, 120 / st.ringR, 1, 0.75, 0.4, 1, { sy: 1 }); st.flash = Math.max(st.flash, 0.3 * near); break;
    case 'fall': explosion(X, Y, Z, 5, d); st.shake = Math.max(st.shake, 0.6); break;
  }
}
/* 部位脈動光、擊毀後的火與煙、核心、主砲光束、衝擊環、巨石、地面火災（在 drawWorld 的批次裡） */
function 光球(x, y, z, r, a, cr, cg, cb) { T.m.compose(T.v.set(x, y, z), T.q.identity(), T.s.setScalar(r / st.glowR)); B.glow.add(T.m, cr, cg, cb, a, 0); }
function 畫巨人特效(state, t, dt) {
  const g = state.巨人, c = cam.position;
  g.部位.forEach((q, i) => { const P = 巨部位[i], w = 巨點(g, P.j, P.p), R0 = P.r * 巨高;
    if (q.毀) { if (dt > 0 && RND() < dt * 5) { const k = 0.1 + RND() * 0.06; S.trail.spawn(w[0], w[1], w[2], (RND() - 0.5) * 8, 16 + RND() * 10, (RND() - 0.5) * 8, 4.5, R0 * 0.9, R0 * 4, k, k, k, 0.7, { ex: (RND() * 4 | 0) + (RND() < 0.5 ? 8 : 0), fin: 0.08, drag: 0.2 }); }
      if (dt > 0 && RND() < dt * 9) S.fire.spawn(w[0] + (RND() - 0.5) * R0, w[1] + (RND() - 0.5) * R0, w[2] + (RND() - 0.5) * R0, 0, 14, 0, 0.5, R0 * 0.35, R0 * 0.8, 1, 0.68, 0.34, 0.9, { fin: 0.05 }); return; }
    if (P.k === 'core') { const k = Math.max(0.18, g.核心開 * 0.6, g.蓄力), f = 0.9 + 0.1 * Math.sin(t * (8 + 30 * g.蓄力)); 光球(w[0], w[1], w[2], R0 * (0.85 + 0.9 * g.蓄力) * f, 0.35 + 0.65 * k, 1, 0.72 + 0.25 * g.蓄力, 0.35 + 0.5 * g.蓄力); return; }
    if (q.瞄) { 光球(w[0], w[1], w[2], R0 * (1.5 + 0.5 * Math.sin(t * 40)), 1, 1, 0.9, 0.6); return; } /* 前臂砲開火前 0.7 秒 */
    if (q.活) { const f = 0.5 + 0.5 * Math.sin(t * 4 + i); 光球(w[0], w[1], w[2], R0 * (0.75 + 0.25 * f), 0.3 + 0.4 * f, 1, 0.55, 0.2); } });
  const L = g.光束; if (L) { const len = L.len, T3 = T.v2.set(L.dx, L.dy, L.dz); T.q.setFromUnitVectors(T.Z, T3); const mx = L.x + L.dx * len / 2, my = L.y + L.dy * len / 2, mz = L.z + L.dz * len / 2, f = 1 + 0.1 * Math.sin(t * 60);
    for (const [r, cr, cg, cb] of [[L.r * 2.6, 1.5, 0.5, 0.15], [L.r * 1.5, 1.7, 1.0, 0.45], [L.r * 0.8, 2, 1.8, 1.4]]) { T.m.compose(T.v.set(mx, my, mz), T.q, T.s.set(2 * r * f / 0.15, 2 * r * f / 0.15, len / 0.7)); B.shot.add(T.m, cr, cg, cb, 1); }
    光球(L.x, L.y, L.z, L.r * 4 * f, 1, 1, 0.9, 0.6); st.boom = Math.max(st.boom, 0.6); flashLight.position.set(L.x + L.dx * 60, L.y + L.dy * 60, L.z + L.dz * 60); }
  for (const h of state.危險 || []) {
    if (h.k === 'shock') { const k = 1 - h.t / h.T; T.m.compose(T.v.set(h.x, 6, h.z), T.q.identity(), T.s.set(h.r / st.ringR, 20 / st.ringR, h.r / st.ringR)); B.shock.add(T.m, 1, 0.82, 0.55, k); if (dt > 0) for (let i = 0; i < 7; i++) { const a = RND() * 6.28; 塵(h.x + Math.cos(a) * h.r, 4, h.z + Math.sin(a) * h.r, 46, 1, 1.8); } }
    else if (h.k === 'rock') { T.q.setFromEuler(T.e.set(h.t * 2.1, h.t * 1.3, 0)); T.m.compose(T.v.set(h.x, h.y, h.z), T.q, T.s.setScalar(h.r * 2 / (st.rockR || (st.rockR = Math.max(...SH.parts.殘骸.box.getSize(new THREE.Vector3()).toArray()))))); B.rock.add(T.m, 0.75, 0.7, 0.65, 0, 0); h.id = h.id || ('k' + (st.rk = (st.rk || 0) + 1)); trailPuff(h.id, h.x, h.y, h.z, 9, 2.4, 9, 26, 0.45, 0.5, dt); }
    else if (h.k === 'flak' && h.T - h.t < 0.5) 光球(h.x, h.y, h.z, 3 + 5 * (1 - (h.T - h.t) * 2), 0.8, 1, 0.5, 0.25);
  }
  if (dt > 0) for (const f of st.fires || []) { const age = st.t - f[2]; if (age > 45) continue; if (Math.hypot(f[0] - c.x, f[1] - c.z) > 1800) continue; if (RND() < dt * 1.6) { const k = 0.14 + RND() * 0.08; S.trail.spawn(f[0] + (RND() - 0.5) * 90, 14, f[1] + (RND() - 0.5) * 90, 5, 20, 3, 7, 22, 90, k, k, k, 0.55, { ex: (RND() * 4 | 0) + (RND() < 0.5 ? 8 : 0), fin: 0.15 }); } if (RND() < dt * 3) S.fire.spawn(f[0] + (RND() - 0.5) * 120, 8, f[1] + (RND() - 0.5) * 120, 0, 10, 0, 0.8, 5, 14, 1, 0.62, 0.3, 0.9, { fin: 0.1 }); }
}
/* 環繞巨人的雲帶：腰到胸下方一圈慢慢轉，頭和胸口核心露在雲上面；另有幾片掛在肩後 */
function 巨雲(c) {
  const g = st.巨; let d = 0; if (g.倒下 > 2) return 0; const D0 = Math.hypot(g.x - c.x, 530 - c.y, g.z - c.z) || 1;
  const 讓 = (x, y, z) => { const dx = x - c.x, dy = y - c.y, dz = z - c.z, L = Math.hypot(dx, dy, dz) || 1; if (L > D0) return 1; const k = (dx * (g.x - c.x) + dy * (530 - c.y) + dz * (g.z - c.z)) / (L * D0); return 1 - 0.8 * THREE.MathUtils.smoothstep(k, 0.955, 0.99); }; /* 擋在鏡頭和巨人胸口之間的雲變淡，部位一定看得到 */
  for (let i = 0; i < 17; i++) { const a = i / 17 * 6.2832 + st.t * 0.018 + hash(i, 1) * 0.3, r = 250 + hash(i, 2) * 190, w = 190 + hash(i, 3) * 130, y = 335 + hash(i, 4) * 70, x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r;
    if (visible(x, y, z, w)) addPuff(x, y, z, w, w * 0.45, 1.16, 0.9 * 讓(x, y, z), (hash(i, 5) * 4 | 0) + (hash(i, 6) < 0.5 ? 8 : 0)); d = Math.max(d, inside(x, y, z, w * 0.7)); }
  for (let i = 0; i < 6; i++) { const a = -g.yaw - Math.PI / 2 + Math.PI + (i - 2.5) * 0.42, r = 330 + hash(i, 12) * 120, w = 200 + hash(i, 13) * 110, y = 545 + hash(i, 14) * 60, x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r; if (visible(x, y, z, w)) addPuff(x, y, z, w, w * 0.4, 1.16, 0.75 * 讓(x, y, z), (hash(i, 15) * 4 | 0)); d = Math.max(d, inside(x, y, z, w * 0.6)); }
  return d;
}

/* ───────── 進入／離開 ───────── */
export function enter(state) {
  if (!ok) return false;
  if (!built) build(); addExtraBatches();
  if (!active) { st.expSave = R.toneMappingExposure; st.prSave = R.getPixelRatio(); st.pr = st.prSave; st.autoClear = R.autoClear; } /* 修正1 L06：重來會再次 enter（中間沒有 exit），只在第一次進入時保存主畫面參數 */
  active = true; st.scene = -1; st.t = 0; clearFx(); st.maxCalls = 0; st.maxTris = 0; st.maxOver = 0;
  applyScene(state ? state.scene : 0); 重設城鎮(state);
  loadCockpit();
  /* 先編譯著色器（第一次爆炸不卡頓） */
  for (const k in B) B[k].mesh.count = 1; try { R.compile(scene, cam); R.compile(ckScene, ckCam); } catch (e) { /* 部分瀏覽器不支援預編譯 */ } for (const k in B) B[k].mesh.count = 0;
  return true;
}
export function exit() {
  if (!active) return; active = false;
  clearFx(); for (const k in B) { B[k].begin(); B[k].end(); } if (巨) 巨.mesh.visible = false;
  R.autoClear = st.autoClear ?? true; R.toneMappingExposure = SH.mainExposure ? SH.mainExposure() : st.expSave; /* 以主畫面目前關卡的曝光為準 */ if (SH.mainPixelRatio && +SH.mainPixelRatio() > 0) st.prSave = +SH.mainPixelRatio(); if (Math.abs(R.getPixelRatio() - st.prSave) > 1e-3) { R.setPixelRatio(st.prSave); const sz = R.getSize(T.v2d || (T.v2d = new THREE.Vector2())); R.setSize(sz.x, sz.y, false); }
  /* 釋放：這個模式建立的著色器程式（材質 dispose）與座艙模型；共用的模型頂點資料不動 */
  for (const x of own) if (x.isMaterial || x.isTexture) x.dispose();
  dropCockpit(); if (巨) { scene.remove(巨.mesh); 巨.mesh.skeleton.dispose(); const i = own.indexOf(巨.mesh.material); if (i >= 0) own.splice(i, 1); 巨 = null; }
}
function clearFx() { for (const k in S) { S[k].d.fill(0); S[k].head = 0; S[k].inst.begin(); S[k].inst.end(); } st.shake = st.red = st.crack = st.flash = st.veil = st.boom = 0; st.trail.clear(); st.lastFoe.clear(); if (flashLight) flashLight.intensity = 0; }

/* ───────── 座艙模型：有 座艙.glb 用它；沒有就用目前座機，鏡頭放座艙罩上方 ───────── */
function loadCockpit() {
  if (st.ckGlb || st.ckLoading || !SH.loadExtra) return; st.ckLoading = true;
  SH.loadExtra(COCKPIT.file).then(list => {
    st.ckLoading = false; if (!list || !active) { if (list) for (const o of list) { o.geo.dispose(); o.map && o.map.dispose(); } return; }
    const g = new THREE.Group(); let tris = 0; const box = new THREE.Box3();
    for (const o of list) { o.geo.applyMatrix4(new THREE.Matrix4().makeRotationY(COCKPIT.rotY)); o.geo.computeBoundingBox(); box.union(o.geo.boundingBox); tris += (o.geo.index ? o.geo.index.count : o.geo.attributes.position.count) / 3; }
    const sz = box.getSize(new THREE.Vector3()), s = COCKPIT.width / Math.max(1e-4, sz.x), e = COCKPIT.eye;
    const eye = new THREE.Vector3(box.min.x + sz.x * e[0], box.min.y + sz.y * e[1], box.min.z + sz.z * e[2]);
    for (const o of list) { o.geo.translate(-eye.x, -eye.y, -eye.z); o.geo.scale(s, s, s); if (o.map) { o.map.anisotropy = 4; }
      const m = SH.litMaterial(o.map, { metal: 0.35, rough: 0.6, env: 0.5, rim: 0.2 }, UK); const mesh = new THREE.Mesh(o.geo, m); mesh.frustumCulled = false; g.add(mesh); }
    { const pos = [], uv = [], N = new THREE.Vector3(), A = new THREE.Vector3(), Bv = new THREE.Vector3(), C = new THREE.Vector3();
      SCREENS.forEach((q, i) => { const P = q.map(v => new THREE.Vector3(...v).sub(eye).multiplyScalar(s)); A.subVectors(P[1], P[0]); Bv.subVectors(P[2], P[0]); N.crossVectors(Bv, A).normalize(); if (N.dot(P[0]) > 0) N.negate();
        for (const v of P) v.addScaledVector(N, 0.004); const P3 = C.copy(P[1]).add(P[2]).sub(P[0]).clone(), u0 = i / 3, u1 = (i + 1) / 3;
        pos.push(...P[0].toArray(), ...P[2].toArray(), ...P[1].toArray(), ...P[1].toArray(), ...P[2].toArray(), ...P3.toArray()); uv.push(u0, 1, u0, 0, u1, 1, u1, 1, u0, 0, u1, 0); });
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const sm = new THREE.Mesh(sg, st.mfdMat); sm.frustumCulled = false; sm.renderOrder = 2; g.add(sm); }
    const eP = COCKPIT.eyeP || e; g.userData = { list, tris, eye: eye.toArray(), s, dP: new THREE.Vector3((e[0] - eP[0]) * sz.x * s, (e[1] - eP[1]) * sz.y * s, (e[2] - eP[2]) * sz.z * s) }; st.ckGlb = g; ckScene.add(g);
    if (tris > COCKPIT.maxTris) console.warn('[座艙畫面] 座艙模型 ' + tris + ' 面，超過 ' + COCKPIT.maxTris);
  });
}
function dropCockpit() {
  if (st.ckGlb) { ckScene.remove(st.ckGlb); for (const m of st.ckGlb.children) { m.geometry.dispose(); m.material.dispose(); } for (const o of st.ckGlb.userData.list) o.map && o.map.dispose(); st.ckGlb = null; }
  if (st.ckJet) { ckScene.remove(st.ckJet); st.ckJet.material.dispose(); st.ckJet = null; st.jetKey = null; }
}
/* 座機模型上的眼睛位置：機身中線附近、機頭到機身中段之間最高點（座艙罩頂）稍上方 */
function jetEye(key) {
  if (st.eyeCache[key]) return st.eyeCache[key];
  const part = SH.parts[key], p = part.geo.attributes.position, b = part.box, L = b.max.z - b.min.z, W = b.max.x - b.min.x;
  let best = -1e9, bz = b.max.z - L * 0.3;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (Math.abs(x) > W * 0.06 || z < b.min.z + L * 0.5 || z > b.max.z - L * 0.12) continue; if (y > best) { best = y; bz = z; } }
  if (best < -1e8) best = b.max.y * 0.6;
  const eye = new THREE.Vector3(0, best + L * 0.028, bz - L * 0.02); st.eyeCache[key] = eye; return eye;
}
function useJet(jet) {
  const key = SH.JET_FILE[jet] || 'F16'; if (st.jetKey === key && st.ckJet) return;
  if (st.ckJet) { ckScene.remove(st.ckJet); st.ckJet.material.dispose(); }
  const part = SH.parts[key]; const m = SH.litMaterial(part.map, { metal: 0.5, rough: 0.48, env: 0.6, rim: 0.4 }, UK);
  st.jetGeo = st.jetGeo || {}; st.ckJet = new THREE.Mesh(st.jetGeo[key] || (st.jetGeo[key] = wrapGeo(part)), m); /* 包裝幾何依機型快取重用（共用頂點不可 dispose，重建會累加） */ st.ckJet.matrixAutoUpdate = false; st.ckJet.frustumCulled = false; ckScene.add(st.ckJet); st.jetKey = key;
}

/* ───────── 事件特效（單位已放大到座艙世界比例） ───────── */
const RND = Math.random;
function explosion(X, Y, Z, size, near) {
  const n = Math.max(1, Math.min(3, Math.round(size) || 1)), s = size >= 5 ? 46 : size >= 4 ? 20 : size < 1 ? 2.2 * Math.max(0.5, size) + 0.6 : [3.2, 6, 11][n - 1]; /* 介面：飛彈 0.6～1、無人機 1、戰機 2、大型 3、母艦 4 */
  for (let i = 0; i < [5, 8, 12][n - 1]; i++) { const a = RND() * 6.28, b = (RND() - 0.5) * 2, r = RND() * 0.45 * s;
    S.fire.spawn(X + Math.cos(a) * r, Y + b * r * 0.5, Z + Math.sin(a) * r, Math.cos(a) * 1.6 * s, b * 1.2 * s, Math.sin(a) * 1.6 * s, 0.6 + RND() * 0.5, 0.3 * s, (1.0 + RND() * 0.6) * s, 1, 0.72, 0.38, 1, { drag: 2.6, delay: i * 0.03, ex: 0.88, fin: 0.04 }); }
  for (let i = 0; i < [4, 7, 10][n - 1]; i++) { const a = RND() * 6.28, r = RND() * 0.6 * s, g = 0.12 + RND() * 0.08;
    S.smoke.spawn(X + Math.cos(a) * r, Y + (RND() - 0.5) * r, Z + Math.sin(a) * r, Math.cos(a) * 0.9 * s * 0.3, 0.5 + RND() * 0.5, Math.sin(a) * 0.9 * s * 0.3, 2.6 + RND() * 1.4, 0.45 * s, (1.8 + RND()) * s, g, g, g * 1.05, 0.8, { drag: 1.1, delay: 0.12 + i * 0.04, wy: (RND() - 0.5) * 0.5 }); }
  /* 黑煙拖尾（方片，便宜）：爆炸後留在空中的煙團 */
  for (let i = 0; i < [4, 8, 12][n - 1]; i++) { const a = RND() * 6.28, r = RND() * s * 0.8, g = 0.16 + RND() * 0.1;
    S.trail.spawn(X + Math.cos(a) * r, Y + (RND() - 0.5) * r, Z + Math.sin(a) * r, 0, 0.6, 0, 5 + RND() * 3, 0.8 * s, (2.6 + RND()) * s, g, g, g, 0.65, { delay: 0.25 + i * 0.05, ex: (RND() * 4 | 0) + (RND() < 0.5 ? 8 : 0), fin: 0.3 }); }
  for (let i = 0; i < [5, 8, 12][n - 1]; i++) { const a = RND() * 6.28, b = (RND() - 0.3) * 1.6, sp = (10 + RND() * 18) * Math.sqrt(s / 3);
    S.debris.spawn(X, Y, Z, Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp, Math.sin(a) * Math.cos(b) * sp, 2 + RND() * 1.5, (0.35 + RND() * 0.4) * s * 0.3, 0.05, 0.9, 0.85, 0.8, 1, { grav: -14, wx: (RND() - 0.5) * 12, wy: (RND() - 0.5) * 12, wz: (RND() - 0.5) * 12, ex: 0.4 }); }
  for (let i = 0; i < [16, 26, 40][n - 1]; i++) { const a = RND() * 6.28, b = (RND() - 0.3) * 1.5, sp = 12 + RND() * 30;
    S.spark.spawn(X, Y, Z, Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp, Math.sin(a) * Math.cos(b) * sp, 0.8 + RND() * 1.0, 0.22, 0.08, 1, 0.75, 0.3, 1, { grav: -9, drag: 1.4, str: 0.12, fin: 0.02 }); }
  S.ring.spawn(X, Y, Z, 0, 0, 0, 0.45, 0.4 * s, 3.4 * s, 1, 0.8, 0.5, 0.9, { sy: 1 });
  if (Y < 12 && SCN[st.scene].land) 塵(X, 2, Z, s * 1.6, 5, 2.5);
  else if (Y < 12) { for (let i = 0; i < 2 + n * 2; i++) S.splash.spawn(X + (RND() - 0.5) * s, 0, Z + (RND() - 0.5) * s, 0, 0, 0, 1.6 + RND() * 0.8, 0.5 * s, (1.6 + RND() * 0.8) * s, 0.92, 0.95, 1, 0.9, { rx: 0, rz: 0, sy: 1.6, fin: 0.05 }); }
  st.boom = Math.max(st.boom, 0.3 * n); flashLight.position.set(X, Y + 2, Z);
  /* 近距離：火星、殘骸掠過座艙旁、畫面閃光與震動 */
  if (near < 140) { const k = 1 - near / 140, c = cam.position;
    st.shake = Math.max(st.shake, 0.25 * k * n); st.flash = Math.max(st.flash, 0.35 * k); st.flashC = [1, 0.62, 0.3];
    for (let i = 0; i < Math.round(14 * k * n); i++) { /* 朝鏡頭附近飛：目標點是鏡頭周圍 2～8 單位的偏移 */
      T.v.set((RND() - 0.5) * 10, (RND() - 0.5) * 7, (RND() - 0.5) * 10).add(c).sub(T.v2.set(X, Y, Z)); const L = T.v.length() || 1, sp = 60 + RND() * 60; T.v.multiplyScalar(sp / L);
      S.spark.spawn(X, Y, Z, T.v.x, T.v.y, T.v.z, L / sp * 1.6, 0.16, 0.06, 1, 0.8, 0.35, 1, { drag: 0.2, str: 0.05, fin: 0.01 }); }
    for (let i = 0; i < Math.round(3 * k * n); i++) { T.v.set((RND() - 0.5) * 14, (RND() - 0.5) * 8, (RND() - 0.5) * 14).add(c).sub(T.v2.set(X, Y, Z)); const L = T.v.length() || 1, sp = 45 + RND() * 30; T.v.multiplyScalar(sp / L);
      S.debris.spawn(X, Y, Z, T.v.x, T.v.y, T.v.z, L / sp * 1.5, 0.25 + RND() * 0.25, 0.1, 0.8, 0.75, 0.7, 1, { wx: (RND() - 0.5) * 16, wy: (RND() - 0.5) * 16, wz: (RND() - 0.5) * 16, ex: 0.5 }); }
  }
}
function spark(X, Y, Z, k = 1) {
  S.fire.spawn(X, Y, Z, 0, 0, 0, 0.18, 0.4 * k, 1.2 * k, 1, 0.95, 0.8, 1, { fin: 0.01 });
  for (let i = 0; i < 5; i++) { const a = RND() * 6.28, b = (RND() - 0.5) * 2; S.spark.spawn(X, Y, Z, Math.cos(a) * 16, b * 10, Math.sin(a) * 16, 0.35, 0.16, 0.05, 1, 0.8, 0.4, 1, { drag: 3, str: 0.15, fin: 0.01 }); }
  S.trail.spawn(X, Y, Z, 0, 0.4, 0, 1.6, 0.6 * k, 2.2 * k, 0.3, 0.3, 0.3, 0.45, { ex: RND() * 4 | 0, fin: 0.1 });
}
function handleEvents(state) {
  const ev = state.events; if (!ev || !ev.length) return; const c = cam.position;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i]; if (!e) continue; const X = +e.x || 0, Y = +e.y || 0, Z = +e.z || 0, d = Math.hypot(X - c.x, Y - c.y, Z - c.z);
    switch (e.type) {
      case 'explode': explosion(X, Y, Z, e.size || 2, d); break;
      case 'stomp': case 'burn': case 'roar': case 'emp': case 'phase': case 'partdown': case 'fall': 巨事件(e, X, Y, Z, d); break;
      case 'hit': spark(X, Y, Z, Math.max(0.6, Math.min(2, (e.size || 1)))); break;
      case 'hurt': st.red = 1; st.crack = Math.max(st.crack, 0.9); st.shake = Math.max(st.shake, 0.5 * (e.size || 1)); st.crackP = [(RND() - 0.5) * 1.1, (RND() - 0.2) * 0.9]; break;
      case 'splash': { const s = 2.5 * (e.size || 1); for (let k = 0; k < 4; k++) S.splash.spawn(X + (RND() - 0.5) * s, 0, Z + (RND() - 0.5) * s, 0, 0, 0, 1.4 + RND() * 0.6, 0.4 * s, (1.4 + RND() * 0.6) * s, 0.92, 0.95, 1, 0.9, { rx: 0, rz: 0, sy: 1.6, fin: 0.05 });
        S.ring.spawn(X, 0.2, Z, 0, 0, 0, 0.8, 0.3 * s, 3 * s, 0.9, 0.95, 1, 0.8, { rx: 0, ry: 0, rz: 0, sy: 0.04 }); break; }
      case 'fire': if (d >= 6) S.fire.spawn(X, Y, Z, 0, 0, 0, 0.15, 0.4, 1.4, 1, 0.85, 0.55, 1, { fin: 0.01 }); /* 自己發射時火光就在鏡頭上：只留煙（煙會在近處淡出） */ for (let k = 0; k < 4; k++) S.trail.spawn(X + (RND() - 0.5) * 2, Y + (RND() - 0.5) * 2, Z + (RND() - 0.5) * 2, 0, 0, 0, 1.6, 0.8, 3.2, 0.92, 0.92, 0.92, 0.55, { ex: RND() * 4 | 0, fin: 0.05 }); break; /* 飛彈發射煙 */
      case 'flare': if (d >= 6) S.fire.spawn(X, Y, Z, 0, 0, 0, 0.2, 0.5, 1.6, 1, 0.9, 0.7, 1, { fin: 0.01 }); break;
    }
  }
  ev.length = 0; /* 畫面取走 */
}

/* ───────── 每格繪製 ───────── */
const FOE_NOZ = { Su35: 'Su35', Su57: 'Su57', 首領: '首領' };
function poseMatrix(out, x, y, z, q, s) { T.q2.set(q[0], q[1], q[2], q[3]).multiply(T.qFlip); return out.compose(T.v.set(x, y, z), T.q2, T.s.set(s, s, s)); } /* 正規化模型機頭 +Z → 世界機頭 -Z */
function flames(file, M, thrust, t, big) {
  const noz = SH.NOZZLE[file]; if (!noz) return; const box = SH.parts[file].box;
  for (let i = 0; i < noz.length; i++) { const n = noz[i], z = box.min.z + n[2], w = n[3], fl = 0.85 + 0.15 * Math.sin(t * 43 + i * 2.1) + 0.08 * Math.sin(t * 71 + i), len = (1.1 + thrust * 1.9) * fl;
    T.m2.compose(T.v.set(n[0], n[1], z), T.q.identity(), T.s.set(w * 1.5, w * 1.5, len)); T.m.multiplyMatrices(M, T.m2); B.flame.add(T.m, 0.45, 0.6, 1, 0.9);
    T.m2.compose(T.v.set(n[0], n[1], z), T.q.identity(), T.s.set(w * 0.9, w * 0.9, len * 0.45)); T.m.multiplyMatrices(M, T.m2); B.flame.add(T.m, 0.75, 0.85, 1, 1);
    T.m2.compose(T.v.set(n[0], n[1], z + 0.02), T.q.identity(), T.s.set(w * 1.1 * big, w * 1.1 * big, w * 0.5)); T.m.multiplyMatrices(M, T.m2); B.glow.add(T.m, 1, 0.75, 0.45, 0.55, 0); }
}
function trailPuff(key, x, y, z, step, life, s0, s1, g, a, dt) { /* 依移動距離補煙團：快速飛彈也連成一條 */
  let p = st.trail.get(key); if (!p) { p = { x, y, z, f: st.frame }; st.trail.set(key, p); return; }
  p.f = st.frame; const dx = x - p.x, dy = y - p.y, dz = z - p.z, L = Math.hypot(dx, dy, dz); if (L > 400) { p.x = x; p.y = y; p.z = z; return; }
  if (dt <= 0) return; const n = Math.min(12, Math.floor(L / step));
  for (let i = 1; i <= n; i++) { const k = i * step / L; S.trail.spawn(p.x + dx * k, p.y + dy * k, p.z + dz * k, (RND() - 0.5) * 0.6, 0.3, (RND() - 0.5) * 0.6, life * (0.8 + RND() * 0.4), s0, s1, g, g, g * 1.02, a, { ex: (RND() * 4 | 0) + (RND() < 0.5 ? 8 : 0), fin: 0.06 }); }
  if (n) { const k = n * step / L; p.x += dx * k; p.y += dy * k; p.z += dz * k; }
}
function drawWorld(state, t, dt) {
  const foes = state.foes || [], c = cam.position;
  for (const k in FOE_BATCH) B[k].begin(); B.prop.begin(); B.mslOwn.begin(); B.mslFoe.begin(); B.flame.begin(); B.glow.begin(); B.shot.begin(); B.shock.begin(); B.rock.begin();
  /* 敵機、艦艇 */
  for (let i = 0; i < foes.length; i++) {
    const f = foes[i]; if (f.type === 'part' || f.type === 'titan') continue; let def = FOE[f.type] || FOE.su35; if (EXTRA[def[0]] && !B[def[0]]) def = FOE.boss; /* 機甲模型沒載到：改用母艦模型，不會看不見 */ const file = def[0], sc = def[1], inst = B[file]; if (!inst || !f.q) continue;
    const hit = Math.max(0, Math.min(1, +f.hit || 0)), y = file === '步行機甲' ? f.y - 38.5 + Math.abs(Math.sin((f.age || 0) * 1.6)) * 0.5 : file === '驅逐艦' ? (+f.y || 0) - (0.14 + Math.min(1, (+f.dead || 0) / 4) * 0.8) * SH.parts[file].box.max.y * sc : f.y; /* 船：吃水約一成半；擊沉時 4 秒沉下去 */
    poseMatrix(T.acM, f.x, y, f.z, f.q, sc); if (!inst.add(T.acM, 1, 1, 1, hit, 0)) continue;
    if (file === '飛行機甲') { const th = f.burner ? 1 : 0.45, fk = 0.85 + 0.15 * Math.sin(t * 47 + i); for (const sx of [-0.19, 0.19]) { T.m2.compose(T.v.set(sx, 0.3, -0.3), T.q.setFromAxisAngle(T.X, -0.45), T.s.set(0.1, 0.1, (0.28 + th * 0.55) * fk)); T.m.multiplyMatrices(T.acM, T.m2); B.flame.add(T.m, 1, 0.62, 0.3, 1); } T.v3.set(0, 0.25, -0.5).applyMatrix4(T.acM); trailPuff('j' + f.id, T.v3.x, T.v3.y, T.v3.z, 7, 1.6, 2, 7, 0.9, 0.22 + th * 0.15, dt); } /* 背部推進器 */
    if (FOE_NOZ[file]) flames(file, T.acM, f.burner ? 1 : 0.35, t + i, f.burner ? 1.3 : 1);
    if (file === 'Tu95') for (let p = 0; p < SH.PROPS.length; p++) { const P = SH.PROPS[p]; T.q.setFromAxisAngle(T.Z, t * 38 + p * 0.7);
      T.m2.compose(T.v.set(P[0], P[1], P[2]), T.q, T.s.set(1, 1, 1)); T.m.multiplyMatrices(T.acM, T.m2); B.prop.add(T.m, 1, 1, 1, 0.85); }
    const dead = +f.dead || 0;
    if (dead > 0 && dt > 0) { /* 擊破後：驅逐艦冒火下沉（4 秒）、母艦連環爆炸（3 秒） */
      const L = (SH.parts[file].box.max.z - SH.parts[file].box.min.z) * sc;
      if (RND() < dt * (file === '首領' || EXTRA[file] ? 7 : 3)) { T.v3.set((RND() - 0.5) * L * 0.8, (RND() - 0.2) * L * 0.15, (RND() - 0.5) * L * 0.5).applyQuaternion(T.q2.set(f.q[0], f.q[1], f.q[2], f.q[3])).add(T.v2.set(f.x, y, f.z));
        explosion(T.v3.x, T.v3.y, T.v3.z, file === '首領' || EXTRA[file] ? 3 : 2, T.v3.distanceTo(c)); }
      trailPuff('d' + f.id, f.x, y + L * 0.1, f.z, 4, 6, L * 0.1, L * 0.3, 0.1, 0.7, dt); trailPuff('d2' + f.id, f.x + 1, y + L * 0.08 + st.t * 6 % 1, f.z, 4, 6, L * 0.08, L * 0.28, 0.12, 0.7, dt); }
    const hp = f.maxHp ? f.hp / f.maxHp : 1; /* 受損冒煙：血量一半以下拖黑煙，三成以下加火 */
    if (hp < 0.5 && file !== '驅逐艦') { const sc = EXTRA[file] ? 3.5 : def[1]; trailPuff('f' + f.id, f.x, f.y, f.z, 3 * sc, 2.6, 0.8 * sc, 3.2 * sc, hp < 0.3 ? 0.12 : 0.3, 0.55, dt);
      if (hp < 0.3 && dt > 0 && RND() < 0.5) S.fire.spawn(f.x, f.y, f.z, 0, 0, 0, 0.25, 0.5 * sc, 1.1 * sc, 1, 0.7, 0.35, 0.9, { fin: 0.02 }); }
    if (file === '驅逐艦') { T.v3.set(0, 0, -4.2).applyMatrix4(T.acM); trailPuff('w' + f.id, T.v3.x, 0.5, T.v3.z, 5, 6, 2.5, 7, 0.95, 0.55, dt); } /* 艦尾白浪 */
  }
  /* 飛彈：模型＋尾焰＋白色尾煙 */
  const ms = state.missiles || [];
  for (let i = 0; i < ms.length; i++) { const m = ms[i]; if (!m.q) continue; const I = m.own ? B.mslOwn : B.mslFoe, s = m.own ? 1.3 : 1.6, dm = Math.hypot(m.x - c.x, m.y - c.y, m.z - c.z); if (dm < 4) continue; /* 剛發射還貼著鏡頭：先不畫（避免被近平面切開） */
    poseMatrix(T.acM, m.x, m.y, m.z, m.q, s); if (!I.add(T.acM, 1, 1, 1, 0, 0.15)) continue;
    const z0 = SH.parts[m.own ? '飛彈' : '敵飛彈'].box.min.z;
    T.m2.compose(T.v.set(0, 0, z0), T.q.identity(), T.s.set(0.35, 0.35, 1.4 * (0.85 + RND() * 0.3))); T.m.multiplyMatrices(T.acM, T.m2); B.flame.add(T.m, 1, 0.75, 0.45, 1);
    T.m2.compose(T.v.set(0, 0, z0), T.q.identity(), T.s.set(0.5, 0.5, 0.4)); T.m.multiplyMatrices(T.acM, T.m2); B.glow.add(T.m, 1, 0.8, 0.5, 0.9, 0);
    T.v3.set(0, 0, z0 - 0.4).applyMatrix4(T.acM); trailPuff('m' + m.id, T.v3.x, T.v3.y, T.v3.z, 3.2, 3.2, 0.9, 4.5, 0.92, 0.6, dt); }
  /* 熱焰彈：亮點＋白煙 */
  const fl = state.flares || [];
  for (let i = 0; i < fl.length; i++) { const f = fl[i]; const df = Math.hypot(f.x - c.x, f.y - c.y, f.z - c.z); if (df < 3) continue; const k = (1.4 + 0.4 * Math.sin(t * 40 + i * 3)) * THREE.MathUtils.smoothstep(df, 3, 18); /* 剛灑出、貼近鏡頭的熱焰彈縮小 */
    T.m.compose(T.v.set(f.x, f.y, f.z), T.q.identity(), T.s.set(k, k, k)); B.glow.add(T.m, 1, 0.9, 0.7, 1, 0);
    trailPuff('r' + f.id, f.x, f.y, f.z, 2.4, 2.4, 0.8, 3.6, 0.95, 0.5, dt); }
  if (state.巨人) 畫巨人特效(state, t, dt);
  /* 子彈：曳光彈沿速度拉長（我方黃白、敵方紅橘） */
  const sh = state.shots || [];
  for (let i = 0; i < sh.length; i++) { const b = sh[i]; T.v2.set(b.vx || 0, b.vy || 0, b.vz || 0); const sp = T.v2.length(); if (sp < 1e-3) continue;
    T.q.setFromUnitVectors(T.Z, T.v2.multiplyScalar(1 / sp)); const d = Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z), w = Math.max(0.35, d * 0.0022); /* 遠處加粗，保持約 1 像素以上 */
    const lw = Math.min(14, 0.018 * sp + 2, (d - 3) * 0.8); if (lw < 0.4) continue; const len = lw / 0.7; /* 近處縮短：尾端不伸到鏡頭前（修正2 白方塊） */ T.m.compose(T.v.set(b.x, b.y, b.z), T.q, T.s.set(w / 0.15, w / 0.15, len));
    if (b.own) B.shot.add(T.m, 1.6, 1.35, 0.8, 1); else B.shot.add(T.m, 1.6, 0.45, 0.2, 1); }
  /* 清掉已消失物件的尾煙紀錄 */
  if (st.frame % 30 === 0) for (const [k, p] of st.trail) if (st.frame - p.f > 20) st.trail.delete(k);
  let tris = 0; for (const k in FOE_BATCH) { B[k].end(); tris += B[k].tris; } for (const k of ['prop', 'mslOwn', 'mslFoe', 'flame', 'glow', 'shot', 'shock', 'rock']) { B[k].end(); tris += B[k].tris; }
  return tris;
}

/* 雲：以世界格點（650）為單位，每格依雜湊決定有沒有積雲團、下層雲片；遠方地平線一圈積雨雲塔。由遠到近排序 */
const PF = new Float32Array(PUFF_CAP * 8), PD = new Float32Array(PUFF_CAP), PO = []; let pn = 0;
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
function addPuff(x, y, z, w, h, br, a, code) { if (pn >= PUFF_CAP || a < 0.02) return; const k = pn * 8; PF[k] = x; PF[k + 1] = y; PF[k + 2] = z; PF[k + 3] = w; PF[k + 4] = h; PF[k + 5] = br; PF[k + 6] = a; PF[k + 7] = code;
  const c = cam.position; PD[pn] = (x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2; pn++; }
const pcmp = (a, b) => PD[b] - PD[a];
function visible(x, y, z, r) { T.pj.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); const zc = -T.pj.z; if (zc < -r) return false; if (zc < r) return true;
  const P = cam.projectionMatrix.elements; return Math.abs(T.pj.x * P[0]) < zc + r * P[0] * 1.2 && Math.abs(T.pj.y * P[5]) < zc + r * P[5] * 1.2; }
function drawClouds(dt) {
  pn = 0; const c = cam.position, sc = SCN[st.scene], cx0 = Math.floor(c.x / CLOUD_CELL), cz0 = Math.floor(c.z / CLOUD_CELL), N = Math.ceil(CLOUD_R / CLOUD_CELL);
  let dens = 0; /* 鏡頭所在位置的雲濃度（穿雲白霧） */
  for (let iz = cz0 - N; iz <= cz0 + N; iz++) for (let ix = cx0 - N; ix <= cx0 + N; ix++) {
    if (st.scene === 5 && Math.abs(ix + 0.5) < 1 && Math.abs(iz + 0.5) < 1) continue; /* 巨人身邊的雲另外排 */ const gx = (ix + 0.5) * CLOUD_CELL, gz = (iz + 0.5) * CLOUD_CELL, dd = Math.hypot(gx - c.x, gz - c.z); if (dd > CLOUD_R + CLOUD_CELL) continue;
    const h1 = hash(ix, iz), h2 = hash(ix + 17, iz - 5), h3 = hash(ix - 9, iz + 23);
    /* 積雲團：3～5 片，底平、頂圓；少數做成高聳積雲 */
    if (h1 < 0.5 * st.dens + 0.08) {
      const x0 = gx + (h2 - 0.5) * CLOUD_CELL * 0.6, z0 = gz + (h3 - 0.5) * CLOUD_CELL * 0.6, y0 = sc.cuY[0] + hash(ix, iz + 3) * (sc.cuY[1] - sc.cuY[0]);
      const big = hash(ix + 3, iz) < 0.18, W = (big ? 200 : 110) + hash(ix + 5, iz + 1) * 90, n = big ? 5 : 3 + (h2 * 2 | 0);
      if (!visible(x0, y0 + W * 0.3, z0, W * 1.2)) dens = Math.max(dens, inside(x0, y0, z0, W));
      else for (let k = 0; k < n; k++) { const a = hash(ix + k, iz - k) * 6.28, r = W * 0.35 * hash(ix - k, iz + k), hy = big ? k * W * 0.22 : hash(k, ix) * W * 0.15, w = W * (0.75 + hash(k + 2, iz) * 0.5) * (big ? 1 - k * 0.1 : 1);
        const x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r, y = y0 + hy + w * 0.2, far = Math.hypot(x - c.x, z - c.z) / CLOUD_R;
        addPuff(x, y, z, w, w * 0.78, 0.86 + hash(k, iz) * 0.18, 0.92 * (1 - THREE.MathUtils.smoothstep(far, 0.82, 1)), (big && k > 2 ? 4 + (k & 1) : hash(ix + k, iz) * 4 | 0) + (hash(k, iz + ix) < 0.5 ? 8 : 0));
        dens = Math.max(dens, inside(x, y, z, w)); }
    }
    /* 下層雲片（平、寬）：看得到雲縫下的海面 */
    const hd = hash(ix * 3 + 1, iz * 3 + 2); if (hd < sc.deck * (0.6 + 0.4 * st.dens)) {
      const x = gx + (hash(ix, iz + 41) - 0.5) * CLOUD_CELL * 0.5, z = gz + (hash(ix + 41, iz) - 0.5) * CLOUD_CELL * 0.5, y = sc.deckY + (hd - 0.5) * 30, w = 300 + hash(ix + 8, iz + 8) * 220;
      const far = Math.hypot(x - c.x, z - c.z) / CLOUD_R;
      if (visible(x, y, z, w)) addPuff(x, y, z, w, w * 0.42, 0.92, 0.85 * (1 - THREE.MathUtils.smoothstep(far, 0.82, 1)), 1 + (hd < 0.2 ? 2 : 0) + (hash(ix, iz + 7) < 0.5 ? 8 : 0));
      dens = Math.max(dens, inside(x, y, z, w * 0.6));
    }
  }
  /* 地平線積雨雲塔：固定方位角，距離 5600，霧較淡；雷雨夜較多 */
  const nt = st.scene === 2 ? 12 : 8;
  for (let i = 0; i < nt; i++) { const a = i / nt * 6.2832 + hash(i, 3) * 0.5, D = 5600, x = c.x + Math.cos(a) * D, z = c.z + Math.sin(a) * D, h = (700 + hash(i, 9) * 900) * SCN[st.scene].tower, asp = 0.7 + hash(i, 4) * 0.7;
    if (!visible(x, h * 0.4, z, h)) continue;
    addPuff(x, h * 0.42, z, h * asp, h, 0.95, 0.9, 4 + (hash(i, 2) < 0.5 ? 1 : 0) + (hash(i, 5) < 0.5 ? 8 : 0) + 16);
    addPuff(x + Math.sin(a) * h * asp * 0.5, h * 0.22, z - Math.cos(a) * h * asp * 0.5, h * asp * 0.8, h * 0.5, 0.9, 0.85, (hash(i, 6) * 4 | 0) + 16); }
  if (st.scene === 5 && st.巨) dens = Math.max(dens, 巨雲(c));
  PO.length = pn; for (let i = 0; i < pn; i++) PO[i] = i; PO.sort(pcmp);
  const I = B.puff; I.begin();
  for (let j = 0; j < pn; j++) { const k = PO[j] * 8; T.m.makeScale(PF[k + 3], PF[k + 4], 1); T.m.setPosition(PF[k], PF[k + 1], PF[k + 2]); I.add(T.m, PF[k + 5], PF[k + 5], PF[k + 5], PF[k + 6], PF[k + 7]); }
  I.end(); st.puffs = pn;
  /* 穿雲：白霧漸入漸出；重疊層數估算（每 5 格），超過 2.6 層就減少雲量 */
  const want = Math.min(0.92, dens * 1.15); st.veil += (want - st.veil) * Math.min(1, dt * (want > st.veil ? 5 : 2.5));
  if (st.frame % 5 === 0) { let sum = 0; const P = cam.projectionMatrix.elements;
    for (let j = 0; j < pn; j++) { const k = j * 8; T.pj.set(PF[k], PF[k + 1], PF[k + 2]).applyMatrix4(cam.matrixWorldInverse); const zc = -T.pj.z; if (zc <= 1) continue;
      const fade = THREE.MathUtils.smoothstep(zc, Math.max(PF[k + 3], PF[k + 4]) * 0.22, Math.max(PF[k + 3], PF[k + 4]) * 0.75); if (fade <= 0) continue;
      const x = T.pj.x * P[0] / zc, y = T.pj.y * P[5] / zc, hw = PF[k + 3] / 2 * P[0] / zc, hh = PF[k + 4] / 2 * P[5] / zc;
      const x0 = Math.max(-1, x - hw), x1 = Math.min(1, x + hw), y0 = Math.max(-1, y - hh), y1 = Math.min(1, y + hh);
      if (x1 > x0 && y1 > y0) sum += (x1 - x0) * (y1 - y0) / 4 * 0.55 * fade; }
    sum += st.veil; st.overdraw = sum; if (st.t > 1) st.maxOver = Math.max(st.maxOver, sum);
    st.dens = THREE.MathUtils.clamp(st.dens + (sum > 2.6 ? -0.03 : sum < 2.0 ? 0.01 : 0), 0.15, 0.6); }
}
function inside(x, y, z, w) { const c = cam.position; const d = Math.hypot((c.x - x) / (w * 0.42), (c.y - y) / (w * 0.3), (c.z - z) / (w * 0.42)); return d < 1 ? 1 - d * d : 0; }

/* 螢幕畫面（程式畫的線條與文字，發光綠／琥珀色）：左＝雷達（機頭朝上、4 公里）、中＝姿態儀、右＝武器與機體狀態 */
const mslWarn = state => state.hud && state.hud.warn ? !!state.hud.warn.msl : !!(state.missiles && state.missiles.some(m => !m.own && m.tgt === -1)); /* 修正1 L13：和 HUD 警告共用 hud.warn.msl */
function drawMFD(state) {
  const c = st.mfdCv.getContext('2d'), p = state.p, G1 = '#5dff8a', G2 = 'rgba(93,255,138,0.45)', AM = '#ffc040', RD = '#ff5040', W = 320, H = 240;
  c.fillStyle = '#020a06'; c.fillRect(0, 0, 960, 240); c.lineWidth = 2; c.font = 'bold 20px monospace'; c.textBaseline = 'middle';
  const yaw = typeof p.yaw === 'number' ? p.yaw : 2 * Math.atan2(p.q ? p.q[1] : 0, p.q ? p.q[3] : 1), cy = Math.cos(yaw), sy = Math.sin(yaw);
  /* 左：雷達 */
  { const ox = W / 2, oy = H - 22, R = H - 44; c.strokeStyle = G2; c.beginPath(); for (const k of [1 / 3, 2 / 3, 1]) { c.moveTo(ox + R * k, oy); c.arc(ox, oy, R * k, 0, -Math.PI, true); } c.moveTo(ox, oy); c.lineTo(ox, oy - R); c.stroke();
    c.fillStyle = G1; c.fillText('RDR ' + RDR_KM + 'K', 10, 18); const lk = state.lock && state.lock.id, mpu = +(state.hud && state.hud.mPerU) || M_PER_U, RU = RDR_KM * 1000 / mpu, inc = (state.hud && state.hud.inc) || []; /* 世界單位 → 公尺與甲房 HUD 同一換算，再依量程裁切 */
    for (const f of state.foes || []) { if (f.dead) continue; const dx = f.x - p.x, dz = f.z - p.z, rx = dx * cy - dz * sy, fw = -dx * sy - dz * cy, d = Math.hypot(rx, fw); if (d > RU || fw < -RU * 0.05) continue;
      const x = ox + rx / RU * R, y = oy - fw / RU * R; c.fillStyle = f.boss ? AM : G1; c.fillRect(x - 5, y - 5, 10, 10); if (f.id === lk) { c.strokeStyle = RD; c.strokeRect(x - 10, y - 10, 20, 20); } }
    for (const m of state.missiles || []) { if (m.own) continue; const dx = m.x - p.x, dz = m.z - p.z, rx = dx * cy - dz * sy, fw = -dx * sy - dz * cy; if (Math.hypot(rx, fw) > RU) continue; c.fillStyle = inc.includes(m.id) ? RD : G2; c.beginPath(); c.arc(ox + rx / RU * R, oy - Math.max(-RU * 0.05, fw) / RU * R, 6, 0, 7); c.fill(); } /* 紅＝追玩家（HUD 來襲清單）；已被熱焰彈引開的畫暗 */
    c.fillStyle = G1; c.beginPath(); c.moveTo(ox, oy - 10); c.lineTo(ox - 7, oy + 6); c.lineTo(ox + 7, oy + 6); c.fill(); }
  /* 中：姿態儀 */
  { const ox = W + W / 2, oy = H / 2, pitch = typeof p.pitch === 'number' ? p.pitch : 0, roll = typeof p.roll === 'number' ? p.roll : 0;
    c.save(); c.beginPath(); c.rect(W + 4, 4, W - 8, H - 8); c.clip(); c.translate(ox, oy); c.rotate(roll); /* 修正1 L12：和 HUD 俯仰梯同一旋轉方向 */ const k = pitch * 180 / Math.PI * 4;
    c.fillStyle = '#0c2a4a'; c.fillRect(-300, -300 + k, 600, 300); c.fillStyle = '#3a2610'; c.fillRect(-300, k, 600, 300);
    c.strokeStyle = G1; c.beginPath(); c.moveTo(-300, k); c.lineTo(300, k); for (let a = -30; a <= 30; a += 10) if (a) { const y = k - a * 4; c.moveTo(-30, y); c.lineTo(30, y); } c.stroke(); c.restore();
    c.strokeStyle = AM; c.lineWidth = 4; c.beginPath(); c.moveTo(ox - 60, oy); c.lineTo(ox - 20, oy); c.lineTo(ox - 10, oy + 10); c.moveTo(ox + 60, oy); c.lineTo(ox + 20, oy); c.lineTo(ox + 10, oy + 10); c.stroke(); c.lineWidth = 2;
    c.fillStyle = G1; c.fillText('G ' + (+p.g || 1).toFixed(1), W + 12, 20); if (p.burner) { c.fillStyle = AM; c.fillText('A/B', W + W - 56, 20); } }
  /* 右：武器與機體狀態 */
  { const x0 = 2 * W + 14; c.fillStyle = G1; c.fillText('SMS', x0, 20);
    const rows = [['GUN', p.gun], ['MSL', p.msl], ['FLR', p.flr]]; rows.forEach(([k, v], i) => { c.fillStyle = G1; c.fillText(k, x0, 60 + i * 36); c.fillText(v === undefined ? '--' : String(v | 0), x0 + 80, 60 + i * 36); });
    const hp = p.maxHp ? Math.max(0, p.hp / p.maxHp) : 1; c.fillText('HULL', x0, 180); c.strokeStyle = G1; c.strokeRect(x0 + 80, 168, 200, 24); c.fillStyle = hp > 0.5 ? G1 : hp > 0.25 ? AM : RD; c.fillRect(x0 + 83, 171, 194 * hp, 18);
    if (mslWarn(state)) { c.fillStyle = RD; c.fillText('MSL WARN', x0 + 150, 20); } }
  c.strokeStyle = 'rgba(93,255,138,0.25)'; for (let i = 0; i < 3; i++) c.strokeRect(i * W + 2, 2, W - 4, H - 4);
  st.mfdTex.needsUpdate = true;
}

/* ───────── 公開：每格繪製 ───────── */
export function render(state, dt) {
  if (!active || !state || !state.p) return false;
  const cx = SH.ctx ? SH.ctx() : null; if (cx && cx.lost) { st.drawGen = -1; return false; } /* 修正1 M4：畫面遺失時不畫，回傳 false */
  if (cx && cx.gen !== (st.gen ?? 0)) { st.gen = cx.gen; const sc = st.scene; st.scene = -1; applyScene(sc); if (st.mfdTex) st.mfdTex.needsUpdate = true; } /* 恢復後：環境圖已重建，重新套用 */
  const now = performance.now();
  dt = Math.max(0, Math.min(+dt || 0, 0.1)); if (state.mode === 'pause') dt = 0;
  st.t += dt; st.frame++; const t = st.t; UC.uTime.value = t;
  if ((state.scene | 0) !== st.scene) applyScene(state.scene | 0);
  const p = state.p, sz = R.getSize(T.v2d || (T.v2d = new THREE.Vector2())); st.w = sz.x; st.h = sz.y; const asp = st.w / Math.max(1, st.h);
  /* 鏡頭：位置＝座機位置＋眼睛偏移，方向＝座機姿態；後燃略拉寬視角；中彈與近爆震動（座艙與世界一起動，HUD 仍對得上） */
  const q = p.q || [0, 0, 0, 1]; const key = SH.JET_FILE[p.jet] || 'F16', eye = jetEye(key); if (!st.ckGlb) useJet(p.jet); else if (st.ckJet) { ckScene.remove(st.ckJet); st.ckJet.material.dispose(); st.ckJet = null; st.jetKey = null; }
  st.burnS += ((p.burner ? 1 : 0) - st.burnS) * Math.min(1, dt * 3); st.gS += ((+p.g || 1) - st.gS) * Math.min(1, dt * 4);
  const fovV = +p.fov > 10 ? +p.fov : 62 * (1 + 0.1 * st.burnS); /* 介面：垂直視角＝p.fov（HUD 用同一個視角） */
  T.q.set(q[0], q[1], q[2], q[3]);
  if (dt > 0) { st.shake = Math.max(0, st.shake - dt * 1.4); }
  const shA = Math.max(+p.shake || 0, Math.min(1, st.shake)); st.shA = shA;
  const shk = Math.min(0.0104, shA * 0.0104); if (dt > 0 || st.jx === undefined) { st.jx = (RND() - 0.5) * shk; st.jy = (RND() - 0.5) * shk; } const jx = st.jx, jy = st.jy; /* 修正1 L17：暫停（dt＝0）沿用上一幀的擾動，畫面固定 */ /* 相機晃動上限 ±0.3°（HUD 對齊）；較大的晃動只給座艙模型 */
  T.e.set(jy, jx, 0); T.q2.setFromEuler(T.e); T.q.multiply(T.q2);
  if (st.ckGlb) T.v.set(0, 0, 0); else T.v.set(-eye.x, eye.y, -eye.z).applyQuaternion(T.q); /* 座艙模型：視點＝座機位置；備用（座機模型）：眼睛在座艙罩上方 */
  cam.position.set(p.x + T.v.x, p.y + T.v.y, p.z + T.v.z); cam.quaternion.copy(T.q); cam.fov = fovV; cam.aspect = asp; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  ckCam.quaternion.copy(T.q); ckCam.fov = fovV; ckCam.aspect = asp; ckCam.updateProjectionMatrix(); ckCam.position.set(0, 0, 0); ckCam.updateMatrixWorld(true);
  /* 座艙（座機模型）：相對鏡頭放；高 G 時頭被往下壓、後燃細震、急滾時有一點慣性 */
  const sag = Math.max(0, st.gS - 1) * 0.0022, bz = st.burnS * 0.0012 * Math.sin(t * 90) + st.shA * 0.006 * Math.sin(t * 73) , bx = st.shA * 0.005 * Math.sin(t * 61 + 1.3);
  if (st.ckGlb) { st.ckGlb.visible = true; if (st.ckJet) st.ckJet.visible = false; st.ckGlb.quaternion.copy(T.q); const kP = Math.min(1, Math.max(0, (1 - asp) / 0.4)), dP = st.ckGlb.userData.dP; st.ckGlb.position.set(bx + dP.x * kP, sag + bz + dP.y * kP, dP.z * kP).applyQuaternion(T.q); if (dt > 0) { if (st.shA > 0.05) st.ckE = [(RND() - 0.5) * st.shA * 0.01, (RND() - 0.5) * st.shA * 0.01, (RND() - 0.5) * st.shA * 0.006]; else st.ckE = null; } if (st.ckE) { T.e.set(...st.ckE); T.q2.setFromEuler(T.e); st.ckGlb.quaternion.multiply(T.q2); } st.cockpit = 'glb'; }
  else if (st.ckJet) { st.ckJet.visible = true; T.m2.makeTranslation(-eye.x, -eye.y + sag + bz, -eye.z); T.q2.copy(T.q).multiply(T.qFlip); T.m.makeRotationFromQuaternion(T.q2).multiply(T.m2); st.ckJet.matrix.copy(T.m); st.ckJet.matrixWorld.copy(T.m); st.cockpit = 'jet'; }
  if (st.dbgView && st.ckGlb) { const v = st.dbgView; st.ckGlb.quaternion.identity(); st.ckGlb.position.set(0, 0, 0); ckCam.position.set(...v.pos); ckCam.up.set(0, 1, 0); ckCam.lookAt(...(v.look || [0, 0, 0])); ckCam.updateMatrixWorld(true); }
  /* 天空、太陽、閃電、霧 */
  const su = sky.material.uniforms; su.uInvP.value.copy(cam.projectionMatrixInverse); su.uRot.value.setFromMatrix4(cam.matrixWorld);
  T.v.copy(UC.uSunDir.value).multiplyScalar(1000).add(cam.position).project(cam); const sunOn = T.v.z < 1 && Math.abs(T.v.x) < 1.6 && Math.abs(T.v.y) < 1.6 ? 1 : 0;
  overlay.material.uniforms.uSunP.value.set(T.v.x, T.v.y);
  let fl = 0; if (st.scene === 2) { st.nextBolt -= dt; if (st.nextBolt <= 0) { st.lightning = 0.5; st.nextBolt = 3 + RND() * 6; }
    if (st.lightning > 0) { st.lightning -= dt; const k = st.lightning; fl = (k > 0.38 || (k > 0.18 && k < 0.28) ? 1 : 0.15) * Math.max(0, k) * 2; } }
  UC.uFlashL.value = fl; UK.uFlashL.value = fl * 0.3; /* 閃電照進座艙：弱一些，避免整片洗白 */ UC.uFogFl.value.copy(UC.uFogCol.value); UC.uFogFl.value.r += 0.125 * fl; UC.uFogFl.value.g += 0.145 * fl; UC.uFogFl.value.b += 0.1875 * fl;
  scene.fog.color.copy(UC.uFogFl.value).convertLinearToSRGB(); scene.fog.near = UC.uFogNear.value; scene.fog.far = UC.uFogFar.value; /* 內建霧在輸出色彩空間混色：用轉換後的同一色，遠方敵機與海天一致 */
  hemi.intensity = st.hemiI * (1 + fl * 3); hemi2.intensity = st.hemiI * (1 + fl * 1.2);
  const ckO = st.ckGlb || st.ckJet; if (ckO) ckO.traverse(o => { if (o.material && o.material !== st.mfdMat) { o.material.color.setScalar(st.ckK ?? 1); o.material.envMapIntensity = 0.5 * (st.ckK ?? 1); } });
  st.boom = Math.max(0, st.boom - dt * 2.2); flashLight.intensity = Math.min(1.2, st.boom) * 60; /* 爆炸照亮附近物件：太強會把殘骸打成白片 */
  /* 海面跟著鏡頭（格點對齊，不影響波紋） */
  sea.position.set(Math.round(cam.position.x / 50) * 50, 0, Math.round(cam.position.z / 50) * 50); sea.scale.set(SEA_HALF * 2, 1, SEA_HALF * 2); sea.updateMatrixWorld(true); if (land && land.visible) { land.position.copy(sea.position); land.scale.copy(sea.scale); land.updateMatrixWorld(true); }
  st.巨 = state.巨人 || null; 擺巨人(state);
  handleEvents(state);
  const mw = mslWarn(state); if (st.ckGlb && (st.t - (st.mfdT ?? -1) > 0.15 || st.t < st.mfdT || mw !== st.mfdW)) { st.mfdT = st.t; st.mfdW = mw; drawMFD(state); } /* 警告狀態一變就立即重畫 */
  if (p.firing && dt > 0) { /* 機砲：機首兩側砲口閃光（機砲不送事件，看 p.firing） */
    for (const sx of [-1, 1]) { T.v.set(sx * 0.5, -0.5, -3.4).applyQuaternion(T.q).add(cam.position); S.fire.spawn(T.v.x, T.v.y, T.v.z, 0, 0, 0, 0.04, 0.08, 0.22 + RND() * 0.1, 1, 0.85, 0.5, 0.9, { fin: 0.004 }); }
    st.boom = Math.max(st.boom, 0.04); flashLight.position.copy(cam.position); }
  const dmg = p.alive === false ? 1 : +p.dmg || 0; /* 座機受損：黑煙從兩側往後掠過；被擊落時加火 */
  if (dmg > 0.45 && dt > 0 && RND() < dt * 12 * dmg) { const sx = RND() < 0.5 ? -1 : 1; T.v.set(sx * (1.2 + RND()), -0.4 + RND() * 0.6, -(1 + RND() * 3)).applyQuaternion(T.q).add(cam.position); const g = 0.12 + RND() * 0.1;
    S.trail.spawn(T.v.x, T.v.y, T.v.z, 0, 0, 0, 1.4, 0.6, 2.4, g, g, g, 0.5 * dmg, { ex: RND() * 4 | 0, fin: 0.05 });
    if (p.alive === false && RND() < 0.5) S.fire.spawn(T.v.x, T.v.y, T.v.z, 0, 0, 0, 0.3, 0.4, 1.2, 1, 0.65, 0.3, 0.9, { fin: 0.02 }); }
  /* 翼上凝結水氣：高 G 時從機鼻兩側往後流（世界座標生成，座機往前飛就會掠過視野邊緣） */
  const gv = THREE.MathUtils.clamp((st.gS - 3.5) / 3, 0, 1);
  if (gv > 0 && dt > 0) for (const sx of [-1, 1]) if (RND() < 0.7 * gv) {
    T.v.set(sx * (0.5 + RND() * 0.5), -0.1 + RND() * 0.25, -(1.0 + RND() * 1.2)).applyQuaternion(T.q).add(cam.position);
    S.trail.spawn(T.v.x, T.v.y, T.v.z, 0, 0, 0, 0.35, 0.25, 0.9, 1.15, 1.15, 1.2, 0.35 * gv, { ex: 6 + (RND() < 0.5 ? 1 : 0), fin: 0.03 }); }
  /* 物件與特效（三角面預算：先算物件，再分給特效，座艙固定保留 3 萬） */
  drawLand(state); const gp = drawWorld(state, t, dt) + 45000 * !!state.地形 + (巨 && 巨.mesh.visible ? 45000 : 0) + 畫城鎮(state), ck = st.ckGlb ? st.ckGlb.userData.tris : st.ckJet ? SH.parts[st.jetKey].tris : 0;
  const bud = { v: Math.max(25000, TRI_BUDGET - gp - ck - 6000) };
  for (const k of ['spark', 'fire', 'ring', 'debris', 'smoke', 'splash', 'trail']) S[k].update(dt, 0, bud);
  drawClouds(dt);
  { const v = Math.hypot(p.vx, p.vy, p.vz); 氣流.visible = p.alive !== false && v > 5; if (氣流.visible) { 氣流.material.uniforms.uVel.value.set(p.vx, p.vy, p.vz); 氣流.material.uniforms.uSpd.value = v; } }
  if (p.burner && !st.燃前) st.shake = Math.max(st.shake, 0.55); st.燃前 = !!p.burner; /* 點燃後燃的一下推背震動 */
  /* 畫面邊緣光影 */
  st.red = Math.max(0, st.red - dt * 2.0); st.flash = Math.max(0, st.flash - dt * 2.5);
  const lowHp = p.maxHp ? 1 - p.hp / p.maxHp : 0; st.crack = Math.max(lowHp > 0.7 ? 0.35 : 0, st.crack - dt * 0.35);
  const ou = overlay.material.uniforms; ou.uAsp.value = asp; ou.uGlare.value = st.glare * sunOn * (1 - st.veil); ou.uFlash.value = st.flash; ou.uFlashC.value.setRGB(...st.flashC); ou.uVeil.value = 0; st.veilQ.material.uniforms.uV.value = st.veil; st.veilQ.visible = st.veil > 0.003;
  /* 高 G 變暗、中彈紅閃、裂痕由甲房畫在 HUD（介面五）；這裡的通道保留但關閉，避免兩邊疊加 */
  ou.uRed.value = HUD_FX ? st.red * 0.55 : 0; ou.uG.value = HUD_FX ? THREE.MathUtils.clamp((st.gS - 5) / 4, 0, 0.85) : 0; ou.uCrack.value = HUD_FX ? st.crack : 0; ou.uCrackP.value.set(st.crackP[0], st.crackP[1]);
  /* 兩段繪製：世界（近平面 0.6、遠到 9000）→ 清深度 → 座艙（近平面 0.02）＋畫面光影 */
  const ac = R.autoClear; R.autoClear = false; R.clear(true, true, false);
  R.render(scene, cam); const i1 = R.info.render, c1 = i1.calls, t1 = i1.triangles;
  R.clearDepth(); R.render(ckScene, ckCam); const i2 = R.info.render;
  R.autoClear = ac;
  st.calls = c1 + i2.calls; st.tris = t1 + i2.triangles; if (st.t > 0.5) { st.maxCalls = Math.max(st.maxCalls, st.calls); st.maxTris = Math.max(st.maxTris, st.tris); }
  adapt(now); st.drawGen = cx ? cx.gen : 0; return true;
}
/* 掉格自動降像素比（離開時還原） */
function adapt(now) {
  const ft = st.lastNow ? now - st.lastNow : 16; st.lastNow = now; if (ft > 250) return;
  st.avg = st.avg * 0.95 + ft * 0.05; if (st.avg > 22) st.slowT += ft; else st.slowT = 0; if (st.avg < 15) st.fastT += ft; else st.fastT = 0;
  const pr = R.getPixelRatio();
  if (st.slowT > 1200 && pr > 0.75) { R.setPixelRatio(Math.max(0.75, pr * 0.85)); R.setSize(st.w, st.h, false); st.slowT = 0; st.avg = 16; }
  else if (st.fastT > 4000 && pr < st.prSave) { R.setPixelRatio(Math.min(st.prSave, pr * 1.1)); R.setSize(st.w, st.h, false); st.fastT = 0; }
}

export function resize(w, h) { st.w = Math.max(1, w | 0); st.h = Math.max(1, h | 0); } /* renderer 大小由 畫面3D.resize 管；這裡只記尺寸 */
/* 世界座標 → 螢幕 CSS 像素；第三個值＝是否在鏡頭前方。在後方時回傳「方向」換算的位置（左右正確，給畫面外箭頭用） */
export function project(x, y, z) {
  if (!active || !cam) return [0, 0, false];
  T.pj.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); const front = T.pj.z < 0; if (!front) T.pj.z = -Math.max(1e-3, Math.abs(T.pj.z));
  T.pj.applyMatrix4(cam.projectionMatrix);
  return [(T.pj.x + 1) / 2 * st.w, (1 - T.pj.y) / 2 * st.h, front];
}
/* 除錯（預覽頁用）：cockpit＝改座艙模型設定並重新載入；view＝從外面看座艙（座艙座標，眼睛在原點） */
export function debug(o = {}) {
  if (o.cockpit) { Object.assign(COCKPIT, o.cockpit); if (st.ckGlb) { ckScene.remove(st.ckGlb); for (const m of st.ckGlb.children) { m.geometry.dispose(); m.material.dispose(); } for (const x of st.ckGlb.userData.list) x.map && x.map.dispose(); st.ckGlb = null; } loadCockpit(); }
  if ('view' in o) st.dbgView = o.view;
  if (o.pick && st.ckGlb) { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(o.pick[0], o.pick[1]), ckCam); const h = rc.intersectObject(st.ckGlb, true)[0];
    if (!h) return null; const lp = st.ckGlb.worldToLocal(h.point.clone()); return lp.toArray().map(v => +v.toFixed(4)); } /* 座艙座標（眼睛在原點） */
  const near = []; if (o.clouds) for (let j = 0; j < pn; j++) { const k = j * 8; if (PF[k + 7] < 16) near.push([PF[k], PF[k + 1], PF[k + 2], PF[k + 3], PD[j]]); }
  near.sort((a, b) => a[4] - b[4]); return { COCKPIT, cockpit: st.cockpit, clouds: near.slice(0, 5) };
}
/* 修正1 M4：恢復後是否已成功畫出至少一幀（遊戲.js 用來決定何時讓玩家按繼續） */
export function ready() { const cx = SH && SH.ctx ? SH.ctx() : { lost: false, gen: 0 }; return !!active && !cx.lost && st.drawGen === cx.gen; }
export function stats() {
  return { calls: st.calls || 0, triangles: st.tris || 0, maxCalls: st.maxCalls, maxTriangles: st.maxTris, overdraw: +(st.overdraw || 0).toFixed(2), maxOverdraw: +(st.maxOver || 0).toFixed(2),
    puffs: st.puffs, pixelRatio: R ? +R.getPixelRatio().toFixed(2) : 0, cockpit: st.cockpit, veil: +st.veil.toFixed(2), active };
}
