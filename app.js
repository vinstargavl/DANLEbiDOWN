const soundChk = document.getElementById('sound-chk');

const customSFX = {
  choSua: new Audio('chosua.mp3'), 
  isPlaying: false,

  start() {
    if (!soundChk.checked) return;
    this.stop();
    this.choSua.loop = true;
    this.choSua.volume = 0.8;
    this.choSua.currentTime = 0;
    this.choSua.play()
      .then(() => { this.isPlaying = true; })
      .catch(() => {});
  },

  stop() {
    this.choSua.pause();
    this.choSua.currentTime = 0;
    this.isPlaying = false;
  }
};

soundChk.addEventListener('change', () => {
  if (!soundChk.checked) customSFX.stop();
});


const HUNT_DURATION = 2.0;
const ROW_SPACING = 18;
const TOTAL_ROWS = 8;

let masterItems = [];
let pickedItems = [];
// ======== THÔNG SỐ SĂN (tab "thông số" ở khung bên trái) ========
let lastHuntFailed = false;        // lượt săn trước bị hụt → lượt này được cộng thêm tỉ lệ (nếu bật)
let huntDuration = HUNT_DURATION;  // thời gian kéo dây của lượt đang chạy = HUNT_DURATION / tốc độ kéo dây
let designated = null;             // số chỉ định ĐANG được săn (lấy từ danh sách khi bấm START): { label }
let designatedQueue = [];          // danh sách số chỉ định đang chờ: mỗi lần bấm START lấy số đầu danh sách
const DESIGNATED_MAX = 100;        // số lượng tối đa trong danh sách chỉ định

const SETTINGS_KEY = 'bocso-thong-so-v1';
const SETTING_DEFAULTS = { huntSpeed: 1, pullSpeed: 1, successRate: 0.5, failBonus: true, sureCatch: true };
// Tốc độ đi săn tối đa 4×: mỗi khung hình hàng nhà dịch tối đa 0.96, vẫn nhỏ hơn bề rộng vùng móc (1.4)
// nên xe không bao giờ "nhảy cóc" qua con chó mục tiêu.
const SETTING_LIMITS = { huntSpeed: [0.5, 4], pullSpeed: [0.5, 4], successRate: [0.05, 1] };
const settings = Object.assign({}, SETTING_DEFAULTS);

const tabListBtn = document.getElementById('tab-list-btn');
const tabSettingsBtn = document.getElementById('tab-settings-btn');
const tabListEl = document.getElementById('tab-list');
const tabSettingsEl = document.getElementById('tab-settings');
const huntSpeedEl = document.getElementById('hunt-speed');
const huntSpeedValEl = document.getElementById('hunt-speed-val');
const pullSpeedEl = document.getElementById('pull-speed');
const pullSpeedValEl = document.getElementById('pull-speed-val');
const successRateEl = document.getElementById('success-rate');
const successRateValEl = document.getElementById('success-rate-val');
const failBonusChk = document.getElementById('fail-bonus-chk');
const sureCatchChk = document.getElementById('sure-catch-chk');
const targetInputEl = document.getElementById('target-input');
const targetGoBtn = document.getElementById('target-go-btn');
const targetCancelBtn = document.getElementById('target-cancel-btn');
const targetListEl = document.getElementById('target-list');
const targetClearBtn = document.getElementById('target-clear-btn');
const targetMsgEl = document.getElementById('target-msg');
const panelEl = document.getElementById('input-panel');
const panelToggleBtn = document.getElementById('panel-toggle-btn');
const settingsResetBtn = document.getElementById('settings-reset-btn');

function clampSetting(key, v) {
  const lim = SETTING_LIMITS[key];
  v = Number(v);
  if (!isFinite(v)) return SETTING_DEFAULTS[key];
  return Math.min(lim[1], Math.max(lim[0], v));
}

function loadSettings() {
  try {
    const o = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}');
    if (!o || typeof o !== 'object') return;
    ['huntSpeed', 'pullSpeed', 'successRate'].forEach(k => {
      if (k in o) settings[k] = clampSetting(k, o[k]);
    });
    if (typeof o.failBonus === 'boolean') settings.failBonus = o.failBonus;
    if (typeof o.sureCatch === 'boolean') settings.sureCatch = o.sureCatch;
  } catch (err) { /* trình duyệt chặn lưu trữ (chế độ riêng tư…) → dùng mặc định */ }
}

function saveSettings() {
  try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (err) { /* bỏ qua */ }
}

// Tỉ lệ móc thành công của lượt săn kế tiếp.
// Mặc định (50% + "hụt thì lượt sau +25%") giống hệt bản gốc: 50% → 75% sau khi hụt → về 50% sau khi bốc được.
function huntSuccessChance() {
  const bonus = (lastHuntFailed && settings.failBonus) ? 0.25 : 0;
  return Math.min(1, settings.successRate + bonus);
}
let botState = 'IDLE'; 
let huntStartTime = 0;
let isHuntSuccessful = false;
let hookedDogData = null;
let targetRowForHunt = null;
const slipStartPos = new THREE.Vector3();
const slipTargetPos = new THREE.Vector3();

const textareaEl = document.getElementById('items-textarea');
const remainingEl = document.getElementById('remaining-count');
const pickedCountEl = document.getElementById('picked-count');
const historyListEl = document.getElementById('history-list');
const noRepeatChk = document.getElementById('no-repeat-chk');
const resultPopup = document.getElementById('result-popup');
const popupNumberEl = document.getElementById('popup-number');
const spinBtn = document.getElementById('spin-btn');

function generateDefault45() {
  const list = [];
  for (let i = 1; i <= 45; i++) list.push(String(i));
  textareaEl.value = list.join('\n');
}

function parseMasterItems() {
  const lines = textareaEl.value
    .split('\n')
    .map(s => s.trim())
    .filter(s => s.length > 0);
  masterItems = lines.length > 0 ? lines : ['1', '2', '3'];
}

function getAvailableItems() {
  if (!noRepeatChk.checked) return [...masterItems];
  return masterItems.filter(item => !pickedItems.includes(item));
}

function pickRandomItem(excludeList = []) {
  let pool = getAvailableItems().filter(item => !excludeList.includes(item));
  if (pool.length === 0) pool = getAvailableItems();
  if (pool.length === 0) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

function updateStatsUI() {
  const avail = getAvailableItems().length;
  remainingEl.innerText = noRepeatChk.checked ? avail : '∞';
  pickedCountEl.innerText = pickedItems.length;
}

function addHistoryBall(label) {
  const ball = document.createElement('div');
  ball.className = 'num-ball';
  ball.innerText = label;
  historyListEl.prepend(ball);
}


const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.Fog(0x0f172a, 25, 95);

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.1,
  150
);
camera.position.set(0, 8.5, 11.5);
camera.lookAt(0, 1.2, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.65));
const dirLight = new THREE.DirectionalLight(0xfffbeb, 0.9);
dirLight.position.set(15, 30, 20);
scene.add(dirLight);

// Mặt đường & vỉa hè
const road = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 200),
  new THREE.MeshStandardMaterial({ color: 0x1e293b })
);
road.rotation.x = -Math.PI / 2;
road.position.z = -70;
scene.add(road);

const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x475569 });
const leftSidewalk = new THREE.Mesh(new THREE.BoxGeometry(16, 0.4, 200), sidewalkMat);
leftSidewalk.position.set(-13, 0.2, -70);
scene.add(leftSidewalk);

const rightSidewalk = new THREE.Mesh(new THREE.BoxGeometry(16, 0.4, 200), sidewalkMat);
rightSidewalk.position.set(13, 0.2, -70);
scene.add(rightSidewalk);

const stripes = [];
const stripeGeo = new THREE.PlaneGeometry(10, 0.12);
const stripeMat = new THREE.MeshBasicMaterial({ color: 0x0b111c });
for (let i = 0; i < 40; i++) {
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(0, 0.02, -i * 4 + 15);
  scene.add(stripe);
  stripes.push(stripe);
}


// ======== MODEL 3D (xe + chó) ========
// ======================================================================
//  MODEL 3D: xe côn thể thao (kiểu chung) + người lái + chó
//  Geometry/material được dùng chung (cache) nên thêm nhiều chó không tốn thêm bộ nhớ GPU.
// ======================================================================
const _geoCache = {};
const _matCache = {};

function cachedGeo(key, make) {
  return _geoCache[key] || (_geoCache[key] = make());
}

function cachedMat(color, o) {
  o = o || {};
  const key = [color, o.emissive || 0, o.ei === undefined ? 1 : o.ei, o.rough === undefined ? 0.8 : o.rough,
    o.metal || 0, o.side || 0, o.opacity === undefined ? 1 : o.opacity, o.basic ? 1 : 0].join('|');
  if (!_matCache[key]) {
    _matCache[key] = o.basic
      ? new THREE.MeshBasicMaterial({ color, side: o.side || 0 })
      : new THREE.MeshStandardMaterial({
        color,
        roughness: o.rough === undefined ? 0.8 : o.rough,
        metalness: Math.min(o.metal || 0, 0.2), // không có env map: kim loại thật sẽ tối đen, nên chỉ để nhẹ
        emissive: o.emissive || 0x000000,
        emissiveIntensity: o.ei === undefined ? 1 : o.ei,
        side: o.side || 0,
        transparent: o.opacity !== undefined && o.opacity < 1,
        opacity: o.opacity === undefined ? 1 : o.opacity
      });
  }
  return _matCache[key];
}

const unitSphere = () => cachedGeo('sphere', () => new THREE.SphereGeometry(1, 16, 12));
const unitBox = () => cachedGeo('box', () => new THREE.BoxGeometry(1, 1, 1));
const unitCone = () => cachedGeo('cone', () => new THREE.ConeGeometry(1, 1, 10));
function unitCyl(taper) { // trục Y, cao 1, bán kính đáy 1, bán kính đỉnh = taper
  const t = Math.round(taper * 100) / 100;
  return cachedGeo('cyl' + t, () => new THREE.CylinderGeometry(t, 1, 1, 12, 1));
}

