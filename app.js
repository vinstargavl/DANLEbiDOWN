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
let currentSuccessChance = 0.5;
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
const stripeGeo = new THREE.PlaneGeometry(0.4, 3);
const stripeMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });
for (let i = 0; i < 20; i++) {
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(0, 0.02, -i * 8 + 15);
  scene.add(stripe);
  stripes.push(stripe);
}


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


function addTube(parent, material, a, b, r, taper) {
  const m = new THREE.Mesh(unitCyl(taper === undefined ? 1 : taper), material);
  placeTube(m, a, b, r);
  parent.add(m);
  return m;
}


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


const BIKE = {
  wheelR: 0.45,   
  frontZ: -1.0,   
  rearZ: 1.0,     
  handX: 0.58,    
  handY: 1.2,
  handZ: -0.05
};

function createWheel(width, withDisc) {
  const g = new THREE.Group(); 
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
  for (let k = 0; k < 5; k++) { 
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


  const frontWheel = createWheel(0.15, true);
  frontWheel.position.set(0, BIKE.wheelR, BIKE.frontZ);
  bike.add(frontWheel);
  const backWheel = createWheel(0.2, true);
  backWheel.position.set(0, BIKE.wheelR, BIKE.rearZ);
  bike.add(backWheel);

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


  addLoftZ(bike, BLUE, [[0.5, 1.31, 0.2, 0.2], [0.68, 1.3, 0.215, 0.215], [0.84, 1.25, 0.18, 0.18], [0.97, 1.16, 0.1, 0.1]], 0.04, 0.07, 'bikeNose');
  for (const s of [-1, 1]) {
    const housing = addEllipsoid(bike, BLACK, 0.092, 0.06, 0.06, s * 0.085, 1.22, -0.93);
    housing.rotation.z = s * 0.22;
    const lens = addEllipsoid(bike, LIGHT, 0.075, 0.042, 0.05, s * 0.088, 1.222, -0.953);
    lens.rotation.z = s * 0.22;
    addEllipsoid(bike, AMBER, 0.028, 0.028, 0.028, s * 0.19, 1.14, -0.82); 
  }
  const screen = addBox(bike, VISORBIKE, 0.34, 0.2, 0.014, 0, 1.58, -0.64);
  screen.rotation.x = -0.85;


  addLoftZ(bike, BLUE, [[-0.1, 1.05, 0.12, 0.16], [0.12, 1.1, 0.15, 0.19], [0.38, 1.15, 0.165, 0.2], [0.62, 1.2, 0.13, 0.16]], 0.1, 0.05, 'bikeTank');
  addLoftZ(bike, BLUE, [[-1.0, 0.95, 0.06, 0.1], [-0.75, 0.88, 0.1, 0.16], [-0.4, 0.8, 0.14, 0.19], [-0.05, 0.79, 0.14, 0.19], [0.2, 0.84, 0.1, 0.15]], 0.08, 0.1, 'bikeSide');
  addLoftZ(bike, BLUE, [[-1.46, 1.2, 0.055, 0.08], [-1.34, 1.16, 0.08, 0.13], [-1.16, 1.11, 0.095, 0.18], [-0.98, 1.06, 0.095, 0.2]], 0.04, 0.08, 'bikeTail');
  addLoftZ(bike, SEAT, [[-1.02, 1.1, 0.04, 0.13], [-0.85, 1.1, 0.05, 0.155], [-0.62, 1.09, 0.05, 0.16], [-0.5, 1.04, 0.05, 0.165], [-0.2, 1.0, 0.055, 0.175], [0.05, 1.02, 0.055, 0.15]], 0.05, 0.05, 'bikeSeat');
  for (const s of [-1, 1]) {
    addEllipsoid(bike, WHITE, 0.012, 0.07, 0.17, s * 0.192, 0.85, 0.42);        
    addEllipsoid(bike, JACKET2, 0.03, 0.09, 0.16, s * 0.205, 1.12, -0.28);      
    addEllipsoid(bike, AMBER, 0.026, 0.026, 0.026, s * 0.1, 1.13, 1.4);         
  }
  addBox(bike, REDLIGHT, 0.17, 0.05, 0.05, 0, 1.17, 1.46);                       
  addBox(bike, BLACK, 0.1, 0.04, 0.03, 0, 1.17, 1.42);
  addTube(bike, BLACK, [0, 1.1, 1.4], [0, 0.97, 1.48], 0.018);
  const plate = addBox(bike, WHITE, 0.2, 0.12, 0.012, 0, 0.93, 1.5);
  plate.rotation.x = 0.3;
  for (const s of [-1, 1]) addTube(bike, SILVER, [s * 0.21, 1.2, 0.72], [s * 0.21, 1.22, 1.28], 0.015);
  addTube(bike, SILVER, [-0.21, 1.22, 1.28], [0.21, 1.22, 1.28], 0.015);
  for (const s of [-1, 1]) addTube(bike, SILVER, [s * 0.21, 1.22, 1.28], [s * 0.1, 1.16, 1.34], 0.015);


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

  addTube(bike, SILVER, [0.09, 0.8, -0.12], [0.15, 0.42, -0.08], 0.026);
  addTube(bike, SILVER, [0.15, 0.42, -0.08], [0.2, 0.4, 0.2], 0.03);
  addTube(bike, SILVER, [0.2, 0.4, 0.15], [0.215, 0.46, 1.0], 0.066, 0.92);
  addTube(bike, BLACK, [0.215, 0.44, 0.3], [0.222, 0.475, 0.72], 0.08, 0.98);
  addTube(bike, SILVER, [0.215, 0.46, 0.99], [0.215, 0.465, 1.07], 0.054);


  addEllipsoid(bike, PANTS, 0.27, 0.15, 0.22, 0, 1.17, 0.3);                           
  const torso = addEllipsoid(bike, JACKET, 0.29, 0.38, 0.21, 0, 1.46, 0.16);           
  torso.rotation.x = -0.3;
  addEllipsoid(bike, BLUE, 0.21, 0.23, 0.12, 0, 1.5, 0.32).rotation.x = -0.3;            
  for (const s of [-1, 1]) addEllipsoid(bike, JACKET, 0.105, 0.105, 0.105, s * 0.31, 1.72, 0.05);
  addTube(bike, SKIN, [0, 1.76, 0.03], [0, 1.92, -0.02], 0.085);
  addEllipsoid(bike, HELMET, 0.275, 0.265, 0.3, 0, 2.07, -0.04);                        
  addEllipsoid(bike, HELMET, 0.17, 0.1, 0.14, 0, 1.95, -0.17);                          
  addEllipsoid(bike, VISOR, 0.205, 0.085, 0.14, 0, 2.06, -0.25);                       
  addEllipsoid(bike, BLUE, 0.035, 0.272, 0.29, 0, 2.07, -0.04);                        
  for (const s of [-1, 1]) {
    addTube(bike, PANTS, [s * 0.17, 1.15, 0.38], [s * 0.29, 1.08, -0.12], 0.105, 0.88);
    addEllipsoid(bike, PANTS, 0.098, 0.098, 0.098, s * 0.29, 1.08, -0.12);
    addTube(bike, PANTS, [s * 0.29, 1.08, -0.12], [s * 0.3, 0.55, 0.03], 0.088, 0.78);
    addBox(bike, SHOE, 0.13, 0.1, 0.3, s * 0.3, 0.47, -0.02);
  }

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


  function setLasso(dist, drop, zOff) {
    zOff = zOff || 0;
    const tipX = -Math.max(dist, BIKE.handX + 0.25);
    const buttX = -BIKE.handX + 0.2;
    poleStick.scale.set(0.03, buttX - tipX, 0.03);
    poleStick.position.set((buttX + tipX) / 2, 0, 0);
    lassoHead.position.set(tipX, 0, 0);
    const d = Math.max(drop, LOOP_R + 0.02);
    lassoLoop.position.set(0, -d, zOff);
    placeTube(rope, [0, 0, 0], [0, -(d - LOOP_R), zOff], 0.013); 
  }
  setLasso(3, 0.4);

  return {
    group: bike,
    frontWheel, backWheel,
    poleTool, setLasso, poseArms,
    spin(speed) { 
      frontWheel.rotation.x -= speed / BIKE.wheelR;
      backWheel.rotation.x -= speed / BIKE.wheelR;
    }
  };
}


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

  const L = st.legLen;           
  const bl = st.bodyLen || 1;    
  const hy = L + 0.2;            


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
  if (patchMat) addEllipsoid(rig, patchMat, 0.22, 0.1, 0.19, -0.12, hy + 0.14, 0);   
  if (st.fluff) addEllipsoid(rig, fur, 0.17, 0.2, 0.2, 0.42 * bl, hy + 0.03, 0);     


  const legs = [];
  const k = Math.min(1, L / 0.4);
  const legSpec = [[0.27 * bl, 0.12, false], [0.27 * bl, -0.12, false], [-0.33 * bl, 0.115, true], [-0.33 * bl, -0.115, true]];
  for (const spec of legSpec) {
    const leg = new THREE.Group();
    leg.position.set(spec[0], L, spec[1]);
    if (spec[2]) {
      addEllipsoid(leg, fur, 0.14, 0.05 + 0.14 * k, 0.088, 0.0, -0.03 * k, 0);   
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
      addEllipsoid(leg, fur, 0.12, 0.04 + 0.12 * k, 0.082, 0.0, -0.03 * k, 0);        
      addTube(leg, fur, [0.0, -0.05, 0], [-0.01, -0.55 * L, 0], 0.06, 0.82);
      addTube(leg, fur, [-0.01, -0.55 * L, 0], [0.01, -L + 0.05, 0], 0.05, 0.9);
    }
    addEllipsoid(leg, pawMat, 0.085, 0.042, 0.06, 0.035, -L + 0.04, 0);            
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
  addEllipsoid(head, headMat, 0.165, 0.15, 0.14, 0.07, 0.02, 0);                      
  addEllipsoid(head, muzzleMat, 0.14 * sn, 0.07, 0.078, 0.2, -0.025, 0);              
  addEllipsoid(head, black, 0.042, 0.036, 0.05, 0.2 + 0.14 * sn - 0.01, -0.006, 0);    
  const jaw = new THREE.Group();
  jaw.position.set(0.1, -0.055, 0);
  head.add(jaw);
  addEllipsoid(jaw, muzzleMat, 0.115 * sn, 0.028, 0.062, 0.09, -0.012, 0);            
  const tongue = addEllipsoid(jaw, pink, 0.06, 0.012, 0.032, 0.1, 0.004, 0);          
  tongue.visible = false;
  for (const s of [-1, 1]) {
    addEllipsoid(head, eyeMat, 0.027, 0.027, 0.027, 0.15, 0.062, s * 0.108);          
    if (patchMat) addEllipsoid(head, patchMat, 0.05, 0.046, 0.026, 0.145, 0.058, s * 0.108); 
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
  dog.userData.neckLocalY = 0.2 + (hy + 0.14) * st.size;      
  dog.userData.neckLocalX = (0.4 * bl + 0.03) * st.size;
  return dog;
}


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



const bikeModel = createBikeModel();
const exciter = bikeModel.group;
const poleTool = bikeModel.poleTool;


function updateLassoDistance(dist, drop, zOff) {
  bikeModel.setLasso(dist, drop === undefined ? 0.3 : drop, zOff);
}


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

function createHouseMesh(colorHex) {
  const group = new THREE.Group();
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(6, 5, 6),
    new THREE.MeshStandardMaterial({ color: colorHex })
  );
  wall.position.y = 2.7;
  group.add(wall);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(4.8, 2.5, 4),
    new THREE.MeshStandardMaterial({ color: 0x7f1d1d })
  );
  roof.position.y = 6.4;
  roof.rotation.y = Math.PI / 4;
  group.add(roof);

  return group;
}

