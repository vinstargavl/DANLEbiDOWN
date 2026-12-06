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


const exciter = new THREE.Group();
const bikeBody = new THREE.Mesh(
  new THREE.BoxGeometry(0.8, 0.7, 2.2),
  new THREE.MeshStandardMaterial({ color: 0x1d4ed8 })
);
bikeBody.position.set(0, 0.6, 0);
exciter.add(bikeBody);

const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.25, 16);
const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a });

const frontWheel = new THREE.Mesh(wheelGeo, wheelMat);
frontWheel.rotation.z = Math.PI / 2;
frontWheel.position.set(0, 0.45, -1.0);
exciter.add(frontWheel);

const backWheel = new THREE.Mesh(wheelGeo, wheelMat);
backWheel.rotation.z = Math.PI / 2;
backWheel.position.set(0, 0.45, 1.0);
exciter.add(backWheel);

const riderBody = new THREE.Mesh(
  new THREE.CylinderGeometry(0.4, 0.45, 1.2, 12),
  new THREE.MeshStandardMaterial({ color: 0x334155 })
);
riderBody.position.set(0, 1.3, 0.2);
exciter.add(riderBody);

const riderHead = new THREE.Mesh(
  new THREE.SphereGeometry(0.35, 16, 16),
  new THREE.MeshStandardMaterial({ color: 0xf1c27d })
);
riderHead.position.set(0, 2.0, 0.2);
exciter.add(riderHead);

const poleTool = new THREE.Group();
const poleStick = new THREE.Mesh(
  new THREE.CylinderGeometry(0.05, 0.05, 1.0),
  new THREE.MeshStandardMaterial({ color: 0xcbd5e1 })
);
poleStick.rotation.z = Math.PI / 2;
poleTool.add(poleStick);

const lassoHead = new THREE.Group();
const ropeNeck = new THREE.Mesh(
  new THREE.CylinderGeometry(0.035, 0.035, 0.45),
  new THREE.MeshStandardMaterial({ color: 0xd97706 })
);
ropeNeck.position.set(0, 0.95, 0.4);
lassoHead.add(ropeNeck);

const lassoLoop = new THREE.Mesh(
  new THREE.TorusGeometry(0.42, 0.06, 10, 24),
  new THREE.MeshStandardMaterial({ color: 0xf59e0b })
);
lassoLoop.position.set(0, 0.72, 0.4);
lassoHead.add(lassoLoop);

poleTool.add(lassoHead);
poleTool.visible = false;
exciter.add(poleTool);

function updateLassoDistance(dist) {
  poleStick.scale.y = dist;
  poleStick.position.set(-dist / 2, 1.15, 0.4);
  lassoHead.position.set(-dist, 0, 0);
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

function createDogWithLabel(labelText) {
  const dog = new THREE.Group();
  const skins = ['chota', 'chotay', 'chocao', 'chothap', 'panda', 'magma'];
  const skin = skins[Math.floor(Math.random() * skins.length)];

  let bodyGeo;
  let headGeo;
  let furMat;
  let headMat;

  if (skin === 'chota') {
    bodyGeo = new THREE.BoxGeometry(1.2, 0.55, 0.5);
    headGeo = new THREE.BoxGeometry(0.5, 0.45, 0.5);
    furMat = new THREE.MeshStandardMaterial({ color: 0xd97706 });
    headMat = furMat;
  } else if (skin === 'chotay') {
    bodyGeo = new THREE.DodecahedronGeometry(0.65, 1);
    headGeo = new THREE.DodecahedronGeometry(0.38, 1);
    furMat = new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.9 });
    headMat = furMat;
  } else if (skin === 'chocao') {
    bodyGeo = new THREE.BoxGeometry(1.3, 0.75, 0.6);
    headGeo = new THREE.BoxGeometry(0.6, 0.6, 0.6);
    furMat = new THREE.MeshStandardMaterial({ color: 0x78350f });
    headMat = furMat;
  } else if (skin === 'chothap') {
    bodyGeo = new THREE.BoxGeometry(1.4, 0.45, 0.65);
    headGeo = new THREE.BoxGeometry(0.55, 0.5, 0.55);
    furMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b });
    headMat = furMat;
  } else if (skin === 'panda') {
    bodyGeo = new THREE.BoxGeometry(1.1, 0.65, 0.55);
    headGeo = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    furMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    headMat = new THREE.MeshStandardMaterial({ color: 0x1e293b });
  } else {
    bodyGeo = new THREE.BoxGeometry(1.1, 0.65, 0.55);
    headGeo = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    furMat = new THREE.MeshStandardMaterial({ color: 0xd97706 });
    headMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b });
  }

  const body = new THREE.Mesh(bodyGeo, furMat);
  body.position.y = skin === 'chothap' ? 0.45 : 0.6;
  dog.add(body);

  const head = new THREE.Mesh(headGeo, headMat);
  head.position.set(0.6, skin === 'chothap' ? 0.9 : 1.05, 0);
  head.name = 'dogHead';
  dog.add(head);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1.1, 24),
    new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.42;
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
  currentSuccessChance = 0.5;
  historyListEl.innerHTML = '';
  botState = 'IDLE';
  poleTool.visible = false;
  poleTool.rotation.set(0, 0, 0);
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

  const lockedLabel = row.label;
  const lockedSide = row.dogSide;
  let lockedDogMesh = null;

  if (row.dog) {
    lockedDogMesh = row.dog;
    row.group.remove(lockedDogMesh);
    row.dog = null;

    const groundRing = lockedDogMesh.getObjectByName('groundRing');
    if (groundRing) groundRing.visible = false;

    lockedDogMesh.position.set(sideSign * initialDist, 0.0, 0.4);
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

    updateLassoDistance(currentDist);

    if (hookedDogData.dogMesh) {
      const wobbleZ = isHuntSuccessful ? 0 : Math.sin(elapsed * 22) * (progress * 0.6);
      hookedDogData.dogMesh.position.x = sideSign * currentDist;
      hookedDogData.dogMesh.position.z = 0.4 + wobbleZ;
      hookedDogData.dogMesh.position.y = Math.abs(Math.sin(elapsed * 26)) * 0.25;
      hookedDogData.dogMesh.rotation.z = Math.sin(elapsed * 24) * 0.22;

      const dogHead = hookedDogData.dogMesh.getObjectByName('dogHead');
      if (dogHead) {
        dogHead.rotation.y = Math.sin(elapsed * 34) * 0.65;
      }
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
      esc.dog.position.y = Math.sin(slipProgress * Math.PI) * 1.4;
      esc.dog.rotation.z += 0.22;
    });

    if (slipProgress >= 1.0) {
      continueAutoOrIdle();
    }
  }

  for (let i = escapingDogs.length - 1; i >= 0; i--) {
    const esc = escapingDogs[i];
    if (botState !== 'SLIPPING_AWAY' || i > 0) {
      esc.dog.position.x += esc.dirX * 0.15;
      esc.dog.position.z += currentSpeed * 0.6;
      esc.dog.position.y = 0.2 + Math.abs(Math.sin(walkCycle * 3)) * 0.25;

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
      row.dog.position.y = 0.2 + Math.abs(Math.sin(walkCycle * 1.5)) * 0.12;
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