function addEllipsoid(parent, material, rx, ry, rz, x, y, z) {
  const m = new THREE.Mesh(unitSphere(), material);
  m.scale.set(rx, ry, rz);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function addBox(parent, material, w, h, d, x, y, z) {
  const m = new THREE.Mesh(unitBox(), material);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

const _AXIS_Y = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
function placeTube(mesh, a, b, r) {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dir.length() || 0.0001;
  _dir.multiplyScalar(1 / len);
  mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  mesh.scale.set(r, len, r);
  mesh.quaternion.setFromUnitVectors(_AXIS_Y, _dir);
  return mesh;
}

// Ống tròn từ điểm a tới điểm b (taper = tỉ lệ bán kính ở đầu b so với đầu a)
function addTube(parent, material, a, b, r, taper) {
  const m = new THREE.Mesh(unitCyl(taper === undefined ? 1 : taper), material);
  placeTube(m, a, b, r);
  parent.add(m);
  return m;
}

// Lăng trụ lồi: poly = [[z, y], ...] là mặt cắt nhìn ngang, kéo dài theo trục x (bề ngang w)
function addPrism(parent, material, poly, w, x) {
  const geometry = cachedGeo('prism' + JSON.stringify(poly) + '|' + w, () => {
    const pos = [];
    const n = poly.length;
    const hw = w / 2;
    const P = (i, s) => [s * hw, poly[i][1], poly[i][0]];
    for (let i = 1; i < n - 1; i++) {
      pos.push(...P(0, 1), ...P(i, 1), ...P(i + 1, 1));
      pos.push(...P(0, -1), ...P(i + 1, -1), ...P(i, -1));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      pos.push(...P(i, 1), ...P(j, 1), ...P(j, -1));
      pos.push(...P(i, 1), ...P(j, -1), ...P(i, -1));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  });
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x || 0, 0, 0);
  parent.add(m);
  return m;
}

// Thân "ống đổi tiết diện" dọc trục x: stations = [[x, tâmY, bán kính y, bán kính z], ...] (x tăng dần).
// capA / capB: độ dài đoạn bo tròn ở đầu (x nhỏ) và cuối (x lớn). Pháp tuyến mượt được tính sẵn.
function addLoft(parent, material, stations, capA, capB, key) {
  const geometry = cachedGeo('loft' + key, () => {
    const SEGS = 14, SUB = 4;
    const n = stations.length;
    const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
    const dense = [];
    for (let i = 0; i < n - 1; i++) {
      const s0 = stations[Math.max(i - 1, 0)], s1 = stations[i], s2 = stations[i + 1], s3 = stations[Math.min(i + 2, n - 1)];
      for (let k = 0; k < SUB; k++) dense.push([0, 1, 2, 3].map(c => cr(s0[c], s1[c], s2[c], s3[c], k / SUB)));
    }
    dense.push(stations[n - 1].slice());
    const first = dense[0], last = dense[dense.length - 1];
    const rings = [];
    for (let k = 4; k >= 1; k--) {
      const th = (Math.PI / 2) * (k / 4);
      rings.push([first[0] - capA * Math.sin(th), first[1], first[2] * Math.cos(th), first[3] * Math.cos(th)]);
    }
    for (const d of dense) rings.push(d);
    for (let k = 1; k <= 4; k++) {
      const th = (Math.PI / 2) * (k / 4);
      rings.push([last[0] + capB * Math.sin(th), last[1], last[2] * Math.cos(th), last[3] * Math.cos(th)]);
    }
    const R = rings.length;
    const pos = new Float32Array(R * SEGS * 3);
    for (let i = 0; i < R; i++) {
      for (let j = 0; j < SEGS; j++) {
        const a = (j / SEGS) * Math.PI * 2;
        const o = (i * SEGS + j) * 3;
        pos[o] = rings[i][0];
        pos[o + 1] = rings[i][1] + rings[i][2] * Math.sin(a);
        pos[o + 2] = rings[i][3] * Math.cos(a);
      }
    }
    const idx = [];
    for (let i = 0; i < R - 1; i++) {
      for (let j = 0; j < SEGS; j++) {
        const j2 = (j + 1) % SEGS;
        const a = i * SEGS + j, b = i * SEGS + j2, c = (i + 1) * SEGS + j, d = (i + 1) * SEGS + j2;
        idx.push(a, c, b, b, c, d);
      }
    }
    const nor = new Float32Array(pos.length);
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
      const ux = pos[ib] - pos[ia], uy = pos[ib + 1] - pos[ia + 1], uz = pos[ib + 2] - pos[ia + 2];
      const vx = pos[ic] - pos[ia], vy = pos[ic + 1] - pos[ia + 1], vz = pos[ic + 2] - pos[ia + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      nor[ia] += nx; nor[ia + 1] += ny; nor[ia + 2] += nz;
      nor[ib] += nx; nor[ib + 1] += ny; nor[ib + 2] += nz;
      nor[ic] += nx; nor[ic + 1] += ny; nor[ic + 2] += nz;
    }
    for (let i = 0; i < nor.length; i += 3) {
      const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1;
      nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
  });
  const m = new THREE.Mesh(geometry, material);
  parent.add(m);
  return m;
}

// ----------------------------------------------------------------------
//  XE CÔN THỂ THAO (kiểu chung) + NGƯỜI LÁI
//  Hệ trục: xe quay đầu về -z, trục x là ngang xe, y hướng lên, bánh chạm mặt đường y = 0.
// ----------------------------------------------------------------------
const BIKE = {
  wheelR: 0.45,   // bán kính ngoài của bánh
  frontZ: -1.0,   // vị trí trục bánh trước
  rearZ: 1.0,     // vị trí trục bánh sau
  handX: 0.58,    // bàn tay cầm cây xích (lệch khỏi tâm xe)
  handY: 1.2,
  handZ: -0.05
};

function createWheel(width, withDisc) {
  const g = new THREE.Group(); // trục bánh theo x; quay quanh x
  const rubber = cachedMat(0x0b0f19, { rough: 0.95 });
  const alloy = cachedMat(0xcbd5e1, { rough: 0.3, metal: 0.7 });
  const dark = cachedMat(0x1f2937, { rough: 0.5, metal: 0.4 });
  const tire = new THREE.Mesh(cachedGeo('tire', () => new THREE.TorusGeometry(0.355, 0.095, 10, 28)), rubber);
  tire.rotation.y = Math.PI / 2;
  tire.scale.set(1, 1, width / 0.19);
  g.add(tire);
  const rim = new THREE.Mesh(cachedGeo('rim', () => new THREE.TorusGeometry(0.285, 0.032, 8, 28)), alloy);
  rim.rotation.y = Math.PI / 2;
  g.add(rim);
  for (let k = 0; k < 5; k++) { // 5 chấu nan hoa đúc
    const spoke = new THREE.Group();
    spoke.rotation.x = (k * Math.PI * 2) / 5;
    addBox(spoke, alloy, 0.05, 0.26, 0.075, 0, 0.16, 0);
    g.add(spoke);
  }
  const hub = new THREE.Mesh(cachedGeo('hub', () => new THREE.CylinderGeometry(0.07, 0.07, 0.2, 14)), dark);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);
  if (withDisc) {
    const disc = new THREE.Mesh(cachedGeo('disc', () => new THREE.CylinderGeometry(0.2, 0.2, 0.012, 26)), cachedMat(0x94a3b8, { rough: 0.3, metal: 0.8 }));
    disc.rotation.z = Math.PI / 2;
    disc.position.x = 0.075;
    g.add(disc);
  }
  return g;
}

function addLoftZ(parent, material, stations, capA, capB, key) {
  // Như addLoft nhưng dọc theo thân xe: trạm [f, tâmY, bán kính y, bán kính ngang], f = -z (f lớn = phía đầu xe)
  const m = addLoft(parent, material, stations, capA, capB, key);
  m.rotation.y = Math.PI / 2;
  return m;
}

function createBikeModel() {
  const bike = new THREE.Group();
  const DS = 2; // THREE.DoubleSide
  const BLUE = cachedMat(0x1d4ed8, { rough: 0.32, metal: 0.25 });
  const BLUE2 = cachedMat(0x1d4ed8, { rough: 0.32, metal: 0.25, side: DS });
  const WHITE = cachedMat(0xf1f5f9, { rough: 0.4, metal: 0.1 });
  const BLACK = cachedMat(0x111827, { rough: 0.55, metal: 0.2 });
  const BLACK2 = cachedMat(0x111827, { rough: 0.55, metal: 0.2, side: DS });
  const GREY = cachedMat(0x475569, { rough: 0.5, metal: 0.4 });
  const SILVER = cachedMat(0xcbd5e1, { rough: 0.3, metal: 0.7 });
  const RUBBER = cachedMat(0x0b0f19, { rough: 0.95 });
  const SEAT = cachedMat(0x1f2937, { rough: 0.85 });
  const LIGHT = cachedMat(0xfef9c3, { rough: 0.2, emissive: 0xfde68a, ei: 0.9 });
  const REDLIGHT = cachedMat(0xdc2626, { rough: 0.3, emissive: 0xef4444, ei: 0.8 });
  const AMBER = cachedMat(0xf59e0b, { rough: 0.3, emissive: 0xf59e0b, ei: 0.6 });
  const SPRING = cachedMat(0xf97316, { rough: 0.5, metal: 0.3 });
  const SCREEN = cachedMat(0x7dd3fc, { rough: 0.3, emissive: 0x38bdf8, ei: 0.7 });
  const VISORBIKE = cachedMat(0x0f172a, { rough: 0.15, metal: 0.4, side: DS });
  const JACKET = cachedMat(0x334155, { rough: 0.8 });
  const JACKET2 = cachedMat(0x475569, { rough: 0.8 });
  const PANTS = cachedMat(0x1e293b, { rough: 0.85 });
  const HELMET = cachedMat(0xf8fafc, { rough: 0.25, metal: 0.1 });
  const VISOR = cachedMat(0x0f172a, { rough: 0.1, metal: 0.5 });
  const SKIN = cachedMat(0xf1c27d, { rough: 0.8 });
  const GLOVE = cachedMat(0x111827, { rough: 0.7 });
  const SHOE = cachedMat(0x0b0f19, { rough: 0.8 });
  const ROPE = cachedMat(0xf59e0b, { rough: 0.9 });
  const engineDark = cachedMat(0x334155, { rough: 0.5, metal: 0.5 });

  // --- bánh xe ---
  const frontWheel = createWheel(0.15, true);
  frontWheel.position.set(0, BIKE.wheelR, BIKE.frontZ);
  bike.add(frontWheel);
  const backWheel = createWheel(0.2, true);
  backWheel.position.set(0, BIKE.wheelR, BIKE.rearZ);
  bike.add(backWheel);

  // --- phuộc trước + heo dầu + chắn bùn ---
  for (const s of [-1, 1]) {
    addTube(bike, SILVER, [s * 0.1, 1.2, -0.74], [s * 0.1, 0.8, -0.89], 0.03);
    addTube(bike, GREY, [s * 0.1, 0.82, -0.9], [s * 0.1, BIKE.wheelR, BIKE.frontZ], 0.04, 0.9);
  }
  addBox(bike, BLACK, 0.06, 0.12, 0.09, 0.145, 0.56, -0.88); // heo dầu (kẹp phanh)
  const fender = new THREE.Mesh(
    cachedGeo('fenderF', () => new THREE.CylinderGeometry(0.5, 0.5, 0.2, 22, 1, true, Math.PI * 0.28, Math.PI * 0.62)), BLUE2);
  fender.rotation.z = Math.PI / 2;
  fender.position.set(0, BIKE.wheelR + 0.01, BIKE.frontZ);
  bike.add(fender);
  const fenderR = new THREE.Mesh(
    cachedGeo('fenderR', () => new THREE.CylinderGeometry(0.52, 0.52, 0.24, 22, 1, true, 0.0, Math.PI * 0.55)), BLUE2);
  fenderR.rotation.z = Math.PI / 2;
  fenderR.position.set(0, BIKE.wheelR + 0.005, BIKE.rearZ);
  bike.add(fenderR);

  // --- tay lái, gương, đồng hồ ---
  addTube(bike, BLACK, [0, 1.14, -0.74], [0, 1.33, -0.64], 0.04);
  addTube(bike, SILVER, [-0.44, 1.34, -0.62], [0.44, 1.34, -0.62], 0.02);
  for (const s of [-1, 1]) {
    addTube(bike, RUBBER, [s * 0.3, 1.34, -0.62], [s * 0.47, 1.34, -0.62], 0.034);
    addBox(bike, BLACK, 0.014, 0.014, 0.16, s * 0.36, 1.355, -0.74); // cần phanh/ly hợp
    addTube(bike, BLACK, [s * 0.34, 1.37, -0.66], [s * 0.42, 1.64, -0.56], 0.011);
    addEllipsoid(bike, BLACK, 0.08, 0.052, 0.016, s * 0.43, 1.68, -0.54);
    addEllipsoid(bike, SILVER, 0.066, 0.042, 0.011, s * 0.43, 1.68, -0.528);
  }
  const cluster = new THREE.Group();
  cluster.position.set(0, 1.45, -0.6);
  cluster.rotation.x = -0.6;
  addBox(cluster, BLACK, 0.22, 0.09, 0.11, 0, 0, 0);
  addBox(cluster, SCREEN, 0.16, 0.052, 0.006, 0, 0, 0.056);
  bike.add(cluster);

  // --- mặt nạ trước (đầu xe thể thao): vỏ nhọn, 2 đèn góc cạnh, kính chắn gió ---
  addLoftZ(bike, BLUE, [[0.5, 1.31, 0.2, 0.2], [0.68, 1.3, 0.215, 0.215], [0.84, 1.25, 0.18, 0.18], [0.97, 1.16, 0.1, 0.1]], 0.04, 0.07, 'bikeNose');
  for (const s of [-1, 1]) {
    const housing = addEllipsoid(bike, BLACK, 0.092, 0.06, 0.06, s * 0.085, 1.22, -0.93);
    housing.rotation.z = s * 0.22;
    const lens = addEllipsoid(bike, LIGHT, 0.075, 0.042, 0.05, s * 0.088, 1.222, -0.953);
    lens.rotation.z = s * 0.22;
    addEllipsoid(bike, AMBER, 0.028, 0.028, 0.028, s * 0.19, 1.14, -0.82); // xi-nhan trước
  }
  const screen = addBox(bike, VISORBIKE, 0.34, 0.2, 0.014, 0, 1.58, -0.64);
  screen.rotation.x = -0.85;

  // --- ốp bình xăng, ốp hông, đuôi, yên ---
  addLoftZ(bike, BLUE, [[-0.1, 1.05, 0.12, 0.16], [0.12, 1.1, 0.15, 0.19], [0.38, 1.15, 0.165, 0.2], [0.62, 1.2, 0.13, 0.16]], 0.1, 0.05, 'bikeTank');
  addLoftZ(bike, BLUE, [[-1.0, 0.95, 0.06, 0.1], [-0.75, 0.88, 0.1, 0.16], [-0.4, 0.8, 0.14, 0.19], [-0.05, 0.79, 0.14, 0.19], [0.2, 0.84, 0.1, 0.15]], 0.08, 0.1, 'bikeSide');
  addLoftZ(bike, BLUE, [[-1.46, 1.2, 0.055, 0.08], [-1.34, 1.16, 0.08, 0.13], [-1.16, 1.11, 0.095, 0.18], [-0.98, 1.06, 0.095, 0.2]], 0.04, 0.08, 'bikeTail');
  addLoftZ(bike, SEAT, [[-1.02, 1.1, 0.04, 0.13], [-0.85, 1.1, 0.05, 0.155], [-0.62, 1.09, 0.05, 0.16], [-0.5, 1.04, 0.05, 0.165], [-0.2, 1.0, 0.055, 0.175], [0.05, 1.02, 0.055, 0.15]], 0.05, 0.05, 'bikeSeat');
  for (const s of [-1, 1]) {
    addEllipsoid(bike, WHITE, 0.012, 0.07, 0.17, s * 0.192, 0.85, 0.42);        // bảng số đua (không chữ)
    addEllipsoid(bike, JACKET2, 0.03, 0.09, 0.16, s * 0.205, 1.12, -0.28);       // miếng đệm gối
    addEllipsoid(bike, AMBER, 0.026, 0.026, 0.026, s * 0.1, 1.13, 1.4);         // xi-nhan sau
  }
  addBox(bike, REDLIGHT, 0.17, 0.05, 0.05, 0, 1.17, 1.46);                        // đèn hậu
  addBox(bike, BLACK, 0.1, 0.04, 0.03, 0, 1.17, 1.42);
  addTube(bike, BLACK, [0, 1.1, 1.4], [0, 0.97, 1.48], 0.018);
  const plate = addBox(bike, WHITE, 0.2, 0.12, 0.012, 0, 0.93, 1.5);
  plate.rotation.x = 0.3;
  for (const s of [-1, 1]) addTube(bike, SILVER, [s * 0.21, 1.2, 0.72], [s * 0.21, 1.22, 1.28], 0.015);
  addTube(bike, SILVER, [-0.21, 1.22, 1.28], [0.21, 1.22, 1.28], 0.015);
  for (const s of [-1, 1]) addTube(bike, SILVER, [s * 0.21, 1.22, 1.28], [s * 0.1, 1.16, 1.34], 0.015);

  // --- máy, khung xương cá, giảm xóc, pô ---
  const crank = new THREE.Mesh(cachedGeo('cylx', () => new THREE.CylinderGeometry(0.17, 0.17, 0.32, 18)), engineDark);
  crank.rotation.z = Math.PI / 2;
  crank.position.set(0, 0.5, 0.24);
  bike.add(crank);
  const cover = new THREE.Mesh(cachedGeo('cylx2', () => new THREE.CylinderGeometry(0.12, 0.12, 0.05, 18)), SILVER);
  cover.rotation.z = Math.PI / 2;
  cover.position.set(0.17, 0.5, 0.24);
  bike.add(cover);
  const b0 = [0, 0.55, 0.2], dv = [0, 0.66, -0.75];
  const at = (t) => [b0[0] + dv[0] * t, b0[1] + dv[1] * t, b0[2] + dv[2] * t];
  addTube(bike, engineDark, b0, at(0.34), 0.105);
  for (const t of [0.1, 0.18, 0.26]) addTube(bike, engineDark, at(t), at(t + 0.018), 0.135);
  addTube(bike, BLACK, at(0.34), at(0.44), 0.115);
  addTube(bike, BLACK, [0, 1.1, -0.72], [0, 0.62, -0.15], 0.05);
  addTube(bike, BLACK, [0, 0.62, 0.3], [0, 0.93, 0.95], 0.034);
  for (const s of [-1, 1]) {
    addTube(bike, SILVER, [s * 0.12, 0.46, 0.42], [s * 0.12, BIKE.wheelR, BIKE.rearZ], 0.03);
    addTube(bike, BLACK, [s * 0.16, 0.52, 0.86], [s * 0.14, 0.98, 0.72], 0.02);
    addTube(bike, SPRING, [s * 0.155, 0.6, 0.83], [s * 0.145, 0.86, 0.76], 0.036);
    addTube(bike, SILVER, [s * 0.18, 0.38, 0.12], [s * 0.44, 0.38, 0.12], 0.018);
    addTube(bike, SILVER, [s * 0.18, 0.46, 0.88], [s * 0.4, 0.46, 0.88], 0.018);
  }
  // ống pô bên phải: cổ pô + bầu pô có ốp chắn nhiệt
  addTube(bike, SILVER, [0.09, 0.8, -0.12], [0.15, 0.42, -0.08], 0.026);
  addTube(bike, SILVER, [0.15, 0.42, -0.08], [0.2, 0.4, 0.2], 0.03);
  addTube(bike, SILVER, [0.2, 0.4, 0.15], [0.215, 0.46, 1.0], 0.066, 0.92);
  addTube(bike, BLACK, [0.215, 0.44, 0.3], [0.222, 0.475, 0.72], 0.08, 0.98);
  addTube(bike, SILVER, [0.215, 0.46, 0.99], [0.215, 0.465, 1.07], 0.054);

  // --- người lái ---
  addEllipsoid(bike, PANTS, 0.27, 0.15, 0.22, 0, 1.17, 0.3);                            // hông
  const torso = addEllipsoid(bike, JACKET, 0.29, 0.38, 0.21, 0, 1.46, 0.16);            // thân
  torso.rotation.x = -0.3;
  addEllipsoid(bike, BLUE, 0.21, 0.23, 0.12, 0, 1.5, 0.32).rotation.x = -0.3;            // ba lô xanh sau lưng
  for (const s of [-1, 1]) addEllipsoid(bike, JACKET, 0.105, 0.105, 0.105, s * 0.31, 1.72, 0.05); // vai
  addTube(bike, SKIN, [0, 1.76, 0.03], [0, 1.92, -0.02], 0.085);
  addEllipsoid(bike, HELMET, 0.275, 0.265, 0.3, 0, 2.07, -0.04);                        // mũ
  addEllipsoid(bike, HELMET, 0.17, 0.1, 0.14, 0, 1.95, -0.17);                          // cằm mũ
  addEllipsoid(bike, VISOR, 0.205, 0.085, 0.14, 0, 2.06, -0.25);                        // kính mũ
  addEllipsoid(bike, BLUE, 0.035, 0.272, 0.29, 0, 2.07, -0.04);                         // sọc xanh trên mũ
  for (const s of [-1, 1]) {
    addTube(bike, PANTS, [s * 0.17, 1.15, 0.38], [s * 0.29, 1.08, -0.12], 0.105, 0.88);
    addEllipsoid(bike, PANTS, 0.098, 0.098, 0.098, s * 0.29, 1.08, -0.12);
    addTube(bike, PANTS, [s * 0.29, 1.08, -0.12], [s * 0.3, 0.55, 0.03], 0.088, 0.78);
    addBox(bike, SHOE, 0.13, 0.1, 0.3, s * 0.3, 0.47, -0.02);
  }
  // hai cánh tay: cố định ở 2 vai, bàn tay đặt bằng poseArms()
  const arms = {};
  for (const side of ['left', 'right']) {
    arms[side] = {
      upper: new THREE.Mesh(unitCyl(1), JACKET),
      lower: new THREE.Mesh(unitCyl(1), JACKET),
      elbow: new THREE.Mesh(unitSphere(), JACKET),
      hand: new THREE.Mesh(unitSphere(), GLOVE)
    };
    arms[side].elbow.scale.set(0.082, 0.082, 0.082);
    arms[side].hand.scale.set(0.072, 0.072, 0.072);
    bike.add(arms[side].upper, arms[side].lower, arms[side].elbow, arms[side].hand);
  }
  const SHOULDER_X = 0.31, SHOULDER = [0, 1.72, 0.05];
  function poseLimb(limb, s, hand, hint) {
    const L = 0.5;
    let dx = hand[0] - s[0], dy = hand[1] - s[1], dz = hand[2] - s[2];
    let d = Math.hypot(dx, dy, dz);
    const maxD = L * 2 * 0.98;
    if (d > maxD) { const k = maxD / d; dx *= k; dy *= k; dz *= k; d = maxD; hand = [s[0] + dx, s[1] + dy, s[2] + dz]; }
    const ux = dx / d, uy = dy / d, uz = dz / d;
    const half = d / 2;
    const h = Math.sqrt(Math.max(L * L - half * half, 0));
    const dot = hint[0] * ux + hint[1] * uy + hint[2] * uz;
    let px = hint[0] - dot * ux, py = hint[1] - dot * uy, pz = hint[2] - dot * uz;
    const pl = Math.hypot(px, py, pz) || 1;
    px /= pl; py /= pl; pz /= pl;
    const e = [s[0] + ux * half + px * h, s[1] + uy * half + py * h, s[2] + uz * half + pz * h];
    placeTube(limb.upper, s, e, 0.082);
    placeTube(limb.lower, e, hand, 0.07);
    limb.elbow.position.set(e[0], e[1], e[2]);
    limb.hand.position.set(hand[0], hand[1], hand[2]);
  }
  // poleSide: null (hai tay nắm ghi-đông) | 'left' | 'right' (tay bên đó cầm cây xích)
  function poseArms(poleSide) {
    for (const side of ['left', 'right']) {
      const sg = side === 'left' ? -1 : 1;
      const shoulder = [sg * SHOULDER_X, SHOULDER[1], SHOULDER[2]];
      const hand = poleSide === side
        ? [sg * BIKE.handX, BIKE.handY, BIKE.handZ]
        : [sg * 0.43, 1.34, -0.62];
      poseLimb(arms[side], shoulder, hand, [sg * 0.7, -0.6, 0.35]);
    }
  }
  poseArms(null);

  // --- cây xích (cán + thòng lọng) ---
  // Gốc nhóm nằm trên trục xe, ngang tầm tay; được vẽ cho phía trái (-x). Phía phải thì xoay y = PI (ngoài app.js).
  const poleTool = new THREE.Group();
  poleTool.visible = false;
  poleTool.position.set(0, BIKE.handY, BIKE.handZ);
  bike.add(poleTool);
  const poleStick = new THREE.Mesh(unitCyl(1), SILVER);
  poleStick.rotation.z = Math.PI / 2;
  poleTool.add(poleStick);
  addTube(poleTool, RUBBER, [-BIKE.handX + 0.12, 0, 0], [-BIKE.handX - 0.16, 0, 0], 0.045); // tay cầm cao su
  const lassoHead = new THREE.Group();
  poleTool.add(lassoHead);
  const rope = new THREE.Mesh(unitCyl(1), ROPE);
  lassoHead.add(rope);
  const LOOP_R = 0.22;
  const lassoLoop = new THREE.Mesh(cachedGeo('loop', () => new THREE.TorusGeometry(LOOP_R, 0.026, 8, 26)), ROPE);
  lassoHead.add(lassoLoop);

  // dist: khoảng cách từ trục xe tới vòng thòng lọng; drop: tâm vòng thấp hơn tay bao nhiêu;
  // zOff: vòng lệch theo trục z (hệ trục của cây xích) - để vòng luôn ôm đúng cổ con chó đang giãy
  function setLasso(dist, drop, zOff) {
    zOff = zOff || 0;
    const tipX = -Math.max(dist, BIKE.handX + 0.25);
    const buttX = -BIKE.handX + 0.2;
    poleStick.scale.set(0.03, buttX - tipX, 0.03);
    poleStick.position.set((buttX + tipX) / 2, 0, 0);
    lassoHead.position.set(tipX, 0, 0);
    const d = Math.max(drop, LOOP_R + 0.02);
    lassoLoop.position.set(0, -d, zOff);
    placeTube(rope, [0, 0, 0], [0, -(d - LOOP_R), zOff], 0.013); // dây từ đầu cán xuống mép trên vòng
  }
  setLasso(3, 0.4);

  return {
    group: bike,
    frontWheel, backWheel,
    poleTool, setLasso, poseArms,
    spin(speed) { // quay bánh theo quãng đường đã đi (speed = đơn vị/khung hình)
      frontWheel.rotation.x -= speed / BIKE.wheelR;
      backWheel.rotation.x -= speed / BIKE.wheelR;
    }
  };
}

// ----------------------------------------------------------------------
//  CHÓ (6 kiểu, giữ nguyên tên skin cũ)
//  Hệ trục: chó quay đầu về +x, y hướng lên; chân chạm "mặt đất" ở y = 0.2.
// ----------------------------------------------------------------------
const DOG_SKIN_NAMES = ['chota', 'chotay', 'chocao', 'chothap', 'panda', 'magma'];
const DOG_STYLES = {
  chota: { fur: 0xd98a2f, belly: 0xf1cf9a, ear: 'point', earColor: 0xb96d1f, tail: 'curl', legLen: 0.42, size: 1.0, snout: 1.0, paw: 0xf1cf9a },
  chotay: { fur: 0xf0cb6a, belly: 0xfff0c2, ear: 'floppy', earColor: 0xd8a93c, tail: 'bushy', legLen: 0.4, size: 1.08, snout: 0.9, fluff: true, paw: 0xfff0c2 },
  chocao: { fur: 0x5a3519, belly: 0xc08a52, ear: 'point', earColor: 0x2b1a0e, tail: 'straight', legLen: 0.62, size: 1.1, snout: 1.15, muzzle: 0x2b1a0e, paw: 0x2b1a0e },
  chothap: { fur: 0xe9953b, belly: 0xffffff, ear: 'point', earColor: 0xc9741f, tail: 'stub', legLen: 0.2, size: 1.0, bodyLen: 1.1, snout: 0.9, paw: 0xffffff, muzzle: 0xfff4e0 },
  panda: { fur: 0xf8fafc, belly: 0xffffff, ear: 'floppy', earColor: 0x1e293b, tail: 'bushy', legLen: 0.4, size: 1.0, patch: 0x1e293b, snout: 1.0, paw: 0x1e293b },
  magma: { fur: 0x3b2218, belly: 0x5a2d1c, ear: 'point', earColor: 0xef4444, head: 0xef4444, headGlow: 0x991b1b, eye: 0xfde047, tail: 'flame', legLen: 0.42, size: 1.0, glow: 0xf97316, paw: 0xf97316, snout: 1.0 }
};

function createDogModel(skin) {
  const st = DOG_STYLES[skin] || DOG_STYLES.chota;
  const dog = new THREE.Group();
  const rig = new THREE.Group();
  rig.position.y = 0.2;
  rig.scale.set(st.size, st.size, st.size);
  dog.add(rig);

  const fur = cachedMat(st.fur, { rough: 0.95 });
  const belly = cachedMat(st.belly || st.fur, { rough: 0.95 });
  const earMat = cachedMat(st.earColor || st.fur, { rough: 0.95 });
  const headMat = st.head ? cachedMat(st.head, { rough: 0.6, emissive: st.headGlow, ei: 0.7 }) : fur;
  const muzzleMat = st.head ? headMat : cachedMat(st.muzzle || st.fur, { rough: 0.95 });
  const pawMat = cachedMat(st.paw || st.fur, { rough: 0.9, emissive: st.glow || 0, ei: st.glow ? 0.5 : 1 });
  const patchMat = st.patch ? cachedMat(st.patch, { rough: 0.95 }) : null;
  const black = cachedMat(0x0b0b0b, { rough: 0.3 });
  const eyeMat = st.eye ? cachedMat(st.eye, { rough: 0.2, emissive: st.eye, ei: 0.9 }) : black;
  const pink = cachedMat(0xf472b6, { rough: 0.6 });

  const L = st.legLen;           // chiều dài chân (từ khớp hông/vai xuống đất)
  const bl = st.bodyLen || 1;    // độ dài thân
  const hy = L + 0.2;            // độ cao tâm thân

  // --- thân: một khối liền, ngực sâu - eo thót - hông nở ---
  const torso = [
    [-0.5 * bl, 0.02, 0.15, 0.13],
    [-0.38 * bl, 0.0, 0.225, 0.19],
    [-0.12 * bl, 0.02, 0.205, 0.175],
    [0.14 * bl, 0.0, 0.245, 0.195],
    [0.34 * bl, -0.005, 0.265, 0.21],
    [0.5 * bl, 0.04, 0.2, 0.16]
  ];
  addLoft(rig, fur, torso, 0.1, 0.1, 'dogTorso' + bl).position.y = hy;
  if (st.belly) {
    const bs = torso.slice(1, 5).map(s => [s[0], s[1], s[2] * 0.95, s[3] * 0.9]);
    addLoft(rig, belly, bs, 0.08, 0.08, 'dogBelly' + bl).position.y = hy - 0.025;
  }
  if (patchMat) addEllipsoid(rig, patchMat, 0.22, 0.1, 0.19, -0.12, hy + 0.14, 0);   // đốm yên ngựa
  if (st.fluff) addEllipsoid(rig, fur, 0.17, 0.2, 0.2, 0.42 * bl, hy + 0.03, 0);     // bờm ngực xù

  // --- 4 chân (xoay quanh khớp hông/vai theo trục z). Chân sau gập ở gối và cổ chân như chó thật ---
  const legs = [];
  const k = Math.min(1, L / 0.4);
  const legSpec = [[0.27 * bl, 0.12, false], [0.27 * bl, -0.12, false], [-0.33 * bl, 0.115, true], [-0.33 * bl, -0.115, true]];
  for (const spec of legSpec) {
    const leg = new THREE.Group();
    leg.position.set(spec[0], L, spec[1]);
    if (spec[2]) {
      addEllipsoid(leg, fur, 0.14, 0.05 + 0.14 * k, 0.088, 0.0, -0.03 * k, 0);       // đùi
      if (L > 0.3) {
        const knee = [0.09, -0.4 * L], hock = [-0.055, -0.74 * L], foot = [0.02, -L + 0.05];
        addTube(leg, fur, [0.0, -0.06, 0], [knee[0], knee[1], 0], 0.07, 0.8);
        addEllipsoid(leg, fur, 0.056, 0.056, 0.056, knee[0], knee[1], 0);
        addTube(leg, fur, [knee[0], knee[1], 0], [hock[0], hock[1], 0], 0.05, 0.85);
        addEllipsoid(leg, fur, 0.043, 0.043, 0.043, hock[0], hock[1], 0);
        addTube(leg, fur, [hock[0], hock[1], 0], [foot[0], foot[1], 0], 0.036, 1.0);
      } else {
        addTube(leg, fur, [0.0, -0.05, 0], [0.01, -L + 0.05, 0], 0.062, 0.85);
      }
    } else {
      addEllipsoid(leg, fur, 0.12, 0.04 + 0.12 * k, 0.082, 0.0, -0.03 * k, 0);        // vai
      addTube(leg, fur, [0.0, -0.05, 0], [-0.01, -0.55 * L, 0], 0.06, 0.82);
      addTube(leg, fur, [-0.01, -0.55 * L, 0], [0.01, -L + 0.05, 0], 0.05, 0.9);
    }
    addEllipsoid(leg, pawMat, 0.085, 0.042, 0.06, 0.035, -L + 0.04, 0);              // bàn chân
    rig.add(leg);
    legs.push(leg);
  }

  // --- cổ + đầu ---
  const HP = [0.5 * bl + 0.06, hy + 0.23, 0]; // điểm gắn đầu
  addTube(rig, fur, [0.3 * bl, hy + 0.05, 0], HP, 0.15, 0.85);
  if (st.fluff) addEllipsoid(rig, fur, 0.1, 0.17, 0.17, HP[0] - 0.1, HP[1] - 0.1, 0);
  const head = new THREE.Group();
  head.name = 'dogHead';
  head.position.set(HP[0], HP[1], HP[2]);
  rig.add(head);
  const sn = st.snout || 1;
  addEllipsoid(head, headMat, 0.165, 0.15, 0.14, 0.07, 0.02, 0);                       // sọ
  addEllipsoid(head, muzzleMat, 0.14 * sn, 0.07, 0.078, 0.2, -0.025, 0);               // mõm
  addEllipsoid(head, black, 0.042, 0.036, 0.05, 0.2 + 0.14 * sn - 0.01, -0.006, 0);    // mũi
  const jaw = new THREE.Group();
  jaw.position.set(0.1, -0.055, 0);
  head.add(jaw);
  addEllipsoid(jaw, muzzleMat, 0.115 * sn, 0.028, 0.062, 0.09, -0.012, 0);             // hàm dưới
  const tongue = addEllipsoid(jaw, pink, 0.06, 0.012, 0.032, 0.1, 0.004, 0);           // lưỡi
  tongue.visible = false;
  for (const s of [-1, 1]) {
    addEllipsoid(head, eyeMat, 0.027, 0.027, 0.027, 0.15, 0.062, s * 0.108);           // mắt
    if (patchMat) addEllipsoid(head, patchMat, 0.05, 0.046, 0.026, 0.145, 0.058, s * 0.108); // vành mắt đen
    if (st.ear === 'point') {
      const ear = new THREE.Mesh(unitCone(), earMat);
      ear.scale.set(0.075, 0.2, 0.045);
      ear.position.set(-0.01, 0.16, s * 0.085);
      ear.rotation.x = s * 0.3;
      ear.rotation.z = 0.18;
      head.add(ear);
    } else {
      const ear = addEllipsoid(head, earMat, 0.06, 0.125, 0.04, 0.0, -0.02, s * 0.15);
      ear.rotation.x = s * 0.22;
    }
    if (st.fluff) addEllipsoid(head, fur, 0.1, 0.09, 0.05, 0.1, -0.05, s * 0.11);      // má xù
  }

  // --- đuôi (vẫy quanh trục y) ---
  const tail = new THREE.Group();
  tail.position.set(-0.53 * bl, hy + 0.1, 0);
  rig.add(tail);
  if (st.tail === 'straight') {
    addTube(tail, fur, [0, 0, 0], [-0.34, 0.2, 0], 0.05, 0.55);
  } else if (st.tail === 'curl') {
    const curl = new THREE.Mesh(cachedGeo('curl', () => new THREE.TorusGeometry(0.11, 0.034, 6, 16, Math.PI * 1.5)), fur);
    curl.position.set(0.0, 0.11, 0);
    curl.rotation.z = 0.2;
    tail.add(curl);
    addEllipsoid(tail, fur, 0.034, 0.034, 0.034, 0.108, 0.132, 0); // bịt đầu hở của vòng đuôi
  } else if (st.tail === 'bushy') {
    const plume = addEllipsoid(tail, fur, 0.22, 0.075, 0.075, -0.15, 0.1, 0);
    plume.rotation.z = -0.5;
  } else if (st.tail === 'stub') {
    addEllipsoid(tail, fur, 0.06, 0.06, 0.06, -0.03, 0.03, 0);
  } else if (st.tail === 'flame') {
    const flame = cachedMat(0xf97316, { rough: 0.5, emissive: 0xf97316, ei: 0.9 });
    const c1 = new THREE.Mesh(unitCone(), flame);
    c1.scale.set(0.07, 0.3, 0.07); c1.position.set(-0.17, 0.12, 0); c1.rotation.z = 1.1;
    tail.add(c1);
    const c2 = new THREE.Mesh(unitCone(), cachedMat(0xfde047, { rough: 0.5, emissive: 0xfde047, ei: 0.9 }));
    c2.scale.set(0.04, 0.2, 0.04); c2.position.set(-0.13, 0.17, 0); c2.rotation.z = 0.7;
    tail.add(c2);
  }
  if (st.glow) { // vệt dung nham sáng trên lưng
    const lava = cachedMat(0xf97316, { rough: 0.5, emissive: 0xf97316, ei: 1 });
    for (const x of [-0.22, -0.02, 0.2]) addEllipsoid(rig, lava, 0.06, 0.03, 0.12, x, hy + 0.225, 0);
  }

  dog.userData.legs = legs;
  dog.userData.tail = tail;
  dog.userData.jaw = jaw;
  dog.userData.tongue = tongue;
  dog.userData.neckLocalY = 0.2 + (hy + 0.14) * st.size;       // vị trí cổ trong hệ trục của nhóm chó
  dog.userData.neckLocalX = (0.4 * bl + 0.03) * st.size;
  return dog;
}

// mode: 'walk' (đi nước kiệu), 'run' (bỏ chạy), 'hooked' (bị xích: giãy, sủa).
// t: pha (walk/run) hoặc thời gian tính bằng giây (hooked)
function animateDog(dog, t, mode) {
  const p = dog.userData;
  if (!p.legs) return;
  let amp = 0.45, phase = t, wag = 0.35, wagSpeed = 7, jaw = 0;
  if (mode === 'run') { amp = 0.8; wag = 0.25; }
  else if (mode === 'hooked') { amp = 0.9; phase = t * 24; wag = 0.7; wagSpeed = 30; jaw = 0.38; }
  const a = Math.sin(phase) * amp;
  p.legs[0].rotation.z = a;
  p.legs[3].rotation.z = a;
  p.legs[1].rotation.z = -a;
  p.legs[2].rotation.z = -a;
  p.tail.rotation.y = Math.sin(t * wagSpeed + (mode === 'hooked' ? 0 : 1.3)) * wag;
  p.jaw.rotation.z = jaw ? -jaw * (0.65 + 0.35 * Math.sin(t * 28)) : -0.02;
  p.tongue.visible = jaw > 0;
}

// ======== HẾT MODEL 3D ========

const bikeModel = createBikeModel();
const exciter = bikeModel.group;
const poleTool = bikeModel.poleTool;

// dist: khoảng cách từ trục xe tới vòng thòng lọng; drop/zOff: độ lệch của vòng so với tay người lái
function updateLassoDistance(dist, drop, zOff) {
  bikeModel.setLasso(dist, drop === undefined ? 0.3 : drop, zOff);
}

// Đặt vòng thòng lọng ôm đúng cổ con chó đang bị móc (tính trong hệ trục của cây xích, nên phía trái/phải đều đúng)
const _lassoNeck = new THREE.Vector3();
function aimLassoAtDog(dog) {
  exciter.updateMatrixWorld(true);
  _lassoNeck.set(dog.userData.neckLocalX, dog.userData.neckLocalY, 0);
  dog.localToWorld(_lassoNeck);
  poleTool.worldToLocal(_lassoNeck);
  updateLassoDistance(-_lassoNeck.x, -_lassoNeck.y, _lassoNeck.z);
}

exciter.position.set(0, 0, 0);
scene.add(exciter);

// --- TẠO NHÃN, NHÀ VÀ CHÓ (RANDOM SKIN) ---
function createLabelSprite(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (text.length <= 3) {
    ctx.beginPath();
    ctx.arc(256, 128, 105, 0, Math.PI * 2);
    ctx.fillStyle = '#eab308';
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 110px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 134);
  } else {
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.roundRect(26, 48, 460, 160, 35);
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#111827';
    const fontSize = text.length > 12 ? 44 : text.length > 8 ? 56 : 68;
    ctx.font = `bold ${fontSize}px Segoe UI, Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 130);
  }

  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture }));
  sprite.scale.set(4.2, 2.1, 1);
  return sprite;
}

// ======== NGÕ XÓM: 10 skin nhà, cột điện, dây điện, mặt đường ========
// ======================================================================
//  NGÕ XÓM: nhà ống / nhà phố (10 kiểu), hẻm nhánh, cột điện, dây điện, mặt đường
//  Mỗi kiểu nhà là 1 geometry gộp (màu theo đỉnh) dùng chung giữa các căn => rất nhẹ,
//  thêm nhà mới không tạo thêm geometry/material mới mỗi lần sinh hàng.
//  Hệ trục của 1 căn nhà: mặt tiền ở x = 0 (hướng về phía -x = ra đường), thân nhà kéo dài
//  về +x (độ sâu D), z chạy dọc ngõ (-w/2 .. w/2), y = 0 là mặt vỉa hè.
// ======================================================================
const Alley = (() => {
  const FACADE_X = 7.0;     // mặt tiền cách tim đường 7 đơn vị (vỉa hè rộng từ 5 đến 7)
  const SIDEWALK_Y = 0.4;   // mặt vỉa hè
  const ROW_LEN = 18;       // chiều dài 1 hàng (khớp ROW_SPACING của game)
  const DOG_ZONE = 2.0;     // vùng quanh con chó (z = 0 trong hàng) không được đặt đồ chắn
  const D = 9;              // độ sâu thân nhà
  const FH = 3.2;           // chiều cao 1 tầng
  const SOLID_EXPO = 0.72;     // độ sáng chung của nhà (tối nhẹ cho hợp bầu trời đêm, cửa sổ đèn nổi bật hơn)
  const LIT = 0xffd98a;     // màu đèn trong nhà
  const GLASS = 0x34425a;   // kính lúc tắt đèn

  function rngFrom(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; }
  const rgb = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
  function shade(h, k) { // nhân sáng/tối 1 màu hex
    const r = Math.min(255, Math.round(((h >> 16) & 255) * k)), g = Math.min(255, Math.round(((h >> 8) & 255) * k)), b = Math.min(255, Math.round((h & 255) * k));
    return (r << 16) | (g << 8) | b;
  }

  // ---------- bộ gộp hình khối (mọi hình lồi, tự lật mặt cho pháp tuyến hướng ra ngoài) ----------
  class MB {
    // expo > 0: khối đặc dùng vật liệu không đèn, ánh sáng được tính sẵn vào màu từng mặt (xem bakeK); expo = 0: màu giữ nguyên (khối tự phát sáng)
    constructor(expo) { this.p = []; this.c = []; this.ox = 0; this.oy = 0; this.expo = expo || 0; }
    bakeK(nx, ny, nz) {
      if (!this.expo) return 1;
      // trục x cục bộ hướng ra xa lòng đường: mặt tiền (-x) sáng vừa, mái (+y) sáng nhất, mặt hông (±z) và mặt sau tối hơn
      const d = Math.max(0, -0.37 * nx + 0.74 * ny) + 0.22 * Math.abs(nz);
      return this.expo * (0.65 + 0.9 * d);
    }
    get empty() { return this.p.length === 0; }
    // pts: đỉnh của 1 đa giác lồi; inside: điểm nằm BÊN TRONG khối để chọn chiều pháp tuyến
    face(pts, col, inside) {
      const n = pts.length;
      if (n < 3) return;
      let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        nx += (a[1] - b[1]) * (a[2] + b[2]);
        ny += (a[2] - b[2]) * (a[0] + b[0]);
        nz += (a[0] - b[0]) * (a[1] + b[1]);
        cx += a[0]; cy += a[1]; cz += a[2];
      }
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-9) return;
      nx /= l; ny /= l; nz /= l; cx /= n; cy /= n; cz /= n;
      let order = pts;
      if (inside && nx * (cx - inside[0]) + ny * (cy - inside[1]) + nz * (cz - inside[2]) < 0) {
        order = pts.slice().reverse(); nx = -nx; ny = -ny; nz = -nz;
      }
      const k = this.bakeK(nx, ny, nz), r0 = Math.min(1, col[0] * k), g0 = Math.min(1, col[1] * k), b0 = Math.min(1, col[2] * k);
      for (let i = 1; i < n - 1; i++) {
        for (const q of [order[0], order[i], order[i + 1]]) {
          this.p.push(q[0] + this.ox, q[1] + this.oy, q[2]); this.c.push(r0, g0, b0);
        }
      }
    }
    box(x0, y0, z0, x1, y1, z1, hex, noBottom) {
      let t;
      if (x0 > x1) { t = x0; x0 = x1; x1 = t; }
      if (y0 > y1) { t = y0; y0 = y1; y1 = t; }
      if (z0 > z1) { t = z0; z0 = z1; z1 = t; }
      const c = rgb(hex), m = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
      this.face([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], c, m);
      this.face([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], c, m);
      this.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], c, m);
      if (!noBottom) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c, m);
      this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c, m);
      this.face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], c, m);
    }
    // lăng trụ lồi: axis 'z' (poly theo [x,y]) hoặc 'x' (poly theo [z,y]), kéo dài t0..t1
    prism(poly, axis, t0, t1, hex) {
      const c = rgb(hex);
      const P = (u, v, t) => (axis === 'z' ? [u, v, t] : [t, v, u]);
      let mx = 0, my = 0;
      for (const q of poly) { mx += q[0]; my += q[1]; }
      mx /= poly.length; my /= poly.length;
      const ins = P(mx, my, (t0 + t1) / 2);
      this.face(poly.map(q => P(q[0], q[1], t0)), c, ins);
      this.face(poly.map(q => P(q[0], q[1], t1)), c, ins);
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        this.face([P(a[0], a[1], t0), P(b[0], b[1], t0), P(b[0], b[1], t1), P(a[0], a[1], t1)], c, ins);
      }
    }
    // chóp cụt: đáy b=[x0,z0,x1,z1] ở y0, đỉnh t=[x0,z0,x1,z1] ở y1
    frustum(b, t, y0, y1, hex) {
      const c = rgb(hex);
      const B = [[b[0], y0, b[1]], [b[2], y0, b[1]], [b[2], y0, b[3]], [b[0], y0, b[3]]];
      const T = [[t[0], y1, t[1]], [t[2], y1, t[1]], [t[2], y1, t[3]], [t[0], y1, t[3]]];
      const ins = [(b[0] + b[2]) / 4 + (t[0] + t[2]) / 4, (y0 + y1) / 2, (b[1] + b[3]) / 4 + (t[1] + t[3]) / 4];
      this.face(B, c, ins);
      this.face(T, c, ins);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.face([B[i], B[j], T[j], T[i]], c, ins); }
    }
    // ống từ a tới b, bán kính r0 -> r1, segs cạnh
    tube(a, b, r0, r1, segs, hex, noCaps) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-6) return;
      const d = [dx / len, dy / len, dz / len];
      const h = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let ux = d[1] * h[2] - d[2] * h[1], uy = d[2] * h[0] - d[0] * h[2], uz = d[0] * h[1] - d[1] * h[0];
      const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
      const vx = d[1] * uz - d[2] * uy, vy = d[2] * ux - d[0] * uz, vz = d[0] * uy - d[1] * ux;
      const c = rgb(hex), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const ra = [], rb = [];
      for (let i = 0; i < segs; i++) {
        const th = (i / segs) * Math.PI * 2 + Math.PI / segs, co = Math.cos(th), si = Math.sin(th);
        const ox = co * ux + si * vx, oy = co * uy + si * vy, oz = co * uz + si * vz;
        ra.push([a[0] + ox * r0, a[1] + oy * r0, a[2] + oz * r0]);
        rb.push([b[0] + ox * r1, b[1] + oy * r1, b[2] + oz * r1]);
      }
      for (let i = 0; i < segs; i++) { const j = (i + 1) % segs; this.face([ra[i], ra[j], rb[j], rb[i]], c, mid); }
      if (!noCaps) {
        if (r0 > 0) this.face(ra, c, mid);
        if (r1 > 0) this.face(rb, c, mid);
      }
    }
    // ellipsoid (mặt phẳng từng ô, đủ cho bụi cây, bóng đèn, mái vòm)
    ell(cx, cy, cz, rx, ry, rz, hex, lat, lon) {
      lat = lat || 5; lon = lon || 8;
      const c = rgb(hex), m = [cx, cy, cz];
      const pt = (i, j) => {
        const ph = (Math.PI * i) / lat, th = (2 * Math.PI * j) / lon;
        return [cx + rx * Math.sin(ph) * Math.cos(th), cy + ry * Math.cos(ph), cz + rz * Math.sin(ph) * Math.sin(th)];
      };
      for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) {
        const q = [pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j)];
        const uniq = [q[0]];
        for (let k = 1; k < 4; k++) { const p0 = uniq[uniq.length - 1], p1 = q[k]; if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) > 1e-6) uniq.push(p1); }
        this.face(uniq, c, m);
      }
    }
    plane(x0, z0, x1, z1, y, hex) { // mặt ngang hướng lên
      this.face([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], rgb(hex), [(x0 + x1) / 2, y - 1, (z0 + z1) / 2]);
    }
    disc(cx, cz, r, y, hex, segs) {
      segs = segs || 14;
      const pts = [];
      for (let i = 0; i < segs; i++) { const a = (i / segs) * Math.PI * 2; pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]); }
      this.face(pts, rgb(hex), [cx, y - 1, cz]);
    }
    build() {
      if (!this.p.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
      // Vật liệu không đèn nên không cần pháp tuyến; màu mỗi kênh 1 byte (tự chuẩn hoá về 0..1) để tiết kiệm bộ nhớ
      const col = new Uint8Array(this.c.length);
      for (let i = 0; i < col.length; i++) col[i] = Math.round(this.c[i] * 255);
      g.setAttribute('color', new THREE.Uint8BufferAttribute(col, 3, true));
      return g;
    }
  }

  // ---------- ngữ cảnh dựng 1 căn nhà ----------
  function makeCtx(w, v, seed, keep) {
    const r = rngFrom(seed);
    const c = { w, hw: w / 2, v, S: new MB(SOLID_EXPO), G: new MB(), signs: [], r, keep, D, FH };
    c.pick = (a) => a[Math.floor(r() * a.length)];
    c.ok = (z, rad) => !keep || z + rad < keep[0] || z - rad > keep[1];   // vị trí này có chừa chỗ cho con chó không
    c.dp = (z0, z1, d) => (!keep || z1 < keep[0] || z0 > keep[1]) ? d : Math.min(d, 0.35); // độ nhô tối đa ở tầng trệt
    return c;
  }

  // ---------- chi tiết dùng chung ----------
  function body(c, H, col) { c.bodyH = H; c.S.box(0, 0, -c.hw, c.D, H, c.hw, col, true); }
  // Mặt hông (2 bên) của căn nhà: cửa sổ, dàn nóng, ống nước. Chỉ nhìn thấy khi bên cạnh là khe hẻm hoặc căn thấp hơn,
  // và vì gắn vào chính căn nhà nên luôn khớp chiều cao thật của nó.
  function sideDecor(c, H) {
    const S = c.S, G = c.G, hw = c.hw;
    const floors = Math.max(1, Math.floor(H / FH));
    for (const s of [-1, 1]) {
      const zw = s * hw;                     // mặt hông; s cũng là hướng "ra ngoài" nhà
      for (let f = 0; f < floors; f++) {
        const y = f * FH + 1.95;
        if (y + 0.56 > H - 0.3) continue;
        for (const x of (f % 2 ? [3.7, 7.0] : [2.6, 5.6])) {
          const lit = c.r() < 0.4;
          S.box(x - 0.47, y - 0.56, zw, x + 0.47, y + 0.56, zw + s * 0.07, 0xe5e7eb);
          (lit ? G : S).box(x - 0.4, y - 0.5, zw + s * 0.07, x + 0.4, y + 0.5, zw + s * 0.1, lit ? LIT : GLASS);
        }
      }
      const ay = (floors - 1) * FH + 2.95;
      if (ay + 0.25 < H - 0.2 && c.r() < 0.7) {   // dàn nóng điều hòa
        S.box(4.1, ay - 0.22, zw, 4.9, ay + 0.22, zw + s * 0.4, 0xeef0f3);
        S.box(4.15, ay - 0.14, zw + s * 0.4, 4.85, ay + 0.1, zw + s * 0.42, 0x6b7280);
      }
      S.tube([1.2, 0.4, zw + s * 0.06], [1.2, H - 0.25, zw + s * 0.06], 0.05, 0.05, 6, 0x9ca3af, true);   // ống thoát nước
    }
  }
  function plinth(c, col) { c.S.box(-0.06, 0, -c.hw - 0.04, 0.04, 0.55, c.hw + 0.04, col, true); }
  function band(c, y, col, d) { d = d || 0.12; c.S.box(-d, y - 0.1, -c.hw - 0.05, 0.05, y + 0.12, c.hw + 0.05, col); }
  function pilasters(c, H, col) { // 2 gờ đứng ở mép mặt tiền
    for (const s of [-1, 1]) c.S.box(-0.1, 0.4, s * (c.hw - 0.12) - 0.12, 0.05, H, s * (c.hw - 0.12) + 0.12, col);
  }
  // cửa sổ trên mặt tiền
  function win(c, zc, yc, ww, wh, o) {
    o = o || {};
    const lit = o.lit === undefined ? c.r() < 0.42 : o.lit;
    const fc = o.frame === undefined ? 0xf8fafc : o.frame;
    c.S.box(-0.08, yc - wh / 2 - 0.07, zc - ww / 2 - 0.07, 0.03, yc + wh / 2 + 0.07, zc + ww / 2 + 0.07, fc);
    (lit ? c.G : c.S).box(-0.11, yc - wh / 2, zc - ww / 2, -0.06, yc + wh / 2, zc + ww / 2, lit ? (o.litCol || LIT) : GLASS);
    if (o.bars) { // song sắt đứng
      const n = Math.max(2, Math.round(ww / 0.2));
      for (let i = 0; i <= n; i++) { const z = zc - ww / 2 + (ww * i) / n; c.S.box(-0.17, yc - wh / 2, z - 0.015, -0.12, yc + wh / 2, z + 0.015, o.barCol || 0x1f2937); }
    }
    if (o.sill) c.S.box(-0.2, yc - wh / 2 - 0.14, zc - ww / 2 - 0.1, 0.02, yc - wh / 2 - 0.05, zc + ww / 2 + 0.1, o.sill);
    if (o.shutters) { // cánh chớp 2 bên
      for (const s of [-1, 1]) c.S.box(-0.14, yc - wh / 2, zc + s * (ww / 2 + 0.28) - 0.26, -0.08, yc + wh / 2, zc + s * (ww / 2 + 0.28) + 0.26, o.shutters);
    }
  }
  function winRow(c, y, n, ww, wh, o) {
    const m = 0.65, span = c.w - 2 * m;
    for (let i = 0; i < n; i++) win(c, -c.hw + m + (span * (i + 0.5)) / n, y, ww, wh, o);
  }
  function gate(c, zc, gw, gh, col) { // cổng sắt kéo
    const S = c.S;
    S.box(-0.05, 0, zc - gw / 2, 0.1, gh, zc + gw / 2, 0x2a3140, true);
    const n = Math.round(gw / 0.2);
    for (let i = 0; i <= n; i++) { const z = zc - gw / 2 + (gw * i) / n; S.box(-0.14, 0.05, z - 0.02, -0.08, gh - 0.1, z + 0.02, col); }
    for (const y of [0.1, gh * 0.5, gh - 0.14]) S.box(-0.15, y, zc - gw / 2, -0.07, y + 0.07, zc + gw / 2, col);
    for (const s of [-1, 1]) S.box(-0.17, 0, zc + s * gw / 2 - 0.07, -0.02, gh, zc + s * gw / 2 + 0.07, col);
  }
  function door(c, zc, dw, dh, col, o) {
    o = o || {};
    const S = c.S;
    S.box(-0.07, 0, zc - dw / 2 - 0.08, 0.04, dh + 0.08, zc + dw / 2 + 0.08, o.frame || 0xe5e7eb, true);
    S.box(-0.12, 0, zc - dw / 2, -0.04, dh, zc + dw / 2, col, true);
    S.box(-0.16, dh * 0.45, zc + dw / 2 - 0.16, -0.12, dh * 0.45 + 0.1, zc + dw / 2 - 0.1, 0xd4d4d8);  // tay nắm
    if (o.panels) for (const s of [-1, 1]) S.box(-0.145, 0.2, zc + s * dw / 4 - dw / 4 + 0.07, -0.12, dh - 0.2, zc + s * dw / 4 + dw / 4 - 0.07, shade(col, 0.82));
  }
  function shutter(c, z0, z1, h, col, open) { // cửa cuốn: kéo lên 1 phần, thấy trong nhà sáng đèn
    const S = c.S;
    const lowY = open ? h * 0.66 : 0;       // phần cửa còn hạ xuống: từ lowY tới h
    S.box(-0.1, h - 0.02, z0 - 0.08, 0.12, h + 0.3, z1 + 0.08, shade(col, 0.8));     // hộp cuốn trên cùng
    S.box(0.02, 0, z0, 0.12, h, z1, 0x2d2417, true);                                 // phía sau tối
    if (open) c.G.box(0.07, 0.05, z0 + 0.08, 0.12, lowY, z1 - 0.08, 0xffe0a3);        // ánh đèn trong tiệm
    S.box(-0.08, lowY, z0, 0.0, h, z1, col);
    for (let y = lowY + 0.1; y < h - 0.1; y += 0.2) S.box(-0.11, y, z0, -0.07, y + 0.05, z1, shade(col, 0.82));
    S.box(-0.12, 0, z0 - 0.06, 0.06, h, z0 + 0.04, 0x6b7280, true);
    S.box(-0.12, 0, z1 - 0.04, 0.06, h, z1 + 0.06, 0x6b7280, true);
    return lowY;
  }
  function balcony(c, y, z0, z1, d, o) { // sàn + lan can nhô ra mặt tiền
    o = o || {};
    const S = c.S, rail = o.rail || 0xf8fafc;
    S.box(-d, y - 0.16, z0, 0.0, y + 0.08, z1, o.slab || 0xe5e7eb);
    const n = Math.max(3, Math.round((z1 - z0) / 0.3));
    for (let i = 0; i <= n; i++) { const z = z0 + ((z1 - z0) * i) / n; S.box(-d + 0.02, y + 0.08, z - 0.025, -d + 0.08, y + 1.0, z + 0.025, rail); }
    S.box(-d, y + 0.96, z0 - 0.03, -d + 0.1, y + 1.06, z1 + 0.03, rail);
    for (const z of [z0, z1]) S.box(-d, y + 0.96, z - 0.04, 0.0, y + 1.06, z + 0.04, rail);
  }
  function cage(c, y0, y1, z0, z1, d, col) { // lồng cọp
    const S = c.S;
    const n = Math.max(3, Math.round((z1 - z0) / 0.3));
    for (let i = 0; i <= n; i++) { const z = z0 + ((z1 - z0) * i) / n; S.box(-d - 0.02, y0, z - 0.02, -d + 0.02, y1, z + 0.02, col); }
    for (const yy of [y0, y0 + (y1 - y0) * 0.5, y1]) S.box(-d - 0.03, yy - 0.03, z0, -d + 0.03, yy + 0.03, z1, col);
    for (const z of [z0, z1]) for (const yy of [y0, y0 + (y1 - y0) * 0.5, y1]) S.box(-d, yy - 0.03, z - 0.025, 0, yy + 0.03, z + 0.025, col);
    S.box(-d, y0 - 0.12, z0, 0, y0 + 0.02, z1, 0xa8b0ba);          // sàn lồng
    S.prism([[0, y1 + 0.02], [-d - 0.1, y1 - 0.12], [-d - 0.1, y1 - 0.2], [0, y1 - 0.05]], 'z', z0, z1, 0x7f8a99);     // mái che nhỏ
  }
  function awning(c, z0, z1, y, d, col1, col2) { // mái bạt sọc dốc nhẹ
    const S = c.S;
    const dd = c.dp(z0, z1, d);
    const stripe = 0.42, n = Math.max(1, Math.round((z1 - z0) / stripe));
    for (let i = 0; i < n; i++) {
      const a = z0 + ((z1 - z0) * i) / n, b = z0 + ((z1 - z0) * (i + 1)) / n;
      S.prism([[0, y + 0.06], [-dd, y - 0.34], [-dd, y - 0.42], [0, y - 0.02]], 'z', a, b, i % 2 ? col2 : col1);
    }
  }
  function acUnit(c, zc, yc) {
    c.S.box(-0.4, yc - 0.22, zc - 0.5, 0, yc + 0.22, zc + 0.5, 0xeef0f3);
    c.S.box(-0.42, yc - 0.14, zc - 0.4, -0.38, yc + 0.04, zc + 0.4, 0x6b7280);
  }
  function tank(c, x, y, zc, col) { // bồn nước trên mái: thân + nắp vòm + chân đỡ
    const r = 0.55, hgt = 1.15;
    c.S.box(x - 0.45, y, zc - 0.45, x + 0.45, y + 0.3, zc + 0.45, 0x9ca3af, true);
    c.S.tube([x, y + 0.3, zc], [x, y + 0.3 + hgt, zc], r, r, 10, col || 0xe9edf2);
    c.S.ell(x, y + 0.3 + hgt, zc, r, 0.28, r, shade(col || 0xe9edf2, 0.9), 3, 10);
  }
  function antenna(c, x, y, zc, hgt) {
    c.S.tube([x, y, zc], [x, y + hgt, zc], 0.025, 0.025, 4, 0x4b5563, true);
    for (const k of [0.45, 0.7, 0.92]) c.S.box(x - 0.01, y + hgt * k, zc - 0.3 * (1.1 - k), x + 0.01, y + hgt * k + 0.02, zc + 0.3 * (1.1 - k), 0x6b7280);
  }
  function dish(c, x, y, zc) { // chảo thu truyền hình
    c.S.tube([x, y, zc], [x, y + 0.5, zc], 0.03, 0.03, 4, 0x6b7280, true);
    c.S.ell(x - 0.12, y + 0.62, zc, 0.12, 0.34, 0.34, 0xe5e7eb, 3, 8);
  }
  function plant(c, x, z, s, o) { // chậu cây (chỉ đặt khi không chắn chỗ con chó)
    if (!c.ok(z, 0.45 * s)) return;
    o = o || {};
    c.S.tube([x, 0, z], [x, 0.42 * s, z], 0.22 * s, 0.3 * s, 8, o.pot || 0xb4643c);
    c.S.ell(x, 0.42 * s + 0.35 * s, z, 0.4 * s, 0.38 * s, 0.4 * s, o.leaf || 0x3f8f4a, 4, 8);
    if (o.flower) c.S.ell(x + 0.08 * s, 0.42 * s + 0.62 * s, z - 0.06 * s, 0.14 * s, 0.1 * s, 0.14 * s, o.flower, 3, 6);
  }
  function parkedBike(c, x, z, col) { // xe máy dựng sát tường (mặt hông hướng ra đường)
    if (!c.ok(z, 1.0)) return;
    const S = c.S;
    const wheel = (zz) => { S.tube([x - 0.08, 0.3, zz], [x + 0.08, 0.3, zz], 0.3, 0.3, 10, 0x15181e); S.tube([x - 0.1, 0.3, zz], [x + 0.1, 0.3, zz], 0.12, 0.12, 8, 0xb0b7c0); };
    wheel(z - 0.62); wheel(z + 0.62);
    S.box(x - 0.13, 0.42, z - 0.46, x + 0.13, 0.62, z + 0.42, col);                 // thân
    S.box(x - 0.12, 0.7, z - 0.1, x + 0.12, 0.82, z + 0.5, 0x1f2937);              // yên
    S.box(x - 0.14, 0.4, z - 0.12, x + 0.14, 0.58, z + 0.18, shade(col, 0.8));
    S.box(x - 0.2, 0.95, z - 0.58, x + 0.2, 1.01, z - 0.54, 0x1f2937);             // tay lái
    S.box(x - 0.05, 0.4, z - 0.6, x + 0.05, 0.98, z - 0.56, 0x9aa3ad);             // cổ lái
    S.ell(x, 1.0, z - 0.66, 0.09, 0.08, 0.06, 0xfef3c7, 3, 6);                      // đèn pha
  }
  function laundry(c, x, y, z0, z1) { // quần áo phơi: dây + vài mảnh vải
    const S = c.S;
    S.box(x - 0.015, y, z0, x + 0.015, y + 0.03, z1, 0x374151);
    const cols = [0xef4444, 0x3b82f6, 0xfacc15, 0xf8fafc, 0x22c55e, 0xec4899, 0x94a3b8];
    let z = z0 + 0.25;
    while (z < z1 - 0.2) {
      const wdt = 0.25 + c.r() * 0.25, hgt = 0.4 + c.r() * 0.4;
      S.box(x - 0.03, y - hgt, z, x + 0.03, y, z + wdt, c.pick(cols));
      z += wdt + 0.12 + c.r() * 0.15;
    }
  }
  function sign(c, text, y, zc, w, h, bg, fg) { // biển hiệu treo vuông góc với mặt tiền (có chữ, vẽ riêng bằng canvas)
    const S = c.S;
    S.box(-0.05, y + h / 2 - 0.02, zc - 0.03, 0.02, y + h / 2 + 0.02, zc + 0.03, 0x4b5563);
    c.signs.push({ text, x: -w / 2, y, z: zc, w, h, bg, fg });
  }
  function roofFlat(c, H, col) { // sân thượng có lan can thấp
    const hw = c.hw, S = c.S;
    S.box(-0.08, H, -hw - 0.04, c.D, H + 0.5, -hw + 0.12, col);
    S.box(-0.08, H, hw - 0.12, c.D, H + 0.5, hw + 0.04, col);
    S.box(-0.08, H, -hw - 0.04, 0.12, H + 0.5, hw + 0.04, col);
  }
  function roofTri(c, H, col, rise, ov) { // mái ngói 2 dốc, sống mái song song mặt phố
    const hw = c.hw, S = c.S;
    ov = ov === undefined ? 0.7 : ov;
    S.prism([[-ov, H - 0.12], [c.D / 2, H + rise], [c.D + ov, H - 0.12]], 'z', -hw - 0.15, hw + 0.15, col);
    S.box(c.D / 2 - 0.14, H + rise - 0.06, -hw - 0.2, c.D / 2 + 0.14, H + rise + 0.14, hw + 0.2, shade(col, 0.72));
  }
  function ribRoof(c, x0, y0, x1, y1, thick, col, ribCol, z0, z1) { // mái tôn / ngói dốc 1 chiều có gân
    const S = c.S;
    S.prism([[x0, y0], [x1, y1], [x1, y1 - thick], [x0, y0 - thick]], 'z', z0, z1, col);
    const n = Math.max(4, Math.round((z1 - z0) / 0.34));
    for (let i = 0; i <= n; i++) {
      const z = z0 + ((z1 - z0) * i) / n;
      S.tube([x0, y0 + 0.03, z], [x1, y1 + 0.03, z], 0.05, 0.05, 4, ribCol, true);
    }
  }

  // ======================= 10 KIỂU NHÀ =======================
  const SKINS = [];
  const def = (name, widths, signTexts, fn) => SKINS.push({ name, widths, signTexts, fn });

  // 0. Nhà ống 3-4 tầng sơn kem, ban công trắng, mái ngói đỏ
  def('ongKem', [4.5, 6, 7.5], null, (c) => {
    const { S, w, hw, v } = c;
    const wall = [0xf1e1b5, 0xf5d8a3, 0xf2cfb9][v];
    const roof = [0xb5452e, 0xc5663d, 0x8f4a34][v];
    const floors = v === 2 ? 4 : 3, H = floors * FH;
    body(c, H, wall); plinth(c, 0xb8a98c);
    for (let f = 1; f <= floors; f++) band(c, f * FH, 0xfbf8ef);
    pilasters(c, H, 0xfbf8ef);
    const gw = Math.min(2.6, w - 2.2);
    gate(c, 0, gw, 2.5, 0x1f2937);
    if (w > 5) for (const s of [-1, 1]) win(c, s * (gw / 2 + (hw - gw / 2) / 2), 1.5, 0.8, 1.1, { frame: 0xfbf8ef, bars: true });
    for (let f = 1; f < floors; f++) {
      const y = f * FH + 1.7;
      if (f === 1) {
        balcony(c, FH, -hw + 0.25, hw - 0.25, 0.95, { rail: 0xfbf8ef, slab: 0xfbf8ef });
        win(c, 0, y + 0.1, 1.3, 2.0, { frame: 0xfbf8ef, lit: c.r() < 0.5 });   // cửa ra ban công
        if (w > 5) for (const s of [-1, 1]) win(c, s * (hw - 1.0), y, 0.8, 1.3, { frame: 0xfbf8ef });
      } else winRow(c, y, w > 5 ? 3 : 2, 0.9, 1.35, { frame: 0xfbf8ef });
    }
    acUnit(c, hw - 0.9, H - 0.9);
    roofTri(c, H, roof, 1.9);
    plant(c, -0.5, -hw + 0.55, 1.0, { flower: 0xf472b6 });
    plant(c, -0.5, hw - 0.55, 0.9);
  });

  // 1. Nhà phố kinh doanh: cửa cuốn mở nửa, hàng hóa sáng đèn, biển hiệu, sân thượng có bồn nước
  def('taphoa', [4.5, 6, 7.5, 9], ['TẠP HÓA', 'BÁCH HÓA', 'ĐẠI LÝ', 'TẠP HÓA 24H'], (c) => {
    const { S, G, w, hw, v } = c;
    const wall = [0x9fdcc9, 0xa8c8ee, 0xeee6d2][v];
    const boardCol = [0xdc2626, 0x15803d, 0x1d4ed8][v];
    const GH = 3.7, floors = v === 2 ? 4 : 3;
    const yF = (f) => (f === 0 ? 0 : GH + (f - 1) * FH);
    const H = yF(floors);
    body(c, H, wall); plinth(c, 0x8b8f98);
    for (let f = 1; f <= floors; f++) band(c, yF(f), 0xf4f4f0);
    const z0 = -hw + 0.5, z1 = hw - 0.5;
    shutter(c, z0, z1, 2.7, 0xa9b2bd, true);
    const cols = [0xef4444, 0xfacc15, 0x22c55e, 0x3b82f6, 0xf97316, 0xe879f9];
    const nItems = Math.floor((z1 - z0 - 0.3) / 0.36);
    for (let i = 0; i < nItems; i++) {
      const zz = z0 + 0.25 + i * 0.36;
      for (let r = 0; r < 2; r++) G.box(0.0, 1.0 + r * 0.42, zz, 0.1, 1.32 + r * 0.42, zz + 0.26, cols[(i * 2 + r + v) % cols.length]);
    }
    S.box(-0.33, 0, z0 + 0.2, 0.1, 0.9, z1 - 0.2, 0x8a5a33, true);                 // quầy
    S.box(-0.12, 3.05, z0 - 0.25, 0.05, 3.55, z1 + 0.25, boardCol);                // bảng hiệu phẳng trên cửa
    S.box(-0.14, 3.13, z0 - 0.12, -0.1, 3.47, z1 + 0.12, shade(boardCol, 1.3));
    sign(c, c.pick(SKINS[1].signTexts), 4.5, c.r() < 0.5 ? hw - 0.5 : -hw + 0.5, 1.4, 0.7, 0xfacc15, 0xb91c1c);
    for (let f = 1; f < floors; f++) {
      const y = yF(f) + 1.7;
      winRow(c, y, w > 6 ? 3 : 2, 1.0, 1.4, { frame: 0xf8fafc, sill: 0xe5e7eb });
      if (f === 2) acUnit(c, hw - 0.8, yF(f) + 0.7);
    }
    if (v === 1) { // ban công có chậu cây
      balcony(c, yF(1), -hw + 0.3, hw - 0.3, 0.8, { rail: 0x374151, slab: 0xd6d3d1 });
      for (let z = -hw + 0.8; z < hw - 0.5; z += 1.1) S.ell(-0.55, yF(1) + 0.55, z, 0.32, 0.3, 0.32, 0x3f8f4a, 4, 7);
    }
    roofFlat(c, H, 0xf4f4f0);
    tank(c, 4.2, H, -hw + 1.1);
    if (w > 5) tank(c, 4.6, H, hw - 1.1, 0x2563eb);
    antenna(c, 1.5, H, hw - 0.8, 1.8);
    parkedBike(c, -0.8, hw - 1.1, c.pick([0xdc2626, 0x111827, 0x1d4ed8, 0xe5e7eb]));
    plant(c, -0.55, -hw + 0.45, 0.9);
  });

  // 2. Nhà cấp 4 mái tôn: hiên nhỏ, cửa gỗ, cửa sổ song sắt
  def('capBon', [4.5, 6, 7.5], null, (c) => {
    const { S, w, hw, v } = c;
    const wall = [0xe3b866, 0xb9d9a3, 0xf0ede3][v];
    const roofCol = [0x3f78c4, 0xb9553b, 0x8e9aa8][v];
    const H = 3.0;
    body(c, H, wall); plinth(c, 0xa59a86);
    const ov = c.dp(-hw, hw, 1.1);
    ribRoof(c, -ov, H + 0.05, c.D, H + 1.7, 0.14, roofCol, shade(roofCol, 0.76), -hw - 0.25, hw + 0.25);
    if (ov > 0.5) {
      S.box(-0.9, 0, -hw + 0.2, 0, 0.18, hw - 0.2, 0xb8b2a6, true);                            // bậc hiên
      for (const s of [-1, 1]) S.tube([-ov + 0.15, 0.18, s * (hw - 0.4)], [-ov + 0.15, H - 0.02, s * (hw - 0.4)], 0.09, 0.09, 8, 0xf2efe6);
    }
    door(c, -hw + 1.25, 0.95, 2.05, 0x7c4a2a, { panels: true });
    win(c, hw - 1.15, 1.65, 1.0, 1.2, { frame: 0xf8fafc, bars: true, lit: c.r() < 0.55 });
    if (w > 6) win(c, 0.3, 1.65, 0.9, 1.2, { frame: 0xf8fafc, bars: true });
    plant(c, -0.45, hw - 0.5, 1.0, { flower: 0xfb7185 });
    plant(c, -0.45, -hw + 0.35, 0.8);
    if (ov > 0.5) laundry(c, -ov + 0.2, 2.6, -hw + 0.7, hw - 0.7);
    dish(c, 4.2, H + 1.0, hw - 1.0);
    antenna(c, 2.5, H + 0.7, -hw + 0.8, 1.6);
  });

  // 3. Nhà lồng cọp 4 tầng: lồng sắt trước mỗi tầng, quần áo phơi, cây trong lồng
  def('longCop', [4.5, 6], null, (c) => {
    const { S, w, hw, v } = c;
    const wall = [0xf1b3c4, 0xa6c4ee, 0xe8e19e][v];
    const bars = [0x374151, 0xf8fafc, 0x1f2937][v];
    const GH = 3.4, floors = 4;
    const yF = (f) => (f === 0 ? 0 : GH + (f - 1) * FH);
    const H = yF(floors);
    body(c, H, wall); plinth(c, 0x9aa0aa);
    for (let f = 1; f <= floors; f++) band(c, yF(f), 0xf8fafc);
    gate(c, 0, Math.min(2.4, w - 2), 2.6, 0x1f2937);
    if (w > 5) win(c, -hw + 0.7, 1.6, 0.7, 1.0, { frame: 0xf8fafc, bars: true });
    for (let f = 1; f < floors; f++) {
      const base = yF(f);
      win(c, 0, base + 1.5, w - 1.9 > 2.4 ? 2.0 : 1.4, 1.5, { frame: 0xf8fafc });
      cage(c, base + 0.3, base + 2.6, -hw + 0.3, hw - 0.3, 0.65, bars);
      if ((f + v) % 2 === 0) laundry(c, -0.38, base + 2.45, -hw + 0.55, hw - 0.55);
      else for (let z = -hw + 0.7; z < hw - 0.5; z += 0.9) S.ell(-0.38, base + 0.75, z, 0.24, 0.3, 0.24, 0x3f8f4a, 4, 6);
    }
    roofFlat(c, H, 0xf8fafc);
    S.box(1.5, H, -hw + 0.6, 4.0, H + 2.3, 0.2, wall, true);                    // tum cầu thang
    S.box(1.4, H + 2.3, -hw + 0.5, 4.1, H + 2.45, 0.3, 0xf8fafc);
    tank(c, 5.2, H, hw - 1.0);
    plant(c, -0.5, hw - 0.5, 0.9);
  });

  // 4. Nhà gạch trần chưa tô (v = 2: nhà đang xây tầng trên, có lưới xanh và giàn giáo)
  def('gachTran', [4.5, 6, 7.5], null, (c) => {
    const { S, w, hw, v } = c;
    const brick = [0xb5523a, 0xa8482f, 0xbf5f43][v];
    const floors = v === 1 ? 2 : 3;
    const solid = v === 2 ? 2 : floors;
    const H = floors * FH, Hs = solid * FH;
    body(c, Hs, brick);
    for (let y = 0.25; y < Hs; y += 0.4) S.box(-0.03, y, -hw, 0.0, y + 0.06, hw, 0xcbb7a3);   // mạch vữa
    for (let f = 1; f <= solid; f++) S.box(-0.14, f * FH - 0.1, -hw - 0.06, 0.05, f * FH + 0.12, hw + 0.06, 0xb7b9bd);   // sàn bê tông thò ra
    gate(c, 0, Math.min(2.4, w - 2), 2.4, 0x6b4a2f);
    for (let f = 1; f < solid; f++) winRow(c, f * FH + 1.7, w > 5 ? 3 : 2, 0.95, 1.3, { frame: 0x8a6038, bars: f % 2 === 1, barCol: 0x4b5563 });
    if (v !== 2) {
      for (const [x, z] of [[0.3, -hw + 0.3], [0.3, hw - 0.3], [D - 0.5, 0], [D - 0.5, hw - 0.3]]) { // thép chờ trên mái
        for (let k = 0; k < 3; k++) S.tube([x + k * 0.12, H, z + k * 0.1], [x + k * 0.12, H + 0.9 + c.r() * 0.6, z + k * 0.1], 0.022, 0.022, 4, 0x8a4b1a, true);
      }
      S.box(-0.08, H, -hw, D, H + 0.18, hw, 0xb7b9bd);
      tank(c, 4.0, H + 0.18, hw - 1.0);
    } else {
      const y0 = Hs, y1 = Hs + FH;
      for (const z of [-hw + 0.2, -hw / 3, hw / 3, hw - 0.2]) S.box(-0.05, y0, z - 0.15, 0.2, y1, z + 0.15, 0xaeb1b6);   // cột bê tông
      S.box(-0.08, y1, -hw, D, y1 + 0.25, hw, 0xaeb1b6);                                       // sàn mái
      S.box(-0.28, y0 + 0.25, -hw + 0.1, -0.22, y1 - 0.1, hw - 0.1, 0x2f9e5a);                  // lưới che xanh
      for (const z of [-hw + 0.15, 0, hw - 0.15]) S.tube([-0.7, 0.4, z], [-0.7, y1 + 0.4, z], 0.04, 0.04, 6, 0x9aa3ad, true);  // giàn giáo
      for (const y of [Hs, Hs + FH * 0.5, y1]) S.tube([-0.7, y, -hw + 0.15], [-0.7, y, hw - 0.15], 0.03, 0.03, 4, 0x9aa3ad, true);
      for (let k = 0; k < 4; k++) S.tube([0.3 + k * 0.35, y1 + 0.25, hw - 0.4], [0.3 + k * 0.35, y1 + 1.2, hw - 0.4], 0.022, 0.022, 4, 0x8a4b1a, true);
    }
    // vật liệu xây dựng bên đường
    if (c.ok(hw - 0.7, 0.8)) {
      S.box(-0.75, 0, hw - 1.2, -0.3, 0.38, hw - 0.4, brick, true);
      S.ell(-0.55, 0.12, hw - 0.5 - 1.0, 0.45, 0.3, 0.4, 0xd9c7a0, 3, 7);
    }
    plant(c, -0.45, -hw + 0.35, 0.8);
  });

  // 5. Biệt thự mái Thái: sân vườn có tường rào, cổng sắt, cây, mái chóp (cần nhà rộng)
  def('bietThu', [7.5, 9], null, (c) => {
    const { S, G, w, hw, v } = c;
    const wall = [0xf6efe2, 0xf4d4aa, 0xf2e6a7][v];
    const roofCol = [0x9b3b2b, 0xc2552f, 0x6b4a3a][v];
    const X0 = 2.6, fh = 3.3, H = 2 * fh;
    const zb = hw - 0.5;                                           // nửa bề rộng của thân nhà
    S.box(X0, 0, -zb, c.D, H, zb, wall, true);
    S.plane(0.15, -hw + 0.1, X0, hw - 0.1, 0.03, 0x6aa84f);        // sân cỏ
    // tường rào + cổng
    S.box(-0.1, 0, -hw, 0.15, 0.85, hw, 0xe9e2d4, true);
    for (let z = -hw + 0.2; z < hw - 0.1; z += 0.36) {
      if (Math.abs(z) < 1.25) continue;
      S.box(-0.05, 0.85, z - 0.02, 0.05, 1.7, z + 0.02, 0x2d3340);
    }
    S.box(-0.1, 1.62, -hw, 0.1, 1.72, -1.25, 0x2d3340); S.box(-0.1, 1.62, 1.25, 0.1, 1.72, hw, 0x2d3340);
    for (const s of [-1, 1]) S.box(-0.16, 0, s * 1.35 - 0.2, 0.16, 2.0, s * 1.35 + 0.2, 0xf1ead9, true);   // trụ cổng
    for (let z = -1.15; z <= 1.15; z += 0.23) S.box(-0.06, 0.15, z - 0.03, 0.04, 1.85, z + 0.03, 0x1f2937);
    S.box(-0.08, 0.1, -1.2, 0.06, 0.2, 1.2, 0x1f2937); S.box(-0.08, 1.75, -1.2, 0.06, 1.85, 1.2, 0x1f2937);
    // cây trong sân
    for (const [x, z, r] of [[1.2, -hw * 0.55, 0.85], [1.1, hw * 0.5, 0.7]]) {
      S.tube([x, 0, z], [x, 1.6, z], 0.12, 0.09, 6, 0x6b4a2f);
      S.ell(x, 2.2, z, r, r * 0.9, r, 0x3f8f4a, 5, 8);
      S.ell(x + 0.2, 2.5, z + 0.2, r * 0.6, r * 0.5, r * 0.6, 0x4aa05a, 4, 7);
    }
    // mặt tiền thân nhà (dùng dịch chuyển x để dùng lại các hàm cửa)
    S.ox = X0; G.ox = X0;
    for (let f = 1; f <= 2; f++) S.box(-0.1, f * fh - 0.1, -zb - 0.05, 0.05, f * fh + 0.1, zb + 0.05, 0xfbf8ef);
    door(c, 0, 1.4, 2.5, 0x6b3f22, { panels: true });
    for (const s of [-1, 1]) win(c, s * (zb * 0.62), 1.7, 1.0, 1.5, { frame: 0xfbf8ef, shutters: 0x7a8f6a });
    S.oy = fh;
    for (const s of [-1, 1]) win(c, s * (zb * 0.62), 1.7, 1.0, 1.5, { frame: 0xfbf8ef, shutters: 0x7a8f6a });
    win(c, 0, 1.6, 1.3, 2.0, { frame: 0xfbf8ef });
    S.oy = 0;
    balcony(c, fh, -1.9, 1.9, 0.9, { rail: 0xfbf8ef, slab: 0xf1ead9 });
    for (const s of [-1, 1]) S.tube([-0.8, 0, s * 1.7], [-0.8, fh - 0.1, s * 1.7], 0.11, 0.11, 10, 0xfbf8ef);   // cột hiên tròn
    S.ox = 0; G.ox = 0;
    // mái thái (chóp cụt 4 mặt) + gờ nóc
    const ov = 0.9, top = [X0 + 1.9, -zb * 0.35, c.D - 2.0, zb * 0.35];
    S.frustum([X0 - ov, -zb - ov, c.D + 0.5, zb + ov], top, H - 0.05, H + 2.6, roofCol);
    S.box(top[0] - 0.1, H + 2.5, top[1] - 0.1, top[2] + 0.1, H + 2.72, top[3] + 0.1, shade(roofCol, 0.7));
    S.box(X0 - 0.05, H - 0.06, -zb - 0.05, c.D, H + 0.05, zb + 0.05, 0xfbf8ef);
    plant(c, -0.45, -hw + 0.4, 0.8, { flower: 0xfb7185 });
  });

  // 6. Nhà trọ 4 tầng: hành lang ngoài có lan can màu, nhiều cửa phòng, quần áo phơi, biển "NHÀ TRỌ"
  def('nhaTro', [6, 7.5, 9], ['NHÀ TRỌ', 'PHÒNG TRỌ', 'NHÀ TRỌ'], (c) => {
    const { S, G, w, hw, v } = c;
    const wall = [0xb7dfa3, 0xece7a6, 0xe4e7ec][v];
    const accent = [0x2f7d6d, 0x2563eb, 0xdb2777][v];
    const floors = 4, H = floors * FH;
    body(c, H, wall); plinth(c, 0x8f949c);
    gate(c, -hw + 1.5, 2.3, 2.4, 0x374151);
    door(c, hw - 1.1, 1.0, 2.1, accent, { panels: true });
    win(c, 0.2, 1.7, 0.9, 1.0, { frame: 0xf8fafc, bars: true });
    const doorCols = [0xf59e0b, 0x0ea5e9, 0xa3e635, 0xf472b6, 0xfacc15];
    for (let f = 1; f < floors; f++) {
      balcony(c, f * FH, -hw + 0.1, hw - 0.1, 1.0, { rail: accent, slab: 0xd9dce1 });
      S.oy = f * FH;
      const n = w > 7 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const z = -hw + 0.9 + ((w - 1.8) * i) / (n - 1 || 1);
        if (i % 2 === 0) door(c, z, 0.85, 2.05, doorCols[(i + f + v) % doorCols.length], { frame: 0xf8fafc });
        else win(c, z, 1.5, 0.9, 1.2, { frame: 0xf8fafc });
      }
      S.oy = 0;
      if ((f + v) % 2 === 1) laundry(c, -0.95, f * FH + 1.0, -hw + 0.4, hw - 0.4);
      if (f === 2) acUnit(c, hw - 0.9, f * FH + 2.45);
    }
    roofFlat(c, H, shade(wall, 0.9));
    tank(c, 3.5, H, -hw + 1.0);
    tank(c, 3.8, H, hw - 1.1, 0x2563eb);
    antenna(c, 1.0, H, 0, 2.0);
    sign(c, c.pick(SKINS[6].signTexts), H - 1.3, c.r() < 0.5 ? hw - 0.45 : -hw + 0.45, 1.4, 0.7, 0xfef9c3, 0xb91c1c);
    parkedBike(c, -0.8, 0.4 + (c.r() - 0.5) * 0.6, c.pick([0xe11d48, 0x111827, 0x2563eb]));
    parkedBike(c, -0.8, hw - 1.0, c.pick([0xe5e7eb, 0xf59e0b, 0x111827]));
  });

  // 7. Nhà cổ 2 tầng: mái ngói âm dương sẫm, cửa gỗ đôi, cửa chớp, đèn lồng, rêu phong
  def('nhaCo', [4.5, 6, 7.5], null, (c) => {
    const { S, G, w, hw, v } = c;
    const wall = [0xcaa468, 0xd8b98a, 0xaaa690][v];
    const GH = 3.5, H = GH + 3.0;
    body(c, H, wall); plinth(c, 0x6b5a45);
    S.box(-0.12, GH - 0.1, -hw - 0.06, 0.05, GH + 0.12, hw + 0.06, shade(wall, 0.78));
    pilasters(c, H, shade(wall, 0.85));
    // mái ngói sẫm + gân ngói
    const rise = 2.0;
    roofTri(c, H, 0x5d3c2e, rise, 0.9);
    for (let z = -hw + 0.1; z <= hw + 0.12; z += 0.34) S.tube([-0.9, H - 0.08, z], [c.D / 2, H + rise + 0.02, z], 0.05, 0.05, 4, 0x432a1e, true);
    for (const s of [-1, 1]) S.box(c.D / 2 - 0.2, H + rise, s * (hw + 0.15) - 0.1, c.D / 2 + 0.2, H + rise + 0.35, s * (hw + 0.15) + 0.1, 0x432a1e); // đầu đao
    // hiên ngói che cửa chính
    const dd = c.dp(-hw + 0.5, hw - 0.5, 0.5);
    S.prism([[0, 3.0], [-dd, 2.6], [-dd, 2.5], [0, 2.9]], 'z', -hw + 0.4, hw - 0.4, 0x5d3c2e);
    door(c, 0, w > 5 ? 1.7 : 1.3, 2.35, 0x6b3f22, { panels: true, frame: 0x8a6a4a });
    if (w > 5) for (const s of [-1, 1]) win(c, s * (hw - 0.85), 1.6, 0.6, 1.1, { frame: 0x8a6a4a, bars: true });
    winRow(c, GH + 1.55, w > 5 ? 3 : 2, 0.85, 1.35, { frame: 0x8a6a4a, shutters: 0x4a6b4f, sill: 0x8a6a4a });
    if (c.ok(0, 1.5)) for (const s of [-1, 1]) { // đèn lồng
      S.tube([-0.2, 2.55, s * 0.95], [-0.2, 2.35, s * 0.95], 0.01, 0.01, 4, 0x4b5563, true);
      G.ell(-0.2, 2.15, s * 0.95, 0.15, 0.2, 0.15, 0xef4444, 3, 7);
    }
    for (let k = 0; k < 4; k++) S.box(-0.035, 0.6 + k * 0.5, -hw + c.r() * (w - 1.2), 0.0, 1.0 + k * 0.5, -hw + 0.6 + c.r() * (w - 1.2), shade(wall, 0.62));   // vệt rêu ẩm
    plant(c, -0.5, hw - 0.5, 1.1, { pot: 0x8a5a33 });
    plant(c, -0.5, -hw + 0.5, 0.9, { pot: 0x8a5a33 });
  });

  // 8. Quán cà phê / quán ăn: mái bạt sọc, đèn sáng, ban công cây xanh + dây đèn, biển "CÀ PHÊ"
  def('quanCafe', [4.5, 6, 7.5, 9], ['CÀ PHÊ', 'QUÁN ĂN', 'TRÀ SỮA', 'PHỞ BÒ', 'BÚN CHẢ', 'CHÈ'], (c) => {
    const { S, G, w, hw, v } = c;
    const wall = [0xf5f5f0, 0xe8e0d0, 0xdfe7ee][v];
    const GH = 3.5, floors = v === 2 ? 3 : 2, H = GH + (floors - 1) * FH;
    body(c, H, wall); plinth(c, 0x7c4a2a);
    band(c, GH, 0x7c4a2a);
    const z0 = -hw + 0.4, z1 = hw - 0.4;
    S.box(0.02, 0, z0, 0.12, 2.9, z1, 0x2d2417, true);                              // khung mở tầng trệt
    G.box(0.07, 0.35, z0 + 0.12, 0.12, 2.75, z1 - 0.12, 0xffd58a);                  // ánh đèn trong quán
    S.box(-0.1, 2.85, z0 - 0.1, 0.1, 3.15, z1 + 0.1, 0x7c4a2a);                     // dầm trên
    S.box(-0.3, 0, z0 + 0.3, 0.1, 0.95, z1 - 0.3, 0x8a5a33, true);                  // quầy
    awning(c, z0 - 0.1, z1 + 0.1, GH - 0.1, 1.0, [0xdc2626, 0x0d9488, 0xf59e0b][v], 0xf8fafc);
    S.box(-0.12, GH + 0.25, z0, 0.05, GH + 0.7, z1, 0x7c4a2a);                      // biển gỗ phẳng
    S.box(-0.14, GH + 0.31, z0 + 0.1, -0.1, GH + 0.64, z1 - 0.1, 0xfde68a);
    sign(c, c.pick(SKINS[8].signTexts), GH + 1.25, c.r() < 0.5 ? hw - 0.45 : -hw + 0.45, 1.4, 0.7, 0x7c2d12, 0xfde68a);
    // bàn ghế nhựa ngoài vỉa hè
    for (const z of [-hw * 0.5, hw * 0.5]) if (c.ok(z, 0.6)) {
      S.tube([-0.85, 0.5, z], [-0.85, 0.54, z], 0.28, 0.28, 10, 0xe5e7eb);
      S.tube([-0.85, 0, z], [-0.85, 0.5, z], 0.05, 0.05, 5, 0x9ca3af, true);
      for (const dz of [-0.55, 0.55]) { S.tube([-0.85, 0, z + dz], [-0.85, 0.34, z + dz], 0.15, 0.17, 8, c.pick([0xef4444, 0x2563eb, 0xf59e0b])); }
    }
    // tầng trên: ban công cây xanh + dây đèn
    for (let f = 1; f < floors; f++) {
      const base = GH + (f - 1) * FH;
      balcony(c, base, -hw + 0.15, hw - 0.15, 1.0, { rail: 0x7c4a2a, slab: 0xe7ddc9 });
      S.oy = base;
      win(c, 0, 1.7, w > 5 ? 2.2 : 1.4, 1.6, { frame: 0x7c4a2a, lit: true });
      S.oy = 0;
      for (let z = -hw + 0.55; z < hw - 0.3; z += 0.75) S.ell(-0.85, base + 0.5, z, 0.3, 0.32, 0.3, c.pick([0x3f8f4a, 0x4aa05a, 0x2f7d3d]), 4, 7);
      const n = Math.round(w * 2.2);                                              // dây đèn nhấp nháy
      for (let i = 0; i <= n; i++) {
        const t = i / n, z = -hw + 0.2 + (w - 0.4) * t;
        G.ell(-1.02, base + 2.4 - Math.sin(t * Math.PI * 2 * Math.max(1, Math.round(w / 3))) ** 2 * 0.28, z, 0.06, 0.06, 0.06, c.pick([0xfde68a, 0xfca5a5, 0xfef3c7]), 2, 5);
      }
      S.box(-1.04, base + 2.45, -hw + 0.15, -1.0, base + 2.5, hw - 0.15, 0x374151);
    }
    roofFlat(c, H, 0xe7ddc9);
    tank(c, 4.5, H, hw - 1.1);
  });

  // 9. Nhà tôn ghép nhiều màu: mái tôn dốc, lốp chèn mái, phuy nước, thùng, chảo thu sóng
  def('nhaTon', [4.5, 6, 7.5], null, (c) => {
    const { S, G, w, hw, v } = c;
    const pal = [0x8f9aa6, 0xb85c3a, 0x5b8aa8, 0xc9b458, 0x7a8f6a, 0xa9b0b8];
    const H = 3.0;
    let z = -hw, i = 0;
    while (z < hw - 0.01) {
      const cw = Math.min(0.9 + c.r() * 1.3, hw - z);
      const col = pal[Math.floor(c.r() * pal.length)];
      const hh = H + (c.r() - 0.5) * 0.5;
      const ns = Math.max(1, Math.round(cw / 0.3));
      for (let k = 0; k < ns; k++) {
        const a = z + (cw * k) / ns, b = z + (cw * (k + 1)) / ns;
        S.box(0, 0, a, c.D, hh, b, k % 2 ? shade(col, 0.9) : col, true);
      }
      z += cw; i++;
    }
    for (let y = 0.5; y < H; y += 1.0) S.box(-0.04, y, -hw, 0.0, y + 0.06, hw, 0x59616b);       // đinh/xà gồ ngang
    const rust = [0x9a4a2c, 0x7d8996, 0x2f6fb0][v];
    ribRoof(c, -0.6, H + 0.05, c.D, H + 1.2, 0.12, rust, shade(rust, 0.75), -hw - 0.2, hw + 0.2);
    for (let k = 0; k < Math.floor(w * 0.9); k++) {                                              // lốp, gạch chèn mái
      const x = 0.6 + c.r() * 5, zz = -hw + 0.3 + c.r() * (w - 0.6), y = H + 0.1 + ((x + 0.6) / (c.D + 0.6)) * 1.15;
      if (k % 2) S.tube([x, y, zz], [x, y + 0.22, zz], 0.3, 0.3, 8, 0x15181e); else S.box(x - 0.25, y, zz - 0.18, x + 0.25, y + 0.2, zz + 0.18, 0x8b4a3a);
    }
    door(c, -hw + 1.0, 0.85, 1.9, 0x9a7b55);
    win(c, hw - 1.0, 1.7, 0.9, 1.0, { frame: 0x6b7280, bars: true, lit: c.r() < 0.6, litCol: 0xffc46b });
    if (c.ok(0.2, 0.6)) { // phuy nước + thùng
      S.tube([-0.45, 0, 0.2], [-0.45, 0.95, 0.2], 0.34, 0.34, 10, 0x2563eb);
      S.box(-0.7, 0, 0.8, -0.3, 0.4, 1.3, 0xc9a35a, true);
    }
    dish(c, 4.8, H + 1.2, hw - 0.9);
    antenna(c, 3.0, H + 0.8, -hw + 0.8, 1.8);
    if (v === 2) { // thêm gác lửng nhỏ phía trên, lùi vào sau
      S.box(2.2, H, -hw + 0.4, c.D, H + 2.4, hw - 0.4, pal[(i + 2) % pal.length], true);
      S.box(2.15, H + 2.4, -hw + 0.3, c.D + 0.2, H + 2.55, hw - 0.3, 0x59616b);
      G.box(2.15, H + 1.0, 0.1, 2.2, H + 1.9, 0.9, 0xffc46b);
    }
  });

  // ======================= VẬT LIỆU, GEOMETRY DÙNG CHUNG =======================
  let matL = null, matR = null, matGlow = null;
  function mats() {
    if (matL) return;
    // Không dùng đèn của scene: ánh sáng đã nằm sẵn trong màu đỉnh => 2 dãy nhà sáng như nhau, không bị cháy sáng, rẻ hơn khi vẽ
    matL = new THREE.MeshBasicMaterial({ vertexColors: true });
    matR = matL;
    matGlow = new THREE.MeshBasicMaterial({ vertexColors: true });
  }

  const houseCache = {};
  function houseGeo(skinIdx, v, w, keep) {
    const kq = keep ? [Math.round(keep[0] * 4) / 4, Math.round(keep[1] * 4) / 4] : null;
    const key = skinIdx + '|' + v + '|' + w + '|' + (kq ? kq[0] + ',' + kq[1] : '-');
    let e = houseCache[key];
    if (!e) {
      const c = makeCtx(w, v, hashStr(key), kq);
      SKINS[skinIdx].fn(c);
      if (c.bodyH) sideDecor(c, c.bodyH);
      e = { solid: c.S.build(), glow: c.G.build(), signs: c.signs };
      houseCache[key] = e;
    }
    return e;
  }

  const signGeos = {}, signMats = {};
  function signGeo(w, h) {
    const k = w + 'x' + h;
    return signGeos[k] || (signGeos[k] = new THREE.PlaneGeometry(w, h));
  }
  function signMat(text, bg, fg) { // biển hiệu có chữ: vẽ canvas 1 lần cho mỗi nội dung rồi dùng chung
    const key = text + '|' + bg + '|' + fg;
    if (!signMats[key]) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 256;
      const ctx = canvas.getContext('2d');
      const hex = (h) => '#' + ('000000' + h.toString(16)).slice(-6);
      ctx.fillStyle = hex(bg); ctx.fillRect(0, 0, 512, 256);
      ctx.strokeStyle = hex(fg); ctx.lineWidth = 14; ctx.strokeRect(14, 14, 484, 228);
      let size = 118;
      ctx.font = 'bold ' + size + 'px Arial, sans-serif';
      let m = ctx.measureText(text);
      while (m && m.width > 420 && size > 36) { size -= 6; ctx.font = 'bold ' + size + 'px Arial, sans-serif'; m = ctx.measureText(text); }
      ctx.fillStyle = hex(fg); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 134);
      const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) });
      mat.userData.previewColor = rgb(bg);
      signMats[key] = mat;
    }
    return signMats[key];
  }

  function freeze(o) { // vị trí cố định so với nhóm cha: khỏi tính lại ma trận mỗi khung hình
    if (o.updateMatrix) { o.updateMatrix(); o.matrixAutoUpdate = false; }
    for (const ch of o.children) freeze(ch);
  }

  function houseInstance(skinIdx, v, w, side, zc, keep) {
    mats();
    const e = houseGeo(skinIdx, v, w, keep);
    const g = new THREE.Group();
    if (e.solid) g.add(new THREE.Mesh(e.solid, side > 0 ? matR : matL));
    if (e.glow) g.add(new THREE.Mesh(e.glow, matGlow));
    for (const s of e.signs) {
      const m = new THREE.Mesh(signGeo(s.w, s.h), signMat(s.text, s.bg, s.fg));
      m.position.set(s.x, s.y, s.z);
      if (side < 0) m.rotation.y = Math.PI;   // nhóm bên trái đã quay 180 độ: quay lại để biển luôn hướng về phía camera
      g.add(m);
    }
    g.position.set(side * FACADE_X, SIDEWALK_Y, zc);
    if (side < 0) g.rotation.y = Math.PI;
    freeze(g);
    return g;
  }

  // ---------- hẻm nhánh: khe giữa các căn, cuối hẻm có tường chắn, đèn, thùng rác ----------
  function parkedBikeX(c, x, z, col) {   // xe máy đậu dọc hẻm, đầu xe hướng ra phố
    const S = c.S;
    const wheel = (xx) => { S.tube([xx, 0.3, z - 0.08], [xx, 0.3, z + 0.08], 0.3, 0.3, 10, 0x15181e); S.tube([xx, 0.3, z - 0.1], [xx, 0.3, z + 0.1], 0.12, 0.12, 8, 0xb0b7c0); };
    wheel(x - 0.62); wheel(x + 0.62);
    S.box(x - 0.46, 0.42, z - 0.13, x + 0.42, 0.62, z + 0.13, col);
    S.box(x - 0.1, 0.7, z - 0.12, x + 0.5, 0.82, z + 0.12, 0x1f2937);
    S.box(x - 0.12, 0.4, z - 0.14, x + 0.18, 0.58, z + 0.14, shade(col, 0.8));
    S.box(x - 0.58, 0.95, z - 0.2, x - 0.54, 1.01, z + 0.2, 0x1f2937);
    S.box(x - 0.6, 0.4, z - 0.05, x - 0.56, 0.98, z + 0.05, 0x9aa3ad);
    S.ell(x - 0.66, 1.0, z, 0.06, 0.08, 0.09, 0xfef3c7, 3, 6);
  }
  // Tô điểm 2 bức tường hông của hẻm (là mặt hông của 2 căn kế bên) để không còn mảng tường trống lớn
  function gapDecor(c, w) {
    const S = c.S, G = c.G, hw = w / 2;
    const wide = w > 2;
    const WALLC = [0xd9d2c0, 0xc9d3dc, 0xe0cfc0, 0xcfd8c8];
    for (const s of [-1, 1]) {
      const zw = s * hw, inn = -s;            // inn: hướng đi vào lòng hẻm
      const wallCol = c.pick(WALLC);
      S.box(0.05, 0.4, zw, D, 0.95, zw + inn * 0.05, shade(wallCol, 0.72), true);           // chân tường tối, ẩm
      S.tube([0.2, 2.6, zw + inn * 0.05], [D, 2.9, zw + inn * 0.05], 0.015, 0.015, 4, 0x2d3440, true);   // dây điện chạy dọc tường
    }
    // sân hẻm: nền bê tông có rãnh thoát nước ở giữa
    S.plane(0.0, -hw, D, hw, 0.02, 0x586175);
    S.plane(0.3, -0.1, D, 0.1, 0.03, 0x262c38);
    for (let x = 1.5; x < D; x += 1.5) S.plane(x - 0.02, -hw, x + 0.02, hw, 0.03, 0x39414f);   // mạch giữa các tấm bê tông
    if (wide) {
      // dây phơi quần áo giăng ngang hẻm + dây bóng đèn
      const ly = 2.9;
      S.box(2.8 - 0.015, ly, -hw, 2.8 + 0.015, ly + 0.03, hw, 0x374151);
      let z = -hw + 0.2; const cols = [0x3b82f6, 0xfacc15, 0xf8fafc, 0xec4899, 0x94a3b8, 0xf97316, 0x14b8a6];
      while (z < hw - 0.3) { const wd = 0.28 + c.r() * 0.2, hg = 0.4 + c.r() * 0.35; S.box(2.8 - 0.03, ly - hg, z, 2.8 + 0.03, ly, z + wd, c.pick(cols)); z += wd + 0.1 + c.r() * 0.12; }
      // xe máy đậu dọc tường, chậu cây, thùng carton xếp chồng
      const sb = c.r() < 0.5 ? 1 : -1;
      parkedBikeX(c, 3.9, sb * (hw - 0.45), c.pick([0xb91c1c, 0x1d4ed8, 0x0f172a, 0x6b7280, 0xd97706]));
      if (c.r() < 0.6) parkedBikeX(c, 6.6, -sb * (hw - 0.45), c.pick([0xb91c1c, 0x1d4ed8, 0x0f172a, 0x6b7280, 0xd97706]));
      for (const q of [[1.0, -hw + 0.3], [1.0, hw - 0.3]]) {
        S.tube([q[0], 0.02, q[1]], [q[0], 0.4, q[1]], 0.2, 0.28, 8, 0xb4643c);
        S.ell(q[0], 0.72, q[1], 0.38, 0.36, 0.38, 0x3f8f4a, 4, 8);
      }
      S.box(8.0, 0.02, -hw + 0.1, 8.7, 0.6, -hw + 0.75, 0xb98a4e); S.box(8.1, 0.6, -hw + 0.15, 8.6, 1.05, -hw + 0.7, 0xc89a5c);
    }
  }
  const gapCache = {};
  function gapInstance(w, side, zc) {
    mats();
    let e = gapCache[w];
    if (!e) {
      const c = makeCtx(w, 0, hashStr('gap' + w), null);
      const { S, G } = c;
      S.box(D, 0, -w / 2, D + 0.5, 7.6, w / 2, 0xb9b09f, true);                  // tường cuối hẻm
      gapDecor(c, w);
      S.ox = D; G.ox = D;
      if (w > 2) {
        door(c, 0, 0.9, 2.0, 0x6b4a3a, { panels: true });
        S.tube([-0.9, 0, -w / 2 + 0.5], [-0.9, 0.85, -w / 2 + 0.5], 0.3, 0.3, 8, 0x2f855a);      // thùng rác
        S.tube([-0.9, 0.85, -w / 2 + 0.5], [-0.9, 0.95, -w / 2 + 0.5], 0.34, 0.34, 8, 0x276749);
      }
      S.tube([-0.12, 3.2, 0.0], [-0.12, 3.5, 0.0], 0.03, 0.03, 4, 0x4b5563, true);
      G.ell(-0.18, 3.0, 0, 0.16, 0.2, 0.16, 0xffe2a0, 3, 7);                      // bóng đèn đầu hẻm
      const wi = w > 2 ? 0.55 : 0.4;                                              // ô cửa sổ sáng đèn trên tường cuối hẻm
      G.box(-0.08, 5.2, -wi, -0.04, 6.2, wi, 0xffd98a);
      S.ox = 0; G.ox = 0;
      e = { solid: S.build(), glow: G.build() };
      gapCache[w] = e;
    }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(e.solid, side > 0 ? matR : matL));
    g.add(new THREE.Mesh(e.glow, matGlow));
    g.position.set(side * FACADE_X, SIDEWALK_Y, zc);
    if (side < 0) g.rotation.y = Math.PI;
    freeze(g);
    return g;
  }

  // ---------- bố cục 1 dãy nhà trong 1 hàng (18 đơn vị) ----------
  let PLANS = null;
  function buildPlans() {
    PLANS = [];
    const parts = [{ t: 'h', w: 4.5 }, { t: 'h', w: 6 }, { t: 'h', w: 7.5 }, { t: 'h', w: 9 }, { t: 'g', w: 3 }];
    const ZONE = 1.4;   // con chó (z = 0) luôn đứng trước 1 căn nhà phủ kín đoạn [-1.4, 1.4]
    for (const total of [15, 13.5, 12]) {
      const comps = [];
      const rec = (items, pos) => {
        if (Math.abs(pos - total) < 1e-6) { comps.push(items.slice()); return; }
        if (pos > total) return;
        for (const it of parts) {
          if (it.t === 'g') {
            const last = items[items.length - 1];
            if ((last && last.t === 'g') || items.filter(x => x.t === 'g').length >= 2) continue;   // không 2 khe liền nhau, tối đa 2 khe
          }
          items.push(it); rec(items, pos + it.w); items.pop();
        }
      };
      rec([], 0);
      const ends = total === 15 ? [[1.5, 1.5]] : total === 13.5 ? [[1.5, 3], [3, 1.5]] : [[3, 3]];
      for (const [e0, e1] of ends) {
        for (const comp of comps) {
          if (comp.every(x => x.t === 'g')) continue;
          let z = -9 + e0, ok = true;
          const items = comp.map(it => { const o = { t: it.t, w: it.w, z0: z }; z += it.w; return o; });
          for (const it of items) {
            const a = it.z0, b = it.z0 + it.w;
            if (it.t === 'g') { if (!(b <= -ZONE || a >= ZONE)) ok = false; }
            else if (a < ZONE && b > -ZONE) { if (!(a <= -ZONE && b >= ZONE)) ok = false; }
          }
          if (ok) PLANS.push({ e0, e1, items });
        }
      }
    }
  }
  function pickSkin(w, last) {
    const cand = [];
    SKINS.forEach((s, i) => { if (i !== last && s.widths.indexOf(w) >= 0) cand.push(i); });
    return cand[Math.floor(Math.random() * cand.length)];
  }

  // ---------- cột điện, dây điện, đèn đường ----------
  let furn = null;
  function furniture() {
    if (furn) return furn;
    const S = new MB(0.9), G = new MB();
    const POLE = 0x9aa1ab, ARM = 0x6b7280, WIRE = 0x606a78;
    const wire = (a, b, sag, segs, r, col) => {
      let prev = a;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
        S.tube(prev, p, r, r, 4, col, true); prev = p;
      }
    };
    const PZ = ROW_LEN / 2;      // cột nằm ở mép hàng, đúng giữa khe giữa 2 dãy nhà
    for (const s of [-1, 1]) {
      const px = s * 6.5;
      S.tube([px, SIDEWALK_Y, PZ], [px, 9.3, PZ], 0.16, 0.09, 8, POLE);
      S.box(px - 1.0, 8.4, PZ - 0.06, px + 1.0, 8.55, PZ + 0.06, ARM);
      S.box(px - 0.75, 7.6, PZ - 0.06, px + 0.75, 7.72, PZ + 0.06, ARM);
      for (const dx of [-0.9, -0.3, 0.3, 0.9]) S.tube([px + dx, 8.55, PZ], [px + dx, 8.8, PZ], 0.05, 0.035, 6, 0xd6d3d1);
      for (const dx of [-0.65, 0, 0.65]) S.tube([px + dx, 7.72, PZ], [px + dx, 7.92, PZ], 0.045, 0.03, 6, 0xd6d3d1);
      if (s < 0) { // đèn đường vươn ra giữa ngõ
        S.tube([px, 7.0, PZ], [px + 1.7, 7.75, PZ], 0.05, 0.05, 5, ARM, true);
        S.box(px + 1.45, 7.62, PZ - 0.16, px + 2.0, 7.78, PZ + 0.16, 0x4b5563);
        G.ell(px + 1.75, 7.55, PZ, 0.24, 0.1, 0.16, 0xfff1b8, 3, 8);
      } else { // biến thế + hộp công tơ
        S.tube([px - 0.55, 5.9, PZ], [px - 0.55, 6.9, PZ], 0.3, 0.3, 10, 0x7e8c80);
        S.tube([px - 0.55, 6.9, PZ], [px - 0.55, 7.0, PZ], 0.12, 0.12, 8, 0x4b5563);
        S.box(px - 0.45, 6.0, PZ - 0.05, px - 0.1, 6.8, PZ + 0.05, 0x6b7280);
        S.box(px + 0.1, 3.0, PZ - 0.18, px + 0.46, 3.7, PZ + 0.18, 0x7e8c80);
      }
      // dây dọc ngõ tới cột của hàng kế tiếp
      for (const dx of [-0.9, -0.3, 0.3, 0.9]) wire([px + dx, 8.62, PZ], [px + dx, 8.62, PZ - ROW_LEN], 0.5, 9, 0.013, WIRE);
      for (const dx of [-0.65, 0, 0.65]) wire([px + dx, 7.98, PZ], [px + dx, 7.98, PZ - ROW_LEN], 0.42, 9, 0.012, WIRE);
      // dây câu vào nhà
      for (const k of [-1, 1]) wire([px, 7.3, PZ], [s * FACADE_X, 5.8 + k * 0.4, PZ + k * 1.6], 0.2, 4, 0.011, WIRE);
    }
    // dây giăng ngang ngõ + dây chéo sang cột hàng kế
    wire([-6.2, 8.62, PZ], [6.2, 8.62, PZ], 0.75, 12, 0.013, WIRE);
    wire([-6.8, 7.98, PZ], [6.8, 7.98, PZ], 0.6, 12, 0.012, WIRE);
    wire([-5.6, 8.62, PZ], [5.6, 8.62, PZ - ROW_LEN], 1.0, 14, 0.012, WIRE);
    furn = { solid: S.build(), glow: G.build() };
    return furn;
  }

  // ---------- mặt đường: khe, rãnh, nắp cống, vá đường, vũng nước, gạch vỉa hè (cuộn cùng hàng) ----------
  const decorCache = {};
  const ROAD_Y = 0.03;
  function roadDecor(variant) {
    if (decorCache[variant]) return decorCache[variant];
    const S = new MB(1.0), G = new MB();
    const r = rngFrom(4242 + variant * 97);
    // gạch vỉa hè: mạch vữa ngang + gờ lề
    for (const s of [-1, 1]) {
      for (let z = -ROW_LEN / 2; z < ROW_LEN / 2; z += 1.5) S.box(Math.min(s * 5.02, s * 6.98), 0.4, z - 0.02, Math.max(s * 5.02, s * 6.98), 0.408, z + 0.02, 0x2c3646);
      S.box(Math.min(s * 5.0, s * 5.18), 0.4, -ROW_LEN / 2, Math.max(s * 5.0, s * 5.18), 0.41, ROW_LEN / 2, 0x6f7785);   // gờ vỉa
      // rãnh thoát nước ven đường: ô lưới sắt
      for (let k = 0; k < 3; k++) {
        const z = -ROW_LEN / 2 + 2.2 + k * 6 + r() * 1.5;
        S.box(Math.min(s * 4.15, s * 4.85), ROAD_Y, z - 0.3, Math.max(s * 4.15, s * 4.85), ROAD_Y + 0.012, z + 0.3, 0x2b2f36);
        for (let q = -0.22; q <= 0.23; q += 0.11) S.box(Math.min(s * 4.2, s * 4.8), ROAD_Y + 0.012, z + q - 0.015, Math.max(s * 4.2, s * 4.8), ROAD_Y + 0.02, z + q + 0.015, 0x5b6370);
      }
    }
    // mảng vá đường, nắp cống, vũng nước
    const px = (r() - 0.5) * 5, pz = -5 + r() * 10;
    S.plane(px - 0.9, pz - 1.3, px + 0.9, pz + 1.3, ROAD_Y, 0x262f40);
    const mx = (r() - 0.5) * 5, mz = -6 + r() * 12;
    S.disc(mx, mz, 0.5, ROAD_Y + 0.004, 0x151a24, 14);
    S.disc(mx, mz, 0.36, ROAD_Y + 0.008, 0x252c38, 12);
    const wx = (r() - 0.5) * 4.5, wz = -7 + r() * 14;
    G.ell(wx, ROAD_Y + 0.004, wz, 1.2, 0.006, 0.7 + r() * 0.5, 0x2a3850, 3, 12);
    for (let k = 0; k < 3; k++) { // vết nứt
      const cx = (r() - 0.5) * 6, cz = -8 + r() * 16, a = r() * Math.PI, l = 0.8 + r() * 1.2;
      S.tube([cx - Math.cos(a) * l, ROAD_Y + 0.006, cz - Math.sin(a) * l], [cx + Math.cos(a) * l, ROAD_Y + 0.006, cz + Math.sin(a) * l], 0.02, 0.02, 4, 0x0e121a, true);
    }
    decorCache[variant] = { solid: S.build(), glow: G.build() };
    return decorCache[variant];
  }

  function createRowScenery() {
    mats();
    if (!PLANS) buildPlans();
    const g = new THREE.Group();
    for (const side of [-1, 1]) {
      const plan = PLANS[Math.floor(Math.random() * PLANS.length)];
      let last = -1;
      for (const it of plan.items) {
        const zc = it.z0 + it.w / 2;
        if (it.t === 'h') {
          const skin = pickSkin(it.w, last); last = skin;
          const v = Math.floor(Math.random() * 3);
          let keep = null;
          if (it.z0 < DOG_ZONE && it.z0 + it.w > -DOG_ZONE) keep = side > 0 ? [-DOG_ZONE - zc, DOG_ZONE - zc] : [zc - DOG_ZONE, zc + DOG_ZONE];
          g.add(houseInstance(skin, v, it.w, side, zc, keep));
        } else g.add(gapInstance(it.w, side, zc));
      }
      g.add(gapInstance(plan.e0, side, -ROW_LEN / 2 + plan.e0 / 2));
      g.add(gapInstance(plan.e1, side, ROW_LEN / 2 - plan.e1 / 2));
    }
    const f = furniture();
    g.add(new THREE.Mesh(f.solid, matL));
    if (f.glow) g.add(new THREE.Mesh(f.glow, matGlow));
    const d = roadDecor(Math.floor(Math.random() * 4));
    g.add(new THREE.Mesh(d.solid, matL));
    if (d.glow) g.add(new THREE.Mesh(d.glow, matGlow));
    for (const ch of g.children) freeze(ch);   // các khối con đứng yên so với hàng; chính hàng thì di chuyển mỗi khung hình
    return g;
  }

  return { SKINS, createRowScenery, houseInstance, gapInstance, furniture, roadDecor, MB, FACADE_X, SIDEWALK_Y, ROW_LEN, DOG_ZONE, mats, buildPlans, get PLANS() { if (!PLANS) buildPlans(); return PLANS; } };
})();

// ======== HẾT NGÕ XÓM ========

// Độ cao chân chó theo vị trí ngang: lòng đường (|x| < 5) cao 0, vỉa hè cao 0.4 (gốc model chó thấp hơn chân 0.2)
function dogGroundY(x) {
  const t = Math.max(0, Math.min(1, (Math.abs(x) - 4.85) / 0.3));
  return 0.4 * t - 0.2;
}
// Chó bỏ chạy dừng chạy ngang ở mép đường (chạy dọc ngõ), không đâm vào tường nhà / vỉa hè
const ESCAPE_LIMIT_X = 4.4;


const dogRingGeo = new THREE.RingGeometry(0.8, 1.1, 24);
const dogRingMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide });

function createDogWithLabel(labelText) {
  const skin = DOG_SKIN_NAMES[Math.floor(Math.random() * DOG_SKIN_NAMES.length)];
  const dog = createDogModel(skin);
  dog.userData.phase = Math.random() * Math.PI * 2; // lệch pha để các chú chó không bước đồng loạt

  const ring = new THREE.Mesh(dogRingGeo, dogRingMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.22; // sát mặt vỉa hè dưới chân chó
  ring.name = 'groundRing';
  dog.add(ring);

  const labelSprite = createLabelSprite(labelText);
  labelSprite.position.set(0, skin === 'chocao' ? 2.6 : 2.35, 0);
  dog.add(labelSprite);
  dog.userData.labelSprite = labelSprite;

  return dog;
}

let houseRows = [];
let escapingDogs = [];

function spawnRow(zPos) {
  const rowGroup = new THREE.Group();
  rowGroup.position.z = zPos;

  // Hai dãy nhà 2 bên ngõ (mỗi dãy chọn ngẫu nhiên kiểu bố trí + skin từng căn), cột điện, dây điện, mặt đường
  rowGroup.add(Alley.createRowScenery());

  const activeLabels = houseRows
    .filter(r => !r.targeted && r.label !== null)
    .map(r => r.label);
  // Con chó đang bị xích vẫn đang "có mặt": không sinh thêm bản sao mang cùng số.
  if (hookedDogData && hookedDogData.label !== null) activeLabels.push(hookedDogData.label);
  const assignedLabel = pickRandomItem(activeLabels);
  const dogSide = Math.random() < 0.5 ? 'left' : 'right';

  let dog = null;
  if (assignedLabel !== null) {
    dog = createDogWithLabel(assignedLabel);
    if (dogSide === 'left') {
      dog.position.set(-5.8, 0.2, 0);
    } else {
      dog.position.set(5.8, 0.2, 0);
      dog.rotation.y = Math.PI;
    }
    rowGroup.add(dog);
  }

  scene.add(rowGroup);
  return {
    group: rowGroup,
    dog,
    dogSide,
    label: assignedLabel,
    targeted: false
  };
}


// Đổi số trên 1 con chó đang đứng trước nhà (giữ nguyên con chó, chỉ thay bảng số).
function relabelDog(row, newLabel) {
  const dog = row.dog;
  const oldSprite = dog.userData.labelSprite;
  const y = oldSprite ? oldSprite.position.y : 2.35;
  if (oldSprite) {
    dog.remove(oldSprite);
    if (oldSprite.material.map) oldSprite.material.map.dispose();
    oldSprite.material.dispose();
  }
  const sprite = createLabelSprite(newLabel);
  sprite.position.set(0, y, 0);
  dog.add(sprite);
  dog.userData.labelSprite = sprite;
  row.label = newLabel;
}

// "No repeat": số đã bốc rồi thì không còn con chó nào trên đường mang số đó nữa.
// Gọi sau mỗi lần bốc được và khi bật lại ô "no repeat" giữa chừng.
function refreshStaleDogs() {
  if (!noRepeatChk.checked || getAvailableItems().length === 0) return;
  houseRows.forEach(row => {
    if (!row.dog || row.targeted || !pickedItems.includes(row.label)) return;
    const shown = houseRows
      .filter(r => r !== row && r.dog && !r.targeted)
      .map(r => r.label);
    if (hookedDogData) shown.push(hookedDogData.label);
    const newLabel = pickRandomItem(shown);
    if (newLabel !== null) relabelDog(row, newLabel);
  });
}

function resetAll() {
  customSFX.stop();
  parseMasterItems();

  houseRows.forEach(r => scene.remove(r.group));
  houseRows = [];
  escapingDogs.forEach(e => scene.remove(e.dog));
  escapingDogs = [];

  if (hookedDogData && hookedDogData.dogMesh) {
    exciter.remove(hookedDogData.dogMesh);
  }

  hookedDogData = null;
  targetRowForHunt = null;
  pickedItems = [];
  lastHuntFailed = false;
  cancelDesignated();
  revalidateDesignatedQueue();
  historyListEl.innerHTML = '';
  botState = 'IDLE';
  poleTool.visible = false;
  poleTool.rotation.set(0, 0, 0);
  bikeModel.poseArms(null);
  resultPopup.style.display = 'none';
  spinBtn.disabled = false;
  spinBtn.innerText = 'START';
  exciter.position.x = 0;
  updateStatsUI();

  for (let i = 0; i < TOTAL_ROWS; i++) {
    houseRows.push(spawnRow(-15 - i * ROW_SPACING));
  }
}

// ======== SỐ CHỈ ĐỊNH: danh sách số cần bắt; bấm START mới tạo ra & bắt từng số trên đường ========
const designatedRingMat = new THREE.MeshBasicMaterial({ color: 0xeab308, side: THREE.DoubleSide });

function setTargetMsg(text, kind) {
  if (!targetMsgEl) return;
  targetMsgEl.innerText = text;
  targetMsgEl.className = kind ? 'msg ' + kind : 'msg';
}

function showCancelBtn(show) {
  if (targetCancelBtn) targetCancelBtn.style.display = show ? '' : 'none';
}

// Tìm số trong list đang áp dụng: khớp đúng trước, rồi khớp không phân biệt hoa/thường
function findMasterItem(text) {
  const exact = masterItems.find(item => item === text);
  if (exact !== undefined) return exact;
  const lower = text.toLowerCase();
  const loose = masterItems.find(item => item.toLowerCase() === lower);
  return loose !== undefined ? loose : null;
}

// Tô vòng vàng dưới chân con chó chỉ định (row = null: bỏ tô hết)
function markDesignatedDog(row) {
  houseRows.forEach(r => {
    if (!r.dog) return;
    const ring = r.dog.getObjectByName('groundRing');
    if (ring) ring.material = (r === row) ? designatedRingMat : dogRingMat;
  });
}

// Con chó "mọc" ra: phóng từ 0 lên đủ cỡ (animate() chạy hiệu ứng theo userData.spawnT)
function popInDog(dog) {
  dog.userData.spawnT = 0;
  dog.scale.set(0.01, 0.01, 0.01);
}

// Chọn con chó cho lượt săn chỉ định. Trả về false nếu không chọn được (khi đó chạy như lượt thường).
function selectDesignatedRow() {
  const label = designated.label;
  const ahead = houseRows.filter(r => r.dog && !r.targeted && r.group.position.z < -4);
  let row = null;

  // 1) Trên đường đã có con mang đúng số và không quá xa → bắt luôn con gần xe nhất
  ahead.forEach(r => {
    const z = r.group.position.z;
    if (r.label === label && z >= -45 && (!row || z > row.group.position.z)) row = r;
  });

  // 2) Chưa có → "tạo ra": đổi số con chó gần xe nhất nhưng còn ở xa (z < -22) để thấy nó mọc ra phía trước
  if (!row) {
    ahead.forEach(r => {
      const z = r.group.position.z;
      if (z < -22 && (!row || z > row.group.position.z)) row = r;
    });
    if (!row) { // (hiếm) không hàng nào đủ xa → lấy hàng xa nhất còn lại
      ahead.forEach(r => { if (!row || r.group.position.z < row.group.position.z) row = r; });
    }
    if (!row) return false;
    relabelDog(row, label);
    popInDog(row.dog);
  }

  targetRowForHunt = row;
  markDesignatedDog(row);
  return true;
}

// ---- Danh sách chỉ định ----
// Vẽ lại các "chip" số trong danh sách (chip đầu tiên là số sẽ được bắt ở lần bấm START kế tiếp)
function renderDesignatedList() {
  if (targetClearBtn) targetClearBtn.style.display = designatedQueue.length ? '' : 'none';
  if (!targetListEl) return;
  targetListEl.innerHTML = '';
  designatedQueue.forEach((label, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.innerText = label;
    chip.title = 'Bỏ số ' + label + ' khỏi danh sách';
    chip.addEventListener('click', () => removeDesignatedAt(i));
    targetListEl.appendChild(chip);
  });
}

// Rút gọn danh sách dài khi đưa vào thông báo: "a, b, c, d, e, f, g, h (+12)"
function listText(arr) {
  return arr.length <= 8 ? arr.join(', ') : arr.slice(0, 8).join(', ') + ' (+' + (arr.length - 8) + ')';
}

// Bấm "thêm" (hoặc Enter trong ô nhập): thêm số vào danh sách. CHƯA săn — bấm START mới bắt.
// Nhập nhiều số cùng lúc bằng dấu phẩy: "7, 12, 25".
function addDesignated() {
  const raw = targetInputEl.value.trim();
  if (raw === '') { setTargetMsg('Nhập số (hoặc tên) cần bắt.', 'err'); return; }

  // Cả chuỗi khớp 1 mục trong list thì lấy nguyên (tên có thể có dấu phẩy); không thì tách theo , ;
  const parts = findMasterItem(raw) !== null ? [raw] : raw.split(/[,;]+/).map(t => t.trim()).filter(t => t !== '');
  if (parts.length === 0) { setTargetMsg('Nhập số (hoặc tên) cần bắt.', 'err'); return; }
  const added = [], missing = [], picked = [], dup = [];
  let full = false;
  parts.forEach(part => {
    const label = findMasterItem(part);
    if (label === null) { missing.push(part); return; }
    if (noRepeatChk.checked && pickedItems.includes(label)) { picked.push(label); return; }
    if (noRepeatChk.checked && (designatedQueue.includes(label) || (designated && designated.label === label))) { dup.push(label); return; }
    if (designatedQueue.length >= DESIGNATED_MAX) { full = true; return; }
    designatedQueue.push(label);
    added.push(label);
  });
  renderDesignatedList();

  const problems = [];
  if (missing.length) problems.push('Không có trong list: ' + listText(missing) + ' (đã bấm aplly chưa?).');
  if (picked.length) problems.push('Đã bốc rồi (no repeat đang bật): ' + listText(picked) + '.');
  if (dup.length) problems.push('Đã có trong danh sách: ' + listText(dup) + '.');
  if (full) problems.push('Danh sách đầy (tối đa ' + DESIGNATED_MAX + ' số).');
  let text = '';
  if (added.length === 1) text = 'Đã thêm số ' + added[0] + ' (thứ ' + designatedQueue.length + ' trong danh sách). Bấm START để bắt.';
  else if (added.length > 1) text = 'Đã thêm ' + added.length + ' số: ' + listText(added) + '. Bấm START để bắt lần lượt.';
  setTargetMsg((text + ' ' + problems.join(' ')).trim(), added.length === 0 ? 'err' : (problems.length ? '' : 'ok'));

  // thêm trọn vẹn thì xoá ô nhập để gõ tiếp; còn phần chưa hợp lệ thì để lại cho người dùng sửa
  targetInputEl.value = (missing.concat(picked, dup)).join(', ');
}

function removeDesignatedAt(i) {
  if (i < 0 || i >= designatedQueue.length) return;
  const label = designatedQueue.splice(i, 1)[0];
  renderDesignatedList();
  setTargetMsg('Đã bỏ số ' + label + ' khỏi danh sách' + (designatedQueue.length ? ' (còn ' + designatedQueue.length + ' số).' : ' — danh sách trống.'), '');
}

function clearDesignatedQueue() {
  const n = designatedQueue.length;
  designatedQueue = [];
  renderDesignatedList();
  setTargetMsg(n ? 'Đã xoá ' + n + ' số khỏi danh sách.' : '', '');
}

// Sau "restart" / "aplly": giữ lại các số còn nằm trong list đang áp dụng, bỏ số không còn
function revalidateDesignatedQueue() {
  const kept = [];
  designatedQueue.forEach(l => { const m = findMasterItem(l); if (m !== null) kept.push(m); });
  designatedQueue = kept;
  renderDesignatedList();
}

// "No repeat" đang bật: bỏ khỏi danh sách số đã bốc rồi và số trùng nhau (gọi khi bật "no repeat" và sau mỗi lần bắt được)
function pruneDesignatedQueue(quiet) {
  const seen = new Set();
  if (designated) seen.add(designated.label);
  const removed = [];
  designatedQueue = designatedQueue.filter(l => {
    if (pickedItems.includes(l) || seen.has(l)) { removed.push(l); return false; }
    seen.add(l);
    return true;
  });
  if (removed.length) {
    renderDesignatedList();
    if (!quiet) setTargetMsg('Đã bỏ khỏi danh sách: ' + listText(removed) + ' (đã bốc rồi hoặc trùng, no repeat đang bật).', '');
  }
}

// Bấm START: nếu đang không săn số chỉ định nào và danh sách còn số → lấy số đầu danh sách làm mục tiêu của lượt này
function activateNextDesignated() {
  if (designated || designatedQueue.length === 0) return;
  const skipped = [];
  let label = null;
  while (label === null && designatedQueue.length > 0) {
    const l = designatedQueue.shift();
    if (noRepeatChk.checked && pickedItems.includes(l)) skipped.push(l); else label = l;
  }
  renderDesignatedList();
  const note = skipped.length ? 'Bỏ qua số ' + listText(skipped) + ' (đã bốc rồi). ' : '';
  if (label === null) {
    if (note) setTargetMsg(note + 'Danh sách hết số hợp lệ — săn ngẫu nhiên.', '');
    return;
  }
  designated = { label: label };
  showCancelBtn(true);
  setTargetMsg(note + 'Đang đi bắt số ' + label + '…' + (designatedQueue.length ? ' (còn ' + designatedQueue.length + ' số chờ)' : ''), '');
}

function cancelDesignated(msg) {
  designated = null;
  markDesignatedDog(null);
  showCancelBtn(false);
  setTargetMsg(msg || '', '');
}

function selectNextTargetRow() {
  if (designated && selectDesignatedRow()) return;
  const validRows = houseRows.filter(
    r => r.label !== null && !r.targeted && r.group.position.z < -4
  );
  if (validRows.length > 0) {
    const idx = Math.floor(Math.random() * Math.min(3, validRows.length));
    targetRowForHunt = validRows[idx];
  } else {
    targetRowForHunt = houseRows.find(r => r.label !== null && !r.targeted) || houseRows[0];
  }
}

function startBotHunt() {
  if (introActive) return;
  if (botState !== 'IDLE') return;
  if (getAvailableItems().length === 0) {
    alert(' RESTART ".');
    return;
  }

  botState = 'SEARCHING';
  spinBtn.disabled = true;
  spinBtn.innerText = 'Đang tìm đối tượng ';
  activateNextDesignated();
  selectNextTargetRow();
}

function hookDogOntoLasso(row) {
  row.targeted = true;
  botState = 'DRAGGING';
  huntStartTime = Date.now();
  huntDuration = HUNT_DURATION / settings.pullSpeed;
  const sureCatch = !!(designated && settings.sureCatch && row.label === designated.label);
  isHuntSuccessful = sureCatch || Math.random() < huntSuccessChance();

  customSFX.start();

  const sideSign = row.dogSide === 'left' ? -1 : 1;
  exciter.position.x = sideSign * 2.2;

  const initialDist = 3.0;
  updateLassoDistance(initialDist);
  poleTool.visible = true;
  poleTool.rotation.set(0, row.dogSide === 'left' ? 0 : Math.PI, 0);
  bikeModel.poseArms(row.dogSide);

  const lockedLabel = row.label;
  const lockedSide = row.dogSide;
  let lockedDogMesh = null;

  if (row.dog) {
    lockedDogMesh = row.dog;
    row.group.remove(lockedDogMesh);
    row.dog = null;

    const groundRing = lockedDogMesh.getObjectByName('groundRing');
    if (groundRing) groundRing.visible = false;

    lockedDogMesh.position.set(sideSign * initialDist, 0.2, 0.4);
    lockedDogMesh.rotation.y = Math.PI / 2;
    lockedDogMesh.scale.set(1, 1, 1);
    lockedDogMesh.userData.spawnT = 1;
    exciter.add(lockedDogMesh);
  }

  hookedDogData = {
    dogMesh: lockedDogMesh,
    label: lockedLabel,
    dogSide: lockedSide
  };
}

function continueAutoOrIdle() {
  if (getAvailableItems().length > 0) {
    botState = 'SEARCHING';
    selectNextTargetRow();
  } else {
    botState = 'IDLE';
    spinBtn.disabled = false;
    spinBtn.innerText = ' START ';
  }
}

function finalizeHunt() {
  customSFX.stop();
  poleTool.visible = false;
  poleTool.rotation.set(0, 0, 0);
  bikeModel.poseArms(null);

  if (!hookedDogData) {
    continueAutoOrIdle();
    return;
  }

  const caughtLabel = hookedDogData.label;

  if (isHuntSuccessful) {
    botState = 'RESULT';
    if (hookedDogData.dogMesh) {
      exciter.remove(hookedDogData.dogMesh);
    }
    hookedDogData = null;
    targetRowForHunt = null;

    pickedItems.push(caughtLabel);
    addHistoryBall(caughtLabel);

    lastHuntFailed = false;
    if (noRepeatChk.checked) pruneDesignatedQueue(true);   // số vừa bắt được (bằng lượt nào cũng vậy) không còn nằm chờ trong danh sách
    if (designated && designated.label === caughtLabel) {
      designated = null;
      showCancelBtn(false);
      setTargetMsg('Đã bắt được số ' + caughtLabel + '.' + (designatedQueue.length ? ' Danh sách còn ' + designatedQueue.length + ' số — bấm START để bắt tiếp.' : ''), 'ok');
    }
    updateStatsUI();
    refreshStaleDogs();

    popupNumberEl.innerText = caughtLabel;
    resultPopup.style.display = 'block';
  } else {
    botState = 'SLIPPING_AWAY';
    huntStartTime = Date.now();

    if (hookedDogData.dogMesh) {
      const worldPos = new THREE.Vector3();
      hookedDogData.dogMesh.getWorldPosition(worldPos);
      exciter.remove(hookedDogData.dogMesh);

      hookedDogData.dogMesh.position.copy(worldPos);
      scene.add(hookedDogData.dogMesh);

      slipStartPos.copy(worldPos);

      const evadeDir = hookedDogData.dogSide === 'left' ? 1 : -1;
      const distanceBack = 9.0;

      slipTargetPos.set(
        worldPos.x + evadeDir * distanceBack * Math.sin(Math.PI / 4),
        0.2,
        worldPos.z + distanceBack * Math.cos(Math.PI / 4)
      );

      escapingDogs.push({
        dog: hookedDogData.dogMesh,
        dirX: evadeDir
      });
    }

    hookedDogData = null;
    lastHuntFailed = true;
    if (designated && designated.label === caughtLabel) {
      setTargetMsg('Số ' + caughtLabel + ' chạy mất — đang đuổi lại…', '');
    }
    updateStatsUI();
  }
}

function closePopup() {
  if (botState !== 'RESULT') return;
  resultPopup.style.display = 'none';
  botState = 'IDLE';
  spinBtn.disabled = false;
  spinBtn.innerText = 'START';
}

// ---- Khung bên trái: 2 tab (list / thông số) + các thông số săn ----
// Thu nhỏ / mở rộng cả khung (chỉ còn hàng tab khi thu nhỏ); nhớ lại lần mở sau.
const PANEL_KEY = 'bocso-khung-trai-v1';
let panelCollapsed = false;

function setPanelCollapsed(collapsed, save) {
  panelCollapsed = !!collapsed;
  if (panelEl) {
    const cls = String(panelEl.className || '').split(/\s+/).filter(c => c && c !== 'collapsed');
    if (panelCollapsed) cls.push('collapsed');
    panelEl.className = cls.join(' ');
  }
  if (panelToggleBtn) panelToggleBtn.title = panelCollapsed ? 'Mở rộng khung' : 'Thu nhỏ khung';
  if (save) {
    try { window.localStorage.setItem(PANEL_KEY, panelCollapsed ? '1' : '0'); } catch (err) { /* bỏ qua */ }
  }
}

function showTab(name) {
  const isSettings = name === 'settings';
  tabListEl.style.display = isSettings ? 'none' : '';
  tabSettingsEl.style.display = isSettings ? '' : 'none';
  tabListBtn.className = isSettings ? 'tab' : 'tab active';
  tabSettingsBtn.className = isSettings ? 'tab active' : 'tab';
}

function syncSettingsUI() {
  const pct = Math.round(settings.successRate * 100);
  huntSpeedEl.value = String(settings.huntSpeed);
  huntSpeedValEl.innerText = settings.huntSpeed.toFixed(1) + '×';
  pullSpeedEl.value = String(settings.pullSpeed);
  pullSpeedValEl.innerText = settings.pullSpeed.toFixed(1) + '×';
  successRateEl.value = String(pct);
  successRateValEl.innerText = pct + '%';
  failBonusChk.checked = settings.failBonus;
  sureCatchChk.checked = settings.sureCatch;
}

function bindRange(el, valEl, key, fromInput, fmt) {
  el.addEventListener('input', () => {
    settings[key] = clampSetting(key, fromInput(Number(el.value)));
    valEl.innerText = fmt(settings[key]);
    saveSettings();
  });
}

// Chỉ gắn khi index.html có khung "thông số" (nếu chỉ thay app.js mà quên index.html thì game vẫn chạy với thông số mặc định)
if (tabListBtn && tabSettingsBtn && tabListEl && tabSettingsEl) {
  // bấm tab lúc khung đang thu nhỏ thì mở khung ra luôn
  tabListBtn.addEventListener('click', () => { showTab('list'); if (panelCollapsed) setPanelCollapsed(false, true); });
  tabSettingsBtn.addEventListener('click', () => { showTab('settings'); if (panelCollapsed) setPanelCollapsed(false, true); });
  showTab('settings'); // mở lên là tab thông số (tab list bấm 1 lần là tới)
}

if (panelEl && panelToggleBtn) {
  let startCollapsed = false;
  try { startCollapsed = window.localStorage.getItem(PANEL_KEY) === '1'; } catch (err) { /* chế độ riêng tư → mở rộng */ }
  setPanelCollapsed(startCollapsed, false);
  panelToggleBtn.addEventListener('click', () => setPanelCollapsed(!panelCollapsed, true));
}

if (huntSpeedEl && pullSpeedEl && successRateEl && failBonusChk && sureCatchChk &&
    huntSpeedValEl && pullSpeedValEl && successRateValEl) {
  loadSettings();
  syncSettingsUI();
  bindRange(huntSpeedEl, huntSpeedValEl, 'huntSpeed', v => v, v => v.toFixed(1) + '×');
  bindRange(pullSpeedEl, pullSpeedValEl, 'pullSpeed', v => v, v => v.toFixed(1) + '×');
  bindRange(successRateEl, successRateValEl, 'successRate', v => v / 100, v => Math.round(v * 100) + '%');
  failBonusChk.addEventListener('change', () => { settings.failBonus = failBonusChk.checked; saveSettings(); });
  sureCatchChk.addEventListener('change', () => { settings.sureCatch = sureCatchChk.checked; saveSettings(); });
  if (settingsResetBtn) {
    settingsResetBtn.addEventListener('click', () => {
      Object.assign(settings, SETTING_DEFAULTS);
      syncSettingsUI();
      saveSettings();
    });
  }
} else {
  loadSettings();
}

if (targetGoBtn && targetInputEl) {
  targetGoBtn.addEventListener('click', addDesignated);
  targetInputEl.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); addDesignated(); }
  });
  if (targetClearBtn) targetClearBtn.addEventListener('click', clearDesignatedQueue);
  if (targetCancelBtn) {
    targetCancelBtn.addEventListener('click', () => cancelDesignated('Đã huỷ chỉ định — quay lại săn ngẫu nhiên.'));
  }
}

// ======== MÀN HÌNH MỞ ĐẦU (nút PLAY) ========
// Lúc mới mở: ẩn toàn bộ giao diện (thanh trên, khung thông số, lịch sử, nút START) và chó; còn lại xe bắt chó
// cùng bối cảnh ngõ xóm (mặt đường, vỉa hè, nhà) ở phía sau. Camera nhìn xuống 30° so với mặt ngang của xe,
// chữ PLAY ở giữa màn hình. Bấm PLAY (hoặc Space/Enter): giao diện + chó hiện ra, camera bay về góc chơi.
const INTRO = {
  pitchDeg: 30,      // góc camera nhìn xuống so với mặt ngang của xe
  yawDeg: 15,        // xoay quanh xe: 0 = nhìn thẳng từ phía sau (như lúc chơi), 90 = nhìn từ bên phải xe
  fov: 55,           // góc mở ống kính (lúc chơi là 60); lớn hơn thì thấy nhiều ngõ xóm phía sau hơn
  distance: 5.0,     // khoảng cách từ camera tới xe
  targetY: 1.5,      // độ cao điểm camera ngắm; tăng lên thì xe tụt xuống thấp hơn chữ PLAY
  spinDegPerSec: 0,  // > 0: camera chậm rãi quay quanh xe
  flyMs: 1400,       // thời gian camera bay từ màn mở đầu về góc chơi
  showDogs: false    // true: ở màn mở đầu vẫn hiện những con chó (kèm nhãn số) trên đường
};
const playBtn = document.getElementById('play-btn');
const introStartMs = Date.now();
let introActive = false;   // đang ở màn mở đầu
let introFly = null;       // { t0, from } khi camera đang bay về góc chơi
let introPose = null;      // tư thế camera đang hiển thị ở màn mở đầu (điểm xuất phát khi bay)

// Tư thế camera = điểm ngắm + khoảng cách + góc nhìn xuống (pitch) + góc quay quanh điểm ngắm (yaw, 0 = phía sau xe)
function makePose(tx, ty, tz, dist, pitch, yaw, fov) {
  return { tx: tx, ty: ty, tz: tz, dist: dist, pitch: pitch, yaw: yaw, fov: fov };
}

function poseOfCamera(target, position, fov) {
  const dx = position[0] - target[0], dy = position[1] - target[1], dz = position[2] - target[2];
  return makePose(target[0], target[1], target[2], Math.hypot(dx, dy, dz),
    Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), fov);
}

const GAME_POSE = poseOfCamera([0, 1.2, 0], [0, 8.5, 11.5], 60);   // đúng góc camera lúc chơi

function applyPose(p) {
  const cp = Math.cos(p.pitch);
  camera.position.set(
    p.tx + p.dist * cp * Math.sin(p.yaw),
    p.ty + p.dist * Math.sin(p.pitch),
    p.tz + p.dist * cp * Math.cos(p.yaw));
  camera.lookAt(p.tx, p.ty, p.tz);
  if (camera.fov !== p.fov) {
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
  }
}

function introCameraPose(nowMs) {
  const spin = INTRO.spinDegPerSec * (nowMs - introStartMs) / 1000;
  const yaw = (INTRO.yawDeg + spin) * Math.PI / 180;
  // màn hình hẹp (điện thoại dựng dọc): lùi ra xa để bề ngang của xe vẫn lọt khung.
  // halfW = nửa bề ngang (đơn vị thế giới) của xe + người lái khi nhìn ở góc yaw: ~0.7 nhìn từ sau, ~1.9 nhìn từ bên hông.
  const halfW = 0.7 + 1.2 * Math.abs(Math.sin(yaw));
  const dist = Math.max(INTRO.distance, halfW / (Math.tan(INTRO.fov * Math.PI / 360) * Math.max(0.2, camera.aspect)));
  return makePose(0, INTRO.targetY, 0, dist, INTRO.pitchDeg * Math.PI / 180, yaw, INTRO.fov);
}

function updateIntroCamera() {
  introPose = introCameraPose(Date.now());
  applyPose(introPose);
}

// Chó (và nhãn số của chúng) bị ẩn suốt màn mở đầu; làm mỗi khung hình để chắc chắn cả những hàng nhà mới sinh ra cũng không lộ chó
function hideIntroDogs() {
  if (INTRO.showDogs) return;
  houseRows.forEach(r => { if (r.dog) r.dog.visible = false; });
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(a, b, k) { return a + (b - a) * k; }

function lerpAngle(a, b, k) {
  const TWO_PI = Math.PI * 2;
  const d = ((b - a + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;   // đường quay ngắn nhất
  return a + d * k;
}

function updateIntroFly() {
  const t = Math.min(1, (Date.now() - introFly.t0) / INTRO.flyMs);
  if (t >= 1) {
    introFly = null;
    camera.position.set(0, 8.5, 11.5);   // đúng góc camera gốc của game
    camera.lookAt(0, 1.2, 0);
    camera.fov = GAME_POSE.fov;
    camera.updateProjectionMatrix();
    return;
  }
  const k = easeInOutCubic(t), a = introFly.from, b = GAME_POSE;
  applyPose(makePose(
    lerp(a.tx, b.tx, k), lerp(a.ty, b.ty, k), lerp(a.tz, b.tz, k), lerp(a.dist, b.dist, k),
    lerp(a.pitch, b.pitch, k), lerpAngle(a.yaw, b.yaw, k), lerp(a.fov, b.fov, k)));
}

function setIntroClass(on) {
  const body = document.body;
  if (!body) return;
  const cls = String(body.className || '').split(/\s+/).filter(c => c && c !== 'intro');
  if (on) cls.push('intro');
  body.className = cls.join(' ');
}

function enterIntro() {
  if (!playBtn) return;   // index.html cũ (không có nút PLAY) → vào game luôn
  introActive = true;
  setIntroClass(true);
  hideIntroDogs();
  updateIntroCamera();
}

function startFromIntro() {
  if (!introActive) return;
  introActive = false;
  setIntroClass(false);
  houseRows.forEach(r => { if (r.dog) r.dog.visible = true; });
  introFly = { t0: Date.now(), from: introPose };
}

if (playBtn) playBtn.addEventListener('click', startFromIntro);

generateDefault45();
resetAll();
enterIntro();

document.getElementById('apply-list-btn').addEventListener('click', resetAll);
document.getElementById('load-45-btn').addEventListener('click', () => {
  generateDefault45();
  resetAll();
});
document.getElementById('reset-pool-btn').addEventListener('click', resetAll);
noRepeatChk.addEventListener('change', () => {
  if (noRepeatChk.checked) pruneDesignatedQueue();
  if (designated && noRepeatChk.checked && pickedItems.includes(designated.label)) {
    cancelDesignated('Số ' + designated.label + ' đã bốc rồi nên bỏ chỉ định (no repeat đang bật).');
  }
  updateStatsUI();
  refreshStaleDogs();
});
spinBtn.addEventListener('click', startBotHunt);
document.getElementById('continue-btn').addEventListener('click', closePopup);

window.addEventListener('keydown', e => {
  const focused = document.activeElement;
  if (focused === textareaEl) return;
  if (focused && focused.tagName === 'INPUT' && focused.type === 'text') return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (introActive) { startFromIntro(); return; }
    if (botState === 'IDLE') startBotHunt();
    else if (botState === 'RESULT') closePopup();
  }
});

let walkCycle = 0;

function animate() {
  requestAnimationFrame(animate);

  if (introActive) {   // màn hình mở đầu: bối cảnh ngõ xóm đứng yên (chó ẩn), camera đặt theo INTRO
    hideIntroDogs();
    updateIntroCamera();
    renderer.render(scene, camera);
    return;
  }

  let currentSpeed = 0.24 * settings.huntSpeed;
  if (botState === 'IDLE') currentSpeed = 0.15;
  else if (botState === 'RESULT') currentSpeed = 0;

  walkCycle += currentSpeed * 0.9;
  exciter.position.y = Math.abs(Math.sin(walkCycle * 2)) * 0.1;
  bikeModel.spin(currentSpeed);

  if (botState === 'IDLE' || botState === 'SEARCHING') {
    exciter.position.x *= 0.88;
  }

  if (botState === 'DRAGGING' && hookedDogData) {
    const elapsed = (Date.now() - huntStartTime) / 1000;
    const progress = Math.min(1, elapsed / huntDuration);
    const sideSign = hookedDogData.dogSide === 'left' ? -1 : 1;
    const baseYaw = hookedDogData.dogSide === 'left' ? 0 : Math.PI;

    let currentDist = 3.0;
    if (isHuntSuccessful) {
      poleTool.rotation.set(0, baseYaw, 0);
      const pullFactor = Math.max(0, (progress - 0.25) / 0.75);
      currentDist = 3.0 - pullFactor * 2.15;
    } else {
      const shakeIntensity = progress * 0.22;
      poleTool.rotation.y = baseYaw + Math.sin(elapsed * 22) * shakeIntensity;
      poleTool.rotation.z = Math.cos(elapsed * 18) * (shakeIntensity * 0.5);
      currentDist = 3.0 + Math.sin(elapsed * 18) * 0.15;
    }

    const dogMesh = hookedDogData.dogMesh;
    if (dogMesh) {
      const wobbleZ = isHuntSuccessful ? 0 : Math.sin(elapsed * 22) * (progress * 0.6);
      // Mặt đất dưới chân chó: vỉa hè cao 0.4, lòng đường 0 (chuyển mượt quanh mép đường x = 5)
      const worldX = Math.abs(exciter.position.x + sideSign * currentDist);
      const groundTop = 0.4 * Math.max(0, Math.min(1, (worldX - 4.85) / 0.3));
      dogMesh.position.x = sideSign * currentDist;
      dogMesh.position.z = 0.4 + wobbleZ;
      dogMesh.position.y = groundTop - 0.2 + Math.abs(Math.sin(elapsed * 26)) * 0.25;
      dogMesh.rotation.z = Math.sin(elapsed * 24) * 0.22;
      animateDog(dogMesh, elapsed, 'hooked');

      const dogHead = dogMesh.getObjectByName('dogHead');
      if (dogHead) {
        dogHead.rotation.y = Math.sin(elapsed * 34) * 0.65;
      }
      aimLassoAtDog(dogMesh);
    } else {
      updateLassoDistance(currentDist);
    }

    if (elapsed >= huntDuration) {
      finalizeHunt();
    }
  }

  if (botState === 'SLIPPING_AWAY') {
    const slipElapsed = (Date.now() - huntStartTime) / 1000;
    const slipProgress = Math.min(1, slipElapsed / 0.55);

    escapingDogs.forEach(esc => {
      esc.dog.position.lerpVectors(slipStartPos, slipTargetPos, slipProgress);
      esc.dog.position.x = Math.max(-ESCAPE_LIMIT_X, Math.min(ESCAPE_LIMIT_X, esc.dog.position.x));
      esc.dog.position.y = dogGroundY(esc.dog.position.x) + Math.sin(slipProgress * Math.PI) * 1.4;
      esc.dog.rotation.z = slipProgress * Math.PI * 2; // lộn đúng một vòng rồi đáp xuống
      animateDog(esc.dog, slipElapsed * 30, 'run');
    });

    if (slipProgress >= 1.0) {
      escapingDogs.forEach(e => { e.dog.rotation.z = 0; });
      continueAutoOrIdle();
    }
  }

  for (let i = escapingDogs.length - 1; i >= 0; i--) {
    const esc = escapingDogs[i];
    if (botState !== 'SLIPPING_AWAY' || i > 0) {
      esc.dog.position.x += esc.dirX * 0.15;
      if (Math.abs(esc.dog.position.x) >= ESCAPE_LIMIT_X) { // tới mép đường: chạy dọc ngõ
        esc.dog.position.x = Math.sign(esc.dog.position.x) * ESCAPE_LIMIT_X;
        esc.dirX = 0;
      }
      esc.dog.position.z += currentSpeed * 0.6;
      esc.dog.position.y = dogGroundY(esc.dog.position.x) + Math.abs(Math.sin(walkCycle * 3)) * 0.25;
      esc.dog.userData.runT = (esc.dog.userData.runT || 0) + 0.55;
      animateDog(esc.dog, esc.dog.userData.runT, 'run');
      // quay mặt theo hướng chạy (so với mặt đất)
      const yaw = Math.atan2(0.4 * currentSpeed, esc.dirX * 0.15);
      esc.dog.rotation.y += (yaw - esc.dog.rotation.y) * 0.12;

      if (Math.abs(esc.dog.position.x) > 15 || esc.dog.position.z > 20) {
        scene.remove(esc.dog);
        escapingDogs.splice(i, 1);
      }
    }
  }

  stripes.forEach(s => {
    s.position.z += currentSpeed;
    if (s.position.z > 18) s.position.z -= 160;
  });

  houseRows.forEach(row => {
    row.group.position.z += currentSpeed;

    if (row.dog && row.dog.userData.spawnT < 1) {
      const sp = row.dog.userData.spawnT = Math.min(1, row.dog.userData.spawnT + 0.035);
      const k = 1 + 2.70158 * Math.pow(sp - 1, 3) + 1.70158 * Math.pow(sp - 1, 2); // easeOutBack: nảy nhẹ rồi về đúng cỡ
      row.dog.scale.set(k, k, k);
    }

    if (row.dog && !row.targeted) {
      const ph = walkCycle * 1.5 + row.dog.userData.phase;
      row.dog.position.y = 0.2 + Math.abs(Math.sin(ph)) * 0.12;
      animateDog(row.dog, ph, 'walk');
    }

    if (
      botState === 'SEARCHING' &&
      row === targetRowForHunt &&
      row.group.position.z >= -0.8 &&
      row.group.position.z <= 0.6
    ) {
      hookDogOntoLasso(row);
    }

    if (row.group.position.z > 22) {
      const newZ = row.group.position.z - ROW_SPACING * TOTAL_ROWS;
      scene.remove(row.group);
      const newRow = spawnRow(newZ);
      Object.assign(row, newRow);
    }
  });

  if (introFly) updateIntroFly();
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();