const dogRingGeo = new THREE.RingGeometry(0.8, 1.1, 24);
const dogRingMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide });

function createDogWithLabel(labelText) {
  const skin = DOG_SKIN_NAMES[Math.floor(Math.random() * DOG_SKIN_NAMES.length)];
  const dog = createDogModel(skin);
  dog.userData.phase = Math.random() * Math.PI * 2;

  const ring = new THREE.Mesh(dogRingGeo, dogRingMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.22; 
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

  const leftHouse = createHouseMesh(0x334155);
  leftHouse.position.x = -9.5;
  rowGroup.add(leftHouse);

  const rightHouse = createHouseMesh(0x1e293b);
  rightHouse.position.x = 9.5;
  rowGroup.add(rightHouse);

  const activeLabels = houseRows
    .filter(r => !r.targeted && r.label !== null)
    .map(r => r.label);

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
  currentSuccessChance = 0.5;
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

function selectNextTargetRow() {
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
  if (botState !== 'IDLE') return;
  if (getAvailableItems().length === 0) {
    alert(' RESTART ".');
    return;
  }

  botState = 'SEARCHING';
  spinBtn.disabled = true;
  spinBtn.innerText = 'Đang tìm đối tượng ';
  selectNextTargetRow();
}

function hookDogOntoLasso(row) {
  row.targeted = true;
  botState = 'DRAGGING';
  huntStartTime = Date.now();
  isHuntSuccessful = Math.random() < currentSuccessChance;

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

    currentSuccessChance = 0.5;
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
    currentSuccessChance = 0.75;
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

generateDefault45();
resetAll();

document.getElementById('apply-list-btn').addEventListener('click', resetAll);
document.getElementById('load-45-btn').addEventListener('click', () => {
  generateDefault45();
  resetAll();
});
document.getElementById('reset-pool-btn').addEventListener('click', resetAll);
noRepeatChk.addEventListener('change', () => {
  updateStatsUI();
  refreshStaleDogs();
});
spinBtn.addEventListener('click', startBotHunt);
document.getElementById('continue-btn').addEventListener('click', closePopup);

window.addEventListener('keydown', e => {
  if (document.activeElement === textareaEl) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (botState === 'IDLE') startBotHunt();
    else if (botState === 'RESULT') closePopup();
  }
});

let walkCycle = 0;

function animate() {
  requestAnimationFrame(animate);

  let currentSpeed = 0.24;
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
    const progress = Math.min(1, elapsed / HUNT_DURATION);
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

    if (elapsed >= HUNT_DURATION) {
      finalizeHunt();
    }
  }

  if (botState === 'SLIPPING_AWAY') {
    const slipElapsed = (Date.now() - huntStartTime) / 1000;
    const slipProgress = Math.min(1, slipElapsed / 0.55);

    escapingDogs.forEach(esc => {
      esc.dog.position.lerpVectors(slipStartPos, slipTargetPos, slipProgress);
      esc.dog.position.y = 0.2 + Math.sin(slipProgress * Math.PI) * 1.4;
      esc.dog.rotation.z = slipProgress * Math.PI * 2;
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
      esc.dog.position.z += currentSpeed * 0.6;
      esc.dog.position.y = 0.2 + Math.abs(Math.sin(walkCycle * 3)) * 0.25;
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
      const minZ = Math.min(...houseRows.map(r => r.group.position.z));
      scene.remove(row.group);
      const newRow = spawnRow(minZ - ROW_SPACING);
      Object.assign(row, newRow);
    }
  });

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();